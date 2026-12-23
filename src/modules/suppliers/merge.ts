import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import { followUps, interactions, notes, supplierRatings } from "@/db/schema/crm";
import { supplierSources } from "@/db/schema/discovery";
import { projectSuppliers, quotes, stageTransitions } from "@/db/schema/pipeline";
import {
  addresses,
  contactPoints,
  supplierCategories,
  supplierMerges,
  supplierOfferings,
  suppliers,
  supplierTags,
} from "@/db/schema/suppliers";
import { recordAudit } from "@/modules/audit";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database } from "@/platform/db";
import { Conflict, NotFound } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { findDuplicates } from "./duplicates";
import { lockSupplier, refreshSearch } from "./service";

/** Other active suppliers, probable duplicates first. */
export async function listMergeCandidates(database: Database, ctx: Ctx, id: string) {
  assertCan(ctx, "supplier:merge");
  return database.withWorkspace(ctx, async (tx) => {
    const [self] = await tx.select().from(suppliers).where(eq(suppliers.id, id));
    if (!self) throw new NotFound("Supplier not found");
    const contacts = await tx
      .select({ key: contactPoints.valueNorm })
      .from(contactPoints)
      .where(eq(contactPoints.supplierId, id));
    const likely = await findDuplicates(tx, {
      nameMatch: self.nameMatch,
      contactKeys: contacts.flatMap((c) => c.key ?? []),
    });
    const likelyIds = new Set(likely.map((m) => m.id));
    const all = await tx
      .select({ id: suppliers.id, name: suppliers.name })
      .from(suppliers)
      .where(and(isNull(suppliers.archivedAt), ne(suppliers.id, id)))
      .orderBy(asc(suppliers.nameNorm))
      .limit(1000);
    return all
      .map((s) => ({ ...s, likely: likelyIds.has(s.id) }))
      .sort((a, b) => Number(b.likely) - Number(a.likely));
  });
}

/**
 * Moves everything from `loserId` to `winnerId` in one transaction and archives the loser.
 * What cannot exist twice (same contact, a second rating by one person, a second place on one
 * board) stays only in the merge snapshot.
 */
export async function mergeSuppliers(
  database: Database,
  ctx: Ctx,
  input: { winnerId: string; loserId: string },
) {
  assertCan(ctx, "supplier:merge");
  const { winnerId, loserId } = input;
  if (winnerId === loserId) throw new Conflict("Cannot merge a supplier into itself");
  await database.withWorkspace(ctx, async (tx) => {
    // Lock in id order so two opposite merges cannot deadlock.
    const locked = new Map<string, typeof suppliers.$inferSelect>();
    for (const id of [winnerId, loserId].sort()) locked.set(id, await lockSupplier(tx, id));
    const winner = locked.get(winnerId) as typeof suppliers.$inferSelect;
    const loser = locked.get(loserId) as typeof suppliers.$inferSelect;

    const contactsOf = (id: string) =>
      tx.select().from(contactPoints).where(eq(contactPoints.supplierId, id));
    const [mine, theirs] = [await contactsOf(winnerId), await contactsOf(loserId)];
    const places = (id: string) =>
      tx.select().from(projectSuppliers).where(eq(projectSuppliers.supplierId, id));
    const [myPlaces, theirPlaces] = [await places(winnerId), await places(loserId)];
    const myRaters = await tx
      .select({ id: supplierRatings.raterId })
      .from(supplierRatings)
      .where(eq(supplierRatings.supplierId, winnerId));
    const theirRatings = await tx
      .select()
      .from(supplierRatings)
      .where(eq(supplierRatings.supplierId, loserId));
    const history = theirPlaces.length
      ? await tx
          .select()
          .from(stageTransitions)
          .where(
            inArray(
              stageTransitions.projectSupplierId,
              theirPlaces.map((p) => p.id),
            ),
          )
      : [];

    await tx.insert(supplierMerges).values({
      id: uuidv7(),
      workspaceId: ctx.workspaceId,
      winnerId,
      loserId,
      snapshot: {
        supplier: loser,
        contacts: theirs,
        ratings: theirRatings,
        pipeline: theirPlaces,
        stageHistory: history,
      },
      mergedBy: ctx.userId,
    });

    const known = new Set(mine.map((c) => `${c.kind}|${c.valueNorm ?? c.valueRaw}`));
    const hasPrimary = mine.some((c) => c.isPrimary);
    for (const c of theirs) {
      if (known.has(`${c.kind}|${c.valueNorm ?? c.valueRaw}`)) {
        await tx.delete(contactPoints).where(eq(contactPoints.id, c.id));
      } else {
        await tx
          .update(contactPoints)
          .set({ supplierId: winnerId, isPrimary: c.isPrimary && !hasPrimary })
          .where(eq(contactPoints.id, c.id));
      }
    }
    for (const table of [
      addresses,
      supplierOfferings,
      supplierSources,
      notes,
      interactions,
      followUps,
      quotes,
    ]) {
      await tx.update(table).set({ supplierId: winnerId }).where(eq(table.supplierId, loserId));
    }
    const tagRows = await tx
      .select()
      .from(supplierTags)
      .where(eq(supplierTags.supplierId, loserId));
    if (tagRows.length > 0) {
      await tx
        .insert(supplierTags)
        .values(tagRows.map((r) => ({ ...r, supplierId: winnerId })))
        .onConflictDoNothing();
      await tx.delete(supplierTags).where(eq(supplierTags.supplierId, loserId));
    }
    const categoryRows = await tx
      .select()
      .from(supplierCategories)
      .where(eq(supplierCategories.supplierId, loserId));
    if (categoryRows.length > 0) {
      await tx
        .insert(supplierCategories)
        .values(categoryRows.map((r) => ({ ...r, supplierId: winnerId })))
        .onConflictDoNothing();
      await tx.delete(supplierCategories).where(eq(supplierCategories.supplierId, loserId));
    }
    const rated = new Set(myRaters.map((r) => r.id));
    for (const r of theirRatings) {
      if (rated.has(r.raterId)) {
        await tx.delete(supplierRatings).where(eq(supplierRatings.id, r.id));
      } else {
        await tx
          .update(supplierRatings)
          .set({ supplierId: winnerId })
          .where(eq(supplierRatings.id, r.id));
      }
    }
    const placed = new Set(myPlaces.map((p) => p.projectId));
    for (const p of theirPlaces) {
      if (placed.has(p.projectId)) {
        await tx.delete(projectSuppliers).where(eq(projectSuppliers.id, p.id));
      } else {
        await tx
          .update(projectSuppliers)
          .set({ supplierId: winnerId })
          .where(eq(projectSuppliers.id, p.id));
      }
    }

    const doNotContact = winner.doNotContact || loser.doNotContact;
    await tx
      .update(suppliers)
      .set({
        legalName: winner.legalName ?? loser.legalName,
        description: winner.description ?? loser.description,
        doNotContact,
        doNotContactReason: winner.doNotContactReason ?? loser.doNotContactReason,
      })
      .where(eq(suppliers.id, winnerId));
    await tx
      .update(suppliers)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(suppliers.id, loserId));
    await refreshSearch(tx, winnerId);
    await recordAudit(tx, ctx, {
      action: "supplier.merge",
      entityType: "supplier",
      entityId: winnerId,
      diff: { mergedId: loserId, mergedName: loser.name },
    });
  });
}
