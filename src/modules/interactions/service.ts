import { and, asc, desc, eq } from "drizzle-orm";
import type { z } from "zod";
import {
  followUps,
  interactions,
  notes,
  type RatingCriteria,
  supplierRatings,
} from "@/db/schema/crm";
import { suppliers } from "@/db/schema/suppliers";
import { recordAudit } from "@/modules/audit";
import { lockSupplier } from "@/modules/suppliers";
import { getUserNames, listMembers } from "@/platform/auth/members";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { isForeignKeyViolation } from "@/platform/db-errors";
import { NotFound, ValidationFailed } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import {
  followUpInput,
  followUpStatusInput,
  interactionInput,
  noteInput,
  RATING_CRITERIA,
  ratingInput,
} from "./contract";

type Action = "note.create" | "interaction.create" | "follow_up.create" | "follow_up.update";

const audit = (
  tx: Tx,
  ctx: Ctx,
  action: Action | "rating.save",
  supplierId: string,
  diff: object,
) =>
  recordAudit(tx, ctx, {
    action,
    entityType: "supplier",
    entityId: supplierId,
    diff: { ...diff },
  });

export async function addNote(database: Database, ctx: Ctx, input: z.input<typeof noteInput>) {
  assertCan(ctx, "interaction:create");
  const data = noteInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    await lockSupplier(tx, data.supplierId);
    await tx
      .insert(notes)
      .values({ id: uuidv7(), workspaceId: ctx.workspaceId, ...data, createdBy: ctx.userId });
    await audit(tx, ctx, "note.create", data.supplierId, {});
  });
}

export async function logInteraction(
  database: Database,
  ctx: Ctx,
  input: z.input<typeof interactionInput>,
) {
  assertCan(ctx, "interaction:create");
  const data = interactionInput.parse(input);
  await database
    .withWorkspace(ctx, async (tx) => {
      await lockSupplier(tx, data.supplierId);
      await tx.insert(interactions).values({
        id: uuidv7(),
        workspaceId: ctx.workspaceId,
        supplierId: data.supplierId,
        projectId: data.projectId ?? null,
        kind: data.kind,
        direction: data.direction,
        outcome: data.outcome ?? null,
        summary: data.summary,
        occurredAt: data.occurredAt ?? new Date(),
        createdBy: ctx.userId,
      });
      await audit(tx, ctx, "interaction.create", data.supplierId, { kind: data.kind });
    })
    .catch((e) => {
      if (isForeignKeyViolation(e)) throw new NotFound("Project not found");
      throw e;
    });
}

export async function createFollowUp(
  database: Database,
  ctx: Ctx,
  input: z.input<typeof followUpInput>,
) {
  assertCan(ctx, "follow_up:create");
  const data = followUpInput.parse(input);
  const assigneeId = data.assigneeId ?? ctx.userId;
  const members = await listMembers(database.db, ctx.workspaceId);
  if (!members.some((m) => m.userId === assigneeId)) {
    throw new ValidationFailed("The assignee must be a member of the workspace");
  }
  await database.withWorkspace(ctx, async (tx) => {
    await lockSupplier(tx, data.supplierId);
    await tx.insert(followUps).values({
      id: uuidv7(),
      workspaceId: ctx.workspaceId,
      supplierId: data.supplierId,
      title: data.title,
      dueAt: data.dueAt,
      assigneeId,
      createdBy: ctx.userId,
    });
    await audit(tx, ctx, "follow_up.create", data.supplierId, { title: data.title, assigneeId });
  });
}

/** Sales may only close or reopen a follow-up assigned to them. */
export async function setFollowUpStatus(
  database: Database,
  ctx: Ctx,
  input: z.input<typeof followUpStatusInput>,
) {
  const { id, status } = followUpStatusInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    const [row] = await tx.select().from(followUps).where(eq(followUps.id, id)).for("update");
    // Authorize before revealing whether the row exists.
    assertCan(ctx, "follow_up:update", { isOwn: row?.assigneeId === ctx.userId });
    if (!row) throw new NotFound("Follow-up not found");
    if (row.status === status) return;
    await tx
      .update(followUps)
      .set({ status, completedAt: status === "done" ? new Date() : null })
      .where(eq(followUps.id, id));
    await audit(tx, ctx, "follow_up.update", row.supplierId, {
      title: row.title,
      from: row.status,
      to: status,
    });
  });
}

