import { and, asc, count, desc, eq, ne } from "drizzle-orm";
import { cities, products } from "@/db/schema/catalog";
import { projectCities, projectProducts, projects } from "@/db/schema/projects";
import { recordAudit } from "@/modules/audit";
import { getUserNames, listMembers } from "@/platform/auth/members";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { isForeignKeyViolation } from "@/platform/db-errors";
import { Conflict, NotFound, ValidationFailed } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import {
  type ProjectFilter,
  type ProjectInput,
  type ProjectProductInput,
  type ProjectUpdateInput,
  projectInput,
  projectProductInput,
  projectUpdateInput,
} from "./contract";

/** Without a status filter, archived projects are left out. */
export async function listProjects(database: Database, ctx: Ctx, filter: ProjectFilter = {}) {
  assertCan(ctx, "project:read");
  const rows = await database.withWorkspace(ctx, (tx) =>
    tx
      .select({
        id: projects.id,
        title: projects.title,
        status: projects.status,
        targetSupplierCount: projects.targetSupplierCount,
        dueAt: projects.dueAt,
        ownerId: projects.ownerId,
        cityCount: count(projectCities.cityCode),
      })
      .from(projects)
      .leftJoin(projectCities, eq(projectCities.projectId, projects.id))
      .where(filter.status ? eq(projects.status, filter.status) : ne(projects.status, "archived"))
      .groupBy(projects.id)
      .orderBy(desc(projects.createdAt), desc(projects.id)),
  );
  const names = await getUserNames(
    database.db,
    rows.flatMap((r) => (r.ownerId ? [r.ownerId] : [])),
  );
  return rows.map((r) => ({ ...r, ownerName: r.ownerId ? (names.get(r.ownerId) ?? null) : null }));
}

export async function getProject(database: Database, ctx: Ctx, id: string) {
  assertCan(ctx, "project:read");
  const data = await database.withWorkspace(ctx, async (tx) => {
    const [project] = await tx.select().from(projects).where(eq(projects.id, id));
    if (!project) throw new NotFound("Project not found");
    const items = await tx
      .select()
      .from(projectProducts)
      .where(eq(projectProducts.projectId, id))
      .orderBy(asc(projectProducts.createdAt), asc(projectProducts.id));
    const where = await tx
      .select({ code: cities.code, name: cities.nameFa, province: cities.province })
      .from(projectCities)
      .innerJoin(cities, eq(cities.code, projectCities.cityCode))
      .where(eq(projectCities.projectId, id))
      .orderBy(asc(cities.province), asc(cities.nameNorm));
    return { project, products: items, cities: where };
  });
  const { ownerId } = data.project;
  const names = await getUserNames(database.db, ownerId ? [ownerId] : []);
  return { ...data, ownerName: ownerId ? (names.get(ownerId) ?? null) : null };
}

/** The people a project can be assigned to. */
export async function listProjectOwners(database: Database, ctx: Ctx) {
  assertCan(ctx, "project:read");
  const members = await listMembers(database.db, ctx.workspaceId);
  return members.map((m) => ({ userId: m.userId, name: m.name }));
}

async function assertMember(database: Database, ctx: Ctx, userId: string) {
  const members = await listMembers(database.db, ctx.workspaceId);
  if (!members.some((m) => m.userId === userId)) {
    throw new ValidationFailed("The owner must be a member of the workspace");
  }
}

export async function createProject(database: Database, ctx: Ctx, input: ProjectInput) {
  assertCan(ctx, "project:create");
  const data = projectInput.parse(input);
  const ownerId = data.ownerId ?? ctx.userId;
  await assertMember(database, ctx, ownerId);
  const id = uuidv7();
  await database.withWorkspace(ctx, async (tx) => {
    await tx.insert(projects).values({
      id,
      workspaceId: ctx.workspaceId,
      title: data.title,
      description: data.description ?? null,
      targetSupplierCount: data.targetSupplierCount ?? null,
      dueAt: data.dueAt ?? null,
      ownerId,
      criteria: data.criteria,
      createdBy: ctx.userId,
    });
    await recordAudit(tx, ctx, {
      action: "project.create",
      entityType: "project",
      entityId: id,
      diff: { title: data.title, ownerId },
    });
  });
  return { id };
}

/** Locks the row; an archived project cannot be changed until it is restored. */
async function lockEditable(tx: Tx, id: string) {
  const [row] = await tx.select().from(projects).where(eq(projects.id, id)).for("update");
  if (!row) throw new NotFound("Project not found");
  if (row.status === "archived") throw new Conflict("The project is archived");
  return row;
}

