// One raw item -> stored immutably -> extracted -> resolved against leads and suppliers.
// Everything happens in the caller's transaction, so a re-run never half-applies.
import { createHash } from "node:crypto";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { cities } from "@/db/schema/catalog";
import {
  duplicateCandidates,
  leadContacts,
  leadEvidence,
  leads,
  rawResults,
  supplierSources,
} from "@/db/schema/discovery";
import { addresses, contactPoints, suppliers } from "@/db/schema/suppliers";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { uuidv7 } from "@/platform/ids";
import { matchName, normalizeName } from "@/platform/text";
import type { RawItem } from "./connectors";
import { EXTRACTOR_VERSION, type ExtractContext, type Extracted, extract } from "./extract";
import { ATTACH, type Identity, REVIEW, scoreMatch } from "./resolve";

export type Outcome = "new" | "review" | "attached" | "known_supplier" | "seen" | "nothing";

export interface IngestInput extends RawItem {
  connectorId: string;
  campaignId?: string | null;
  projectId?: string | null;
  /** Fields already known (mapped spreadsheet columns) instead of extraction from text. */
  extracted?: Extracted;
}

export async function loadCities(database: Database): Promise<ExtractContext["cities"]> {
  return database.db.select({ code: cities.code, name: cities.nameFa }).from(cities);
}

/** An estimate of how much there is to review, never a judgement of the business. */
export function qualityScore(lead: {
  contacts: { kind: string }[];
  address: string | null;
  cityCode: string | null;
  products: string[];
  type: string;
  sourceCount: number;
}) {
  const has = (...kinds: string[]) => lead.contacts.some((c) => kinds.includes(c.kind));
  const breakdown: Record<string, number> = {};
  if (has("mobile", "phone", "whatsapp")) breakdown.phone = 25;
  if (lead.address || lead.cityCode) breakdown.location = 15;
  if (has("website", "instagram", "telegram", "bale", "eitaa", "rubika", "email"))
    breakdown.online = 10;
  if (lead.products.length) breakdown.product = 30;
  if (lead.type !== "other") breakdown.type = 10;
  if (lead.sourceCount > 1) breakdown.sources = 10;
  const score = Object.values(breakdown).reduce((a, b) => a + b, 0);
  return { score, scoreBreakdown: breakdown };
}

/** Recomputes the derived fields of a lead after its data changed. */
export async function rescore(tx: Tx, leadId: string) {
  const [lead] = await tx.select().from(leads).where(eq(leads.id, leadId));
  if (!lead) return;
  const contacts = await tx.select().from(leadContacts).where(eq(leadContacts.leadId, leadId));
  await tx
    .update(leads)
    .set(qualityScore({ ...lead, contacts }))
    .where(eq(leads.id, leadId));
}

interface Match {
  type: "lead" | "supplier";
  id: string;
  score: number;
  reasons: string[];
  rejected: boolean;
}

/** Blocking (shared contact or similar name) then scoring. */
export async function findMatches(tx: Tx, identity: Identity, exclude?: string): Promise<Match[]> {
  const keys = identity.contacts.map((c) => c.norm);
  const similar = (column: typeof leads.nameMatch | typeof suppliers.nameMatch) =>
    identity.nameMatch
      ? sql`${column} % ${identity.nameMatch} and similarity(${column}, ${identity.nameMatch}) >= 0.5`
      : undefined;

  const byContact = keys.length
    ? (
        await tx
          .select({ id: leadContacts.leadId })
          .from(leadContacts)
          .where(inArray(leadContacts.valueNorm, keys))
          .limit(50)
      ).map((r) => r.id)
    : [];
  const leadRows = await tx
    .select()
    .from(leads)
    .where(
      or(byContact.length ? inArray(leads.id, byContact) : undefined, similar(leads.nameMatch)),
    )
    .limit(30);
  const ownContacts = keys.length
    ? (
        await tx
          .select({ id: contactPoints.supplierId })
          .from(contactPoints)
          .where(inArray(contactPoints.valueNorm, keys))
          .limit(50)
      ).map((r) => r.id)
    : [];
  const supplierRows = await tx
    .select()
    .from(suppliers)
    .where(
      and(
        isNull(suppliers.archivedAt),
        or(
          ownContacts.length ? inArray(suppliers.id, ownContacts) : undefined,
          similar(suppliers.nameMatch),
        ),
      ),
    )
    .limit(30);

  const matches: Match[] = [];
  const leadIds = leadRows.map((l) => l.id);
  const lc = leadIds.length
    ? await tx.select().from(leadContacts).where(inArray(leadContacts.leadId, leadIds))
    : [];
  for (const lead of leadRows) {
    if (lead.id === exclude || lead.status === "merged" || lead.status === "approved") continue;
    const other = {
      nameMatch: lead.nameMatch,
      cityCode: lead.cityCode,
      contacts: lc
        .filter((c) => c.leadId === lead.id)
        .map((c) => ({ kind: c.kind, norm: c.valueNorm })),
    };
    const rejected =
      lead.status === "rejected" && other.contacts.some((c) => keys.includes(c.norm));
    matches.push({ type: "lead", id: lead.id, rejected, ...scoreMatch(identity, other) });
  }
  const supplierIds = supplierRows.map((s) => s.id);
  if (supplierIds.length) {
    const sc = await tx
      .select()
      .from(contactPoints)
      .where(inArray(contactPoints.supplierId, supplierIds));
    const places = await tx
      .select({ supplierId: addresses.supplierId, cityCode: addresses.cityCode })
      .from(addresses)
      .where(inArray(addresses.supplierId, supplierIds))
      .orderBy(asc(addresses.id));
    for (const s of supplierRows) {
      const other = {
        nameMatch: s.nameMatch,
        cityCode: places.find((p) => p.supplierId === s.id)?.cityCode ?? null,
        contacts: sc
          .filter((c) => c.supplierId === s.id && c.valueNorm)
          .map((c) => ({ kind: c.kind, norm: c.valueNorm ?? "" })),
      };
      matches.push({ type: "supplier", id: s.id, rejected: false, ...scoreMatch(identity, other) });
    }
  }
  return matches.sort((a, b) => b.score - a.score);
}