/** One rating per person; saving again replaces it. */
export async function saveRating(database: Database, ctx: Ctx, input: z.input<typeof ratingInput>) {
  assertCan(ctx, "rating:create");
  const { supplierId, comment, ...criteria } = ratingInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    await lockSupplier(tx, supplierId);
    await tx
      .insert(supplierRatings)
      .values({
        id: uuidv7(),
        workspaceId: ctx.workspaceId,
        supplierId,
        raterId: ctx.userId,
        criteria,
        comment: comment ?? null,
      })
      .onConflictDoUpdate({
        target: [supplierRatings.workspaceId, supplierRatings.supplierId, supplierRatings.raterId],
        set: { criteria, comment: comment ?? null, createdAt: new Date() },
      });
    await audit(tx, ctx, "rating.save", supplierId, criteria);
  });
}

/** Everything recorded about one supplier, newest first, with names resolved. */
export async function getActivity(database: Database, ctx: Ctx, supplierId: string) {
  assertCan(ctx, "supplier:read");
  const data = await database.withWorkspace(ctx, async (tx) => ({
    notes: await tx.select().from(notes).where(eq(notes.supplierId, supplierId)),
    interactions: await tx
      .select()
      .from(interactions)
      .where(eq(interactions.supplierId, supplierId)),
    followUps: await tx
      .select()
      .from(followUps)
      .where(eq(followUps.supplierId, supplierId))
      .orderBy(asc(followUps.dueAt)),
    ratings: await tx
      .select()
      .from(supplierRatings)
      .where(eq(supplierRatings.supplierId, supplierId))
      .orderBy(desc(supplierRatings.createdAt)),
  }));
  const names = await getUserNames(
    database.db,
    [
      ...data.notes.map((x) => x.createdBy),
      ...data.interactions.map((x) => x.createdBy),
      ...data.followUps.map((x) => x.assigneeId),
      ...data.ratings.map((x) => x.raterId),
    ].flatMap((id) => (id ? [id] : [])),
  );
  const name = (id: string | null) => (id ? (names.get(id) ?? null) : null);
  const now = Date.now();
  const timeline = [
    ...data.notes.map((n) => ({
      id: n.id,
      type: "note" as const,
      at: n.createdAt,
      by: name(n.createdBy),
      text: n.body,
    })),
    ...data.interactions.map((i) => ({
      id: i.id,
      type: "interaction" as const,
      at: i.occurredAt,
      by: name(i.createdBy),
      kind: i.kind,
      direction: i.direction,
      outcome: i.outcome,
      text: i.summary,
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  const averages = Object.fromEntries(
    RATING_CRITERIA.map((key) => [
      key,
      data.ratings.length
        ? data.ratings.reduce((sum, r) => sum + r.criteria[key], 0) / data.ratings.length
        : null,
    ]),
  ) as Record<keyof RatingCriteria, number | null>;

  return {
    timeline,
    followUps: data.followUps.map((f) => ({
      ...f,
      assigneeName: name(f.assigneeId),
      overdue: f.status === "open" && f.dueAt.getTime() < now,
    })),
    ratings: {
      count: data.ratings.length,
      averages,
      mine: data.ratings.find((r) => r.raterId === ctx.userId) ?? null,
      comments: data.ratings
        .filter((r) => r.comment)
        .map((r) => ({ id: r.id, by: name(r.raterId), comment: r.comment })),
    },
  };
}

/** The viewer's open follow-ups, soonest first. */
export async function listMyFollowUps(database: Database, ctx: Ctx) {
  assertCan(ctx, "supplier:read");
  const rows = await database.withWorkspace(ctx, (tx) =>
    tx
      .select({
        id: followUps.id,
        title: followUps.title,
        dueAt: followUps.dueAt,
        supplierId: suppliers.id,
        supplierName: suppliers.name,
      })
      .from(followUps)
      .innerJoin(suppliers, eq(suppliers.id, followUps.supplierId))
      .where(and(eq(followUps.assigneeId, ctx.userId), eq(followUps.status, "open")))
      .orderBy(asc(followUps.dueAt))
      .limit(20),
  );
  const now = Date.now();
  return rows.map((r) => ({ ...r, overdue: r.dueAt.getTime() < now }));
}
