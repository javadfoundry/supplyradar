// The review queue and promotion (DISCOVERY-ENGINE §8-9). Discovered data reaches the CRM only here.
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { cities } from "@/db/schema/catalog";
import {
  duplicateCandidates,
  leadContacts,
  leadEvidence,
  leads,
  rawResults,
  supplierSources,
} from "@/db/schema/discovery";
import { addresses, contactPoints, supplierOfferings, suppliers } from "@/db/schema/suppliers";
import { recordAudit } from "@/modules/audit";
import { rescore } from "@/modules/discovery/ingest";
import { placeSupplier } from "@/modules/pipeline";
import { lockSupplier, refreshSearch } from "@/modules/suppliers";
import { assertCan, can } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { Conflict, NotFound } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { matchName, normalizeName } from "@/platform/text";
import {
  approveInput,
  duplicateInput,
  LEAD_PAGE_SIZE,
  type LeadFilter,
  leadUpdateInput,
  rejectInput,
} from "./contract";

const UNIQUE_KINDS = ["mobile", "phone", "email", "website"];
const OPEN = ["needs_review", "possible_duplicate"] as const;

export async function listLeads(database: Database, ctx: Ctx, filter: LeadFilter) {
  assertCan(ctx, "lead:read");
  const where = and(
    eq(leads.status, filter.status),
    filter.campaignId ? eq(leads.campaignId, filter.campaignId) : undefined,
    filter.projectId ? eq(leads.projectId, filter.projectId) : undefined,
    filter.q
      ? sql`${leads.nameNorm} like ${`%${normalizeName(filter.q).replace(/[\\%_]/g, "\\$&")}%`}`
      : undefined,
    filter.hasPhone
      ? sql`exists (select 1 from ${leadContacts} where ${leadContacts.leadId} = ${leads.id} and ${leadContacts.kind} in ('mobile','phone'))`
      : undefined,
  );
  return database.withWorkspace(ctx, async (tx) => {
    const [total] = await tx.select({ n: count() }).from(leads).where(where);
    const rows = await tx
      .select({ lead: leads, city: cities.nameFa })
      .from(leads)
      .leftJoin(cities, eq(cities.code, leads.cityCode))
      .where(where)
      // Deferred leads wait at the end.
      .orderBy(sql`${leads.deferredAt} asc nulls first`, desc(leads.score), desc(leads.id))
      .limit(LEAD_PAGE_SIZE)
      .offset((filter.page - 1) * LEAD_PAGE_SIZE);
    return { rows, total: total?.n ?? 0 };
  });
}

export async function getLead(database: Database, ctx: Ctx, id: string) {
  assertCan(ctx, "lead:read");
  return database.withWorkspace(ctx, async (tx) => {
    const [found] = await tx
      .select({ lead: leads, city: cities.nameFa })
      .from(leads)
      .leftJoin(cities, eq(cities.code, leads.cityCode))
      .where(eq(leads.id, id));
    if (!found) throw new NotFound("Lead not found");
    const seeContacts = can(ctx, "contact:read");
    const contacts = seeContacts
      ? await tx.select().from(leadContacts).where(eq(leadContacts.leadId, id))
      : null;
    // Snippets quote the source, contacts included, so they need the same permission.
    const evidence = seeContacts
      ? await tx
          .select({
            evidence: leadEvidence,
            connectorId: rawResults.connectorId,
            sourceUrl: rawResults.sourceUrl,
            fetchedAt: rawResults.fetchedAt,
          })
          .from(leadEvidence)
          .innerJoin(rawResults, eq(rawResults.id, leadEvidence.rawResultId))
          .where(eq(leadEvidence.leadId, id))
          .orderBy(asc(leadEvidence.createdAt), asc(leadEvidence.id))
      : [];
    const candidates = await tx
      .select()
      .from(duplicateCandidates)
      .where(and(eq(duplicateCandidates.leadId, id), eq(duplicateCandidates.status, "open")))
      .orderBy(desc(duplicateCandidates.score));
    const duplicates = [];
    for (const c of candidates) {
      const table = c.otherType === "lead" ? leads : suppliers;
      const [other] = await tx
        .select({ name: table.name })
        .from(table)
        .where(eq(table.id, c.otherId));
      if (other) duplicates.push({ ...c, name: other.name });
    }
    return { ...found, contacts, evidence, duplicates };
  });
}