export async function ingest(
  tx: Tx,
  ctx: Pick<Ctx, "workspaceId" | "userId">,
  input: IngestInput,
  context: ExtractContext,
): Promise<{ outcome: Outcome; leadId?: string; supplierId?: string }> {
  // One ingestion at a time per workspace: two copies of a business must see each other.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ingest:${ctx.workspaceId}`}))`);
  const rawId = uuidv7();
  const sourceUrlNorm = input.sourceUrl
    ? input.sourceUrl
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\/(www\.)?/, "")
        .replace(/\/+$/, "")
    : "";
  const stored = await tx
    .insert(rawResults)
    .values({
      id: rawId,
      workspaceId: ctx.workspaceId,
      campaignId: input.campaignId ?? null,
      connectorId: input.connectorId,
      sourceUrl: input.sourceUrl ?? null,
      sourceUrlNorm,
      contentHash: createHash("sha256").update(input.payload).digest("hex"),
      contentType: input.contentType,
      payload: input.payload,
      capturedBy: ctx.userId,
    })
    .onConflictDoNothing()
    .returning({ id: rawResults.id });
  if (stored.length === 0) return { outcome: "seen" };

  const found = input.extracted ?? extract(input, context);
  const name = found.name || found.contacts[0]?.value || "";
  if (name.length < 2 || (!found.name && found.contacts.length === 0)) {
    return { outcome: "nothing" };
  }
  const nameMatch = matchName(name);
  const identity = { nameMatch, cityCode: found.cityCode, contacts: found.contacts };
  const matches = await findMatches(tx, identity);
  const best = matches.find((m) => m.rejected) ?? matches[0];

  const evidenceFor = async (leadId: string) => {
    if (found.evidence.length === 0) return;
    await tx
      .insert(leadEvidence)
      .values(
        found.evidence.map((e) => ({
          id: uuidv7(),
          workspaceId: ctx.workspaceId,
          leadId,
          rawResultId: rawId,
          field: e.field,
          value: e.value,
          spanStart: e.start,
          spanEnd: e.end,
          snippet: e.snippet,
          extractorVersion: EXTRACTOR_VERSION,
        })),
      )
      .onConflictDoNothing();
  };
  const addContacts = async (leadId: string) => {
    if (found.contacts.length === 0) return 0;
    const added = await tx
      .insert(leadContacts)
      .values(
        found.contacts.map((c) => ({
          id: uuidv7(),
          workspaceId: ctx.workspaceId,
          leadId,
          kind: c.kind,
          valueRaw: c.value,
          valueNorm: c.norm,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: leadContacts.id });
    return added.length;
  };

  if (best && (best.rejected || best.score >= ATTACH)) {
    if (best.type === "supplier") {
      // Already in the CRM: keep where it was seen, create nothing to review.
      await tx.insert(supplierSources).values(
        found.evidence.map((e) => ({
          id: uuidv7(),
          workspaceId: ctx.workspaceId,
          supplierId: best.id,
          field: e.field,
          value: e.value,
          rawResultId: rawId,
          sourceKind: input.connectorId,
          sourceUrl: input.sourceUrl ?? null,
          snippet: e.snippet,
          observedAt: new Date(),
        })),
      );
      return { outcome: "known_supplier", supplierId: best.id };
    }
    const added = await addContacts(best.id);
    await evidenceFor(best.id);
    await tx
      .update(leads)
      .set({
        sourceCount: sql`${leads.sourceCount} + 1`,
        lastSeenAt: new Date(),
        // A rejected lead comes back only with something new to judge.
        ...(best.rejected && added > 0 ? { status: "needs_review" as const } : {}),
        cityCode: sql`coalesce(${leads.cityCode}, ${found.cityCode})`,
        address: sql`coalesce(${leads.address}, ${found.address})`,
      })
      .where(eq(leads.id, best.id));
    await rescore(tx, best.id);
    return { outcome: "attached", leadId: best.id };
  }

  const review = matches.filter((m) => m.score >= REVIEW).slice(0, 5);
  const leadId = uuidv7();
  await tx.insert(leads).values({
    id: leadId,
    workspaceId: ctx.workspaceId,
    campaignId: input.campaignId ?? null,
    projectId: input.projectId ?? null,
    status: review.length ? "possible_duplicate" : "needs_review",
    name: name.slice(0, 160),
    nameNorm: normalizeName(name),
    nameMatch,
    type: found.type,
    cityCode: found.cityCode,
    address: found.address,
    products: found.products,
    ...qualityScore({ ...found, sourceCount: 1 }),
  });
  await addContacts(leadId);
  await evidenceFor(leadId);
  if (review.length) {
    await tx.insert(duplicateCandidates).values(
      review.map((m) => ({
        id: uuidv7(),
        workspaceId: ctx.workspaceId,
        leadId,
        otherType: m.type,
        otherId: m.id,
        score: m.score,
        reasons: m.reasons,
      })),
    );
  }
  return { outcome: review.length ? "review" : "new", leadId };
}