export async function updateProject(database: Database, ctx: Ctx, input: ProjectUpdateInput) {
  assertCan(ctx, "project:update");
  const { id, ...data } = projectUpdateInput.parse(input);
  if (data.ownerId) await assertMember(database, ctx, data.ownerId);
  await database.withWorkspace(ctx, async (tx) => {
    const before = await lockEditable(tx, id);
    const next = {
      title: data.title,
      description: data.description ?? null,
      status: data.status,
      targetSupplierCount: data.targetSupplierCount ?? null,
      dueAt: data.dueAt ?? null,
      ownerId: data.ownerId ?? before.ownerId,
      criteria: data.criteria,
    };
    // jsonb does not keep key order, so compare with sorted keys.
    const stable = (v: unknown) =>
      JSON.stringify(v, (_, x) =>
        x && typeof x === "object" && !Array.isArray(x)
          ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
          : x,
      );
    const changed = (Object.keys(next) as (keyof typeof next)[]).filter(
      (k) => stable(next[k]) !== stable(before[k]),
    );
    if (changed.length === 0) return;
    await tx
      .update(projects)
      .set({ ...next, updatedAt: new Date() })
      .where(eq(projects.id, id));
    await recordAudit(tx, ctx, {
      action: "project.update",
      entityType: "project",
      entityId: id,
      diff: {
        before: Object.fromEntries(changed.map((k) => [k, before[k]])),
        after: Object.fromEntries(changed.map((k) => [k, next[k]])),
      },
    });
  });
}

async function setArchived(database: Database, ctx: Ctx, id: string, archived: boolean) {
  assertCan(ctx, "project:archive");
  await database.withWorkspace(ctx, async (tx) => {
    const [row] = await tx.select().from(projects).where(eq(projects.id, id)).for("update");
    if (!row) throw new NotFound("Project not found");
    if ((row.status === "archived") === archived) return;
    await tx
      .update(projects)
      .set({
        status: archived ? "archived" : "draft",
        archivedAt: archived ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, id));
    await recordAudit(tx, ctx, {
      action: archived ? "project.archive" : "project.restore",
      entityType: "project",
      entityId: id,
      diff: { title: row.title },
    });
  });
}

export const archiveProject = (database: Database, ctx: Ctx, id: string) =>
  setArchived(database, ctx, id, true);
/** A restored project goes back to draft. */
export const restoreProject = (database: Database, ctx: Ctx, id: string) =>
  setArchived(database, ctx, id, false);

/** A change to the project's lists is recorded as an update of the project. */
function recordItem(tx: Tx, ctx: Ctx, projectId: string, diff: Record<string, unknown>) {
  return recordAudit(tx, ctx, {
    action: "project.update",
    entityType: "project",
    entityId: projectId,
    diff,
  });
}

export async function addProjectProduct(database: Database, ctx: Ctx, input: ProjectProductInput) {
  assertCan(ctx, "project:update");
  const data = projectProductInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    await lockEditable(tx, data.projectId);
    let { name, unit } = data;
    if (data.productId) {
      const [product] = await tx.select().from(products).where(eq(products.id, data.productId));
      if (!product) throw new NotFound("Product not found");
      name ??= product.name;
      unit ??= product.defaultUnit ?? undefined;
    }
    if (!name) throw new ValidationFailed("A product name is required");
    await tx.insert(projectProducts).values({
      id: uuidv7(),
      workspaceId: ctx.workspaceId,
      projectId: data.projectId,
      productId: data.productId ?? null,
      name,
      unit: unit ?? null,
      estQuantity: data.estQuantity ?? null,
      notes: data.notes ?? null,
    });
    await recordItem(tx, ctx, data.projectId, { productAdded: name });
  });
}

export async function removeProjectProduct(
  database: Database,
  ctx: Ctx,
  projectId: string,
  itemId: string,
) {
  assertCan(ctx, "project:update");
  await database.withWorkspace(ctx, async (tx) => {
    await lockEditable(tx, projectId);
    const [row] = await tx
      .delete(projectProducts)
      .where(and(eq(projectProducts.projectId, projectId), eq(projectProducts.id, itemId)))
      .returning({ name: projectProducts.name });
    if (!row) throw new NotFound("Project product not found");
    await recordItem(tx, ctx, projectId, { productRemoved: row.name });
  });
}

export async function addProjectCity(
  database: Database,
  ctx: Ctx,
  projectId: string,
  cityCode: string,
) {
  assertCan(ctx, "project:update");
  await database
    .withWorkspace(ctx, async (tx) => {
      await lockEditable(tx, projectId);
      const added = await tx
        .insert(projectCities)
        .values({ workspaceId: ctx.workspaceId, projectId, cityCode })
        .onConflictDoNothing()
        .returning();
      if (added.length > 0) await recordItem(tx, ctx, projectId, { cityAdded: cityCode });
    })
    .catch((e) => {
      if (isForeignKeyViolation(e)) throw new NotFound("City not found");
      throw e;
    });
}

export async function removeProjectCity(
  database: Database,
  ctx: Ctx,
  projectId: string,
  cityCode: string,
) {
  assertCan(ctx, "project:update");
  await database.withWorkspace(ctx, async (tx) => {
    await lockEditable(tx, projectId);
    const removed = await tx
      .delete(projectCities)
      .where(and(eq(projectCities.projectId, projectId), eq(projectCities.cityCode, cityCode)))
      .returning();
    if (removed.length > 0) await recordItem(tx, ctx, projectId, { cityRemoved: cityCode });
  });
}
