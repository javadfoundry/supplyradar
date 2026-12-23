import { and, asc, eq, isNull } from "drizzle-orm";
import { projectSuppliers, stageTransitions } from "@/db/schema/pipeline";
import { projects } from "@/db/schema/projects";
import { suppliers } from "@/db/schema/suppliers";
import { pipelineStages } from "@/db/schema/workspace";
import { recordAudit } from "@/modules/audit";
import { lockSupplier } from "@/modules/suppliers";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { Conflict, NotFound } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { addToPipelineInput, moveStageInput } from "./contract";

/** Stages in order, each with the project's suppliers that are in it. */
export async function getBoard(database: Database, ctx: Ctx, projectId: string) {
  assertCan(ctx, "supplier:read");
  return database.withWorkspace(ctx, async (tx) => {
    const stages = await tx.select().from(pipelineStages).orderBy(asc(pipelineStages.position));
    const cards = await tx
      .select({
        id: projectSuppliers.id,
        stageId: projectSuppliers.stageId,
        supplierId: suppliers.id,
        name: suppliers.name,
        doNotContact: suppliers.doNotContact,
        enteredStageAt: projectSuppliers.enteredStageAt,
      })
      .from(projectSuppliers)
      .innerJoin(suppliers, eq(suppliers.id, projectSuppliers.supplierId))
      .where(eq(projectSuppliers.projectId, projectId))
      .orderBy(asc(projectSuppliers.enteredStageAt), asc(projectSuppliers.id));
    return {
      stages: stages.map((s) => ({ id: s.id, name: s.name, color: s.color, kind: s.kind })),
      cards,
    };
  });
}

/** Active suppliers that are not yet on the project's board. */
export async function listAddable(database: Database, ctx: Ctx, projectId: string) {
  assertCan(ctx, "supplier:read");
  return database.withWorkspace(ctx, async (tx) => {
    const placed = new Set(
      (
        await tx
          .select({ id: projectSuppliers.supplierId })
          .from(projectSuppliers)
          .where(eq(projectSuppliers.projectId, projectId))
      ).map((r) => r.id),
    );
    const all = await tx
      .select({ id: suppliers.id, name: suppliers.name })
      .from(suppliers)
      .where(isNull(suppliers.archivedAt))
      .orderBy(asc(suppliers.nameNorm))
      .limit(1000);
    return all.filter((s) => !placed.has(s.id));
  });
}

export async function assertOpenProject(tx: Tx, id: string) {
  const [row] = await tx.select().from(projects).where(eq(projects.id, id)).for("share");
  if (!row) throw new NotFound("Project not found");
  if (row.status === "archived") throw new Conflict("The project is archived");
}

async function record(tx: Tx, ctx: Ctx, id: string, from: string | null, to: string) {
  await tx.insert(stageTransitions).values({
    id: uuidv7(),
    workspaceId: ctx.workspaceId,
    projectSupplierId: id,
    fromStageId: from,
    toStageId: to,
    movedBy: ctx.userId,
  });
}

/** Puts a supplier in the first stage. Adding one that is already there changes nothing. */
export async function addToPipeline(
  database: Database,
  ctx: Ctx,
  input: { projectId: string; supplierId: string },
) {
  assertCan(ctx, "pipeline:move");
  const { projectId, supplierId } = addToPipelineInput.parse(input);
  return database.withWorkspace(ctx, (tx) => placeSupplier(tx, ctx, projectId, supplierId));
}

/** The same, inside a transaction the caller already holds. */
export async function placeSupplier(tx: Tx, ctx: Ctx, projectId: string, supplierId: string) {
  await assertOpenProject(tx, projectId);
  await lockSupplier(tx, supplierId);
  const [existing] = await tx
    .select({ id: projectSuppliers.id })
    .from(projectSuppliers)
    .where(
      and(eq(projectSuppliers.projectId, projectId), eq(projectSuppliers.supplierId, supplierId)),
    );
  if (existing) return { id: existing.id };
  const [first] = await tx
    .select()
    .from(pipelineStages)
    .orderBy(asc(pipelineStages.position))
    .limit(1);
  if (!first) throw new NotFound("No pipeline stages");
  const id = uuidv7();
  await tx
    .insert(projectSuppliers)
    .values({ id, workspaceId: ctx.workspaceId, projectId, supplierId, stageId: first.id });
  await record(tx, ctx, id, null, first.id);
  await recordAudit(tx, ctx, {
    action: "pipeline.add",
    entityType: "supplier",
    entityId: supplierId,
    diff: { projectId, stage: first.name },
  });
  return { id };
}

export async function moveStage(
  database: Database,
  ctx: Ctx,
  input: { id: string; stageId: string },
) {
  assertCan(ctx, "pipeline:move");
  const { id, stageId } = moveStageInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .select()
      .from(projectSuppliers)
      .where(eq(projectSuppliers.id, id))
      .for("update");
    if (!row) throw new NotFound("Not on this board");
    await assertOpenProject(tx, row.projectId);
    if (row.stageId === stageId) return;
    const stages = await tx.select().from(pipelineStages);
    const to = stages.find((s) => s.id === stageId);
    if (!to) throw new NotFound("Stage not found");
    await tx
      .update(projectSuppliers)
      .set({ stageId, enteredStageAt: new Date() })
      .where(eq(projectSuppliers.id, id));
    await record(tx, ctx, id, row.stageId, stageId);
    await recordAudit(tx, ctx, {
      action: "pipeline.move",
      entityType: "supplier",
      entityId: row.supplierId,
      diff: {
        projectId: row.projectId,
        from: stages.find((s) => s.id === row.stageId)?.name,
        to: to.name,
      },
    });
  });
}

/** Takes a supplier off the board. Its quotes for the project stay. */
export async function removeFromPipeline(database: Database, ctx: Ctx, id: string) {
  assertCan(ctx, "pipeline:move");
  await database.withWorkspace(ctx, async (tx) => {
    const [row] = await tx
      .select()
      .from(projectSuppliers)
      .where(eq(projectSuppliers.id, id))
      .for("update");
    if (!row) throw new NotFound("Not on this board");
    await assertOpenProject(tx, row.projectId);
    await tx.delete(projectSuppliers).where(eq(projectSuppliers.id, id));
    await recordAudit(tx, ctx, {
      action: "pipeline.remove",
      entityType: "supplier",
      entityId: row.supplierId,
      diff: { projectId: row.projectId },
    });
  });
}