async function lockLead(tx: Tx, id: string) {
  const [lead] = await tx.select().from(leads).where(eq(leads.id, id)).for("update");
  if (!lead) throw new NotFound("Lead not found");
  if (!(OPEN as readonly string[]).includes(lead.status)) {
    throw new Conflict("The lead has already been decided");
  }
  return lead;
}

const sourcesOf = async (tx: Tx, ctx: Ctx, leadId: string, supplierId: string) => {
  const rows = await tx
    .select({ e: leadEvidence, raw: rawResults })
    .from(leadEvidence)
    .innerJoin(rawResults, eq(rawResults.id, leadEvidence.rawResultId))
    .where(eq(leadEvidence.leadId, leadId));
  if (rows.length === 0) return;
  await tx.insert(supplierSources).values(
    rows.map(({ e, raw }) => ({
      id: uuidv7(),
      workspaceId: ctx.workspaceId,
      supplierId,
      field: e.field,
      value: e.value,
      rawResultId: raw.id,
      sourceKind: raw.connectorId,
      sourceUrl: raw.sourceUrl,
      snippet: e.snippet,
      leadId,
      observedAt: raw.fetchedAt,
    })),
  );
};

/** Adds the lead's contacts that no supplier holds yet. */
async function copyContacts(tx: Tx, ctx: Ctx, leadId: string, supplierId: string, first: boolean) {
  const found = await tx
    .select()
    .from(leadContacts)
    .where(eq(leadContacts.leadId, leadId))
    .orderBy(sql`array_position(array['mobile','phone','whatsapp'], ${leadContacts.kind})`);
  const keys = found.map((c) => c.valueNorm);
  const taken = keys.length
    ? await tx.select().from(contactPoints).where(inArray(contactPoints.valueNorm, keys))
    : [];
  const free = found.filter(
    (c) =>
      !taken.some(
        (t) =>
          t.kind === c.kind &&
          t.valueNorm === c.valueNorm &&
          (UNIQUE_KINDS.includes(c.kind) || t.supplierId === supplierId),
      ),
  );
  if (free.length === 0) return;
  await tx.insert(contactPoints).values(
    free.map((c, i) => ({
      id: uuidv7(),
      workspaceId: ctx.workspaceId,
      supplierId,
      kind: c.kind,
      valueRaw: c.valueRaw,
      valueNorm: c.valueNorm,
      isPrimary: first && i === 0,
    })),
  );
}

const decided = (ctx: Ctx) => ({ reviewedBy: ctx.userId, reviewedAt: new Date() });
const closeCandidates = (tx: Tx, leadId: string, status: "merged" | "dismissed") =>
  tx
    .update(duplicateCandidates)
    .set({ status })
    .where(and(eq(duplicateCandidates.leadId, leadId), eq(duplicateCandidates.status, "open")));

/** Promotion: one transaction, with the duplicate check repeated inside it. */
export async function approveLead(
  database: Database,
  ctx: Ctx,
  input: { leadId: string; projectId?: string; allowSimilarName?: boolean },
): Promise<{ supplierId: string }> {
  assertCan(ctx, "lead:review");
  assertCan(ctx, "supplier:create");
  const data = approveInput.parse(input);
  const supplierId = uuidv7();
  await database.withWorkspace(ctx, async (tx) => {
    // Also held by ingestion, so nothing matching can appear between the check and the insert.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ingest:${ctx.workspaceId}`}))`);
    const lead = await lockLead(tx, data.leadId);
    if (lead.status !== "needs_review") {
      throw new Conflict("Decide about the possible duplicate first");
    }
    const contacts = await tx.select().from(leadContacts).where(eq(leadContacts.leadId, lead.id));
    const keys = contacts.filter((c) => UNIQUE_KINDS.includes(c.kind)).map((c) => c.valueNorm);
    if (keys.length) {
      const [owner] = await tx
        .select({ id: suppliers.id, name: suppliers.name })
        .from(contactPoints)
        .innerJoin(suppliers, eq(suppliers.id, contactPoints.supplierId))
        .where(
          and(inArray(contactPoints.valueNorm, keys), inArray(contactPoints.kind, UNIQUE_KINDS)),
        )
        .limit(1);
      if (owner) {
        throw new Conflict("Contact already recorded", {
          supplierId: owner.id,
          supplierName: owner.name,
        });
      }
    }
    if (!data.allowSimilarName) {
      const [same] = await tx
        .select({ id: suppliers.id, name: suppliers.name })
        .from(suppliers)
        .where(eq(suppliers.nameMatch, lead.nameMatch))
        .limit(1);
      if (same) {
        throw new Conflict("A supplier has this name", {
          similar: true,
          supplierName: same.name,
        });
      }
    }
    await tx.insert(suppliers).values({
      id: supplierId,
      workspaceId: ctx.workspaceId,
      name: lead.name,
      nameNorm: lead.nameNorm,
      nameMatch: lead.nameMatch,
      type: lead.type,
      description: lead.description,
      assigneeId: ctx.userId,
      createdBy: ctx.userId,
    });
    await copyContacts(tx, ctx, lead.id, supplierId, true);
    if (lead.cityCode || lead.address) {
      await tx.insert(addresses).values({
        id: uuidv7(),
        workspaceId: ctx.workspaceId,
        supplierId,
        cityCode: lead.cityCode,
        addressText: lead.address,
      });
    }
    if (lead.products.length) {
      await tx.insert(supplierOfferings).values(
        lead.products.map((product) => ({
          id: uuidv7(),
          workspaceId: ctx.workspaceId,
          supplierId,
          text: product,
          textNorm: normalizeName(product),
        })),
      );
    }
    await sourcesOf(tx, ctx, lead.id, supplierId);
    await refreshSearch(tx, supplierId);
    await recordAudit(tx, ctx, {
      action: "supplier.create",
      entityType: "supplier",
      entityId: supplierId,
      diff: { name: lead.name, fromLead: lead.id },
    });
    const projectId = data.projectId ?? lead.projectId;
    if (projectId) await placeSupplier(tx, ctx, projectId, supplierId);
    await closeCandidates(tx, lead.id, "dismissed");
    await tx
      .update(leads)
      .set({ status: "approved", promotedSupplierId: supplierId, ...decided(ctx) })
      .where(eq(leads.id, lead.id));
    await recordAudit(tx, ctx, {
      action: "lead.approve",
      entityType: "lead",
      entityId: lead.id,
      diff: { supplierId },
    });
  });
  return { supplierId };
}

export async function rejectLeads(
  database: Database,
  ctx: Ctx,
  input: { leadIds: string[]; reason: string; note?: string | undefined },
) {
  assertCan(ctx, "lead:review");
  const data = rejectInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    for (const id of [...data.leadIds].sort()) {
      await lockLead(tx, id);
      await closeCandidates(tx, id, "dismissed");
      await tx
        .update(leads)
        .set({
          status: "rejected",
          rejectReason: data.reason,
          rejectNote: data.note ?? null,
          ...decided(ctx),
        })
        .where(eq(leads.id, id));
      await recordAudit(tx, ctx, {
        action: "lead.reject",
        entityType: "lead",
        entityId: id,
        diff: { reason: data.reason },
      });
    }
  });
}

export async function deferLead(database: Database, ctx: Ctx, leadId: string) {
  assertCan(ctx, "lead:review");
  await database.withWorkspace(ctx, async (tx) => {
    await lockLead(tx, leadId);
    await tx.update(leads).set({ deferredAt: new Date() }).where(eq(leads.id, leadId));
    await recordAudit(tx, ctx, {
      action: "lead.update",
      entityType: "lead",
      entityId: leadId,
      diff: { deferred: true },
    });
  });
}

export async function updateLead(
  database: Database,
  ctx: Ctx,
  input: { leadId: string; name: string; type: string; cityCode?: string; address?: string },
) {
  assertCan(ctx, "lead:review");
  const data = leadUpdateInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    const before = await lockLead(tx, data.leadId);
    const next = {
      name: data.name,
      type: data.type,
      cityCode: data.cityCode ?? null,
      address: data.address ?? null,
    };
    await tx
      .update(leads)
      .set({ ...next, nameNorm: normalizeName(data.name), nameMatch: matchName(data.name) })
      .where(eq(leads.id, data.leadId));
    await rescore(tx, data.leadId);
    await recordAudit(tx, ctx, {
      action: "lead.update",
      entityType: "lead",
      entityId: data.leadId,
      diff: {
        before: {
          name: before.name,
          type: before.type,
          cityCode: before.cityCode,
          address: before.address,
        },
        after: next,
      },
    });
  });
}

/** "These are different": the lead returns to the normal queue once none is left open. */
export async function dismissDuplicate(
  database: Database,
  ctx: Ctx,
  input: { leadId: string; otherId: string },
) {
  assertCan(ctx, "lead:review");
  const { leadId, otherId } = duplicateInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    await lockLead(tx, leadId);
    await tx
      .update(duplicateCandidates)
      .set({ status: "dismissed" })
      .where(and(eq(duplicateCandidates.leadId, leadId), eq(duplicateCandidates.otherId, otherId)));
    const open = await tx.$count(
      duplicateCandidates,
      and(eq(duplicateCandidates.leadId, leadId), eq(duplicateCandidates.status, "open")),
    );
    if (open === 0) {
      await tx.update(leads).set({ status: "needs_review" }).where(eq(leads.id, leadId));
    }
    await recordAudit(tx, ctx, {
      action: "lead.update",
      entityType: "lead",
      entityId: leadId,
      diff: { notDuplicateOf: otherId },
    });
  });
}

/** "Same business": the lead's data joins the supplier or the other lead, and it is closed. */
export async function mergeLead(
  database: Database,
  ctx: Ctx,
  input: { leadId: string; otherId: string },
) {
  assertCan(ctx, "lead:review");
  const { leadId, otherId } = duplicateInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ingest:${ctx.workspaceId}`}))`);
    const lead = await lockLead(tx, leadId);
    const [candidate] = await tx
      .select()
      .from(duplicateCandidates)
      .where(and(eq(duplicateCandidates.leadId, leadId), eq(duplicateCandidates.otherId, otherId)));
    if (!candidate) throw new NotFound("Duplicate not found");
    if (candidate.otherType === "supplier") {
      assertCan(ctx, "supplier:update");
      await lockSupplier(tx, otherId);
      await copyContacts(tx, ctx, leadId, otherId, false);
      await sourcesOf(tx, ctx, leadId, otherId);
      await refreshSearch(tx, otherId);
    } else {
      await lockLead(tx, otherId);
      await tx.execute(sql`
        insert into lead_contact_points (id, workspace_id, lead_id, kind, value_raw, value_norm)
        select gen_random_uuid(), workspace_id, ${otherId}, kind, value_raw, value_norm
        from lead_contact_points where lead_id = ${leadId}
        on conflict do nothing`);
      await tx.update(leadEvidence).set({ leadId: otherId }).where(eq(leadEvidence.leadId, leadId));
      await tx
        .update(leads)
        .set({ sourceCount: sql`${leads.sourceCount} + ${lead.sourceCount}` })
        .where(eq(leads.id, otherId));
      await rescore(tx, otherId);
    }
    await closeCandidates(tx, leadId, "merged");
    await tx
      .update(leads)
      .set({ status: "merged", ...decided(ctx) })
      .where(eq(leads.id, leadId));
    await recordAudit(tx, ctx, {
      action: "lead.merge",
      entityType: "lead",
      entityId: leadId,
      diff: { into: candidate.otherType, intoId: otherId },
    });
  });
}

/** Where a supplier's data came from. */
export async function listSources(database: Database, ctx: Ctx, supplierId: string) {
  assertCan(ctx, "supplier:read");
  if (!can(ctx, "contact:read")) return [];
  return database.withWorkspace(ctx, (tx) =>
    tx
      .select()
      .from(supplierSources)
      .where(eq(supplierSources.supplierId, supplierId))
      .orderBy(desc(supplierSources.observedAt), asc(supplierSources.id))
      .limit(100),
  );
}
