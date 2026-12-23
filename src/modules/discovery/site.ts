// Company website reads: requested by a person, run by the worker, reviewed as a lead.
import { desc, eq } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { z } from "zod";
import { connectorConfigs, siteFetches } from "@/db/schema/discovery";
import { recordAudit } from "@/modules/audit";
import { enqueue, siteQueue } from "@/modules/jobs";
import { assertCan } from "@/platform/authz";
import { normalizeContact } from "@/platform/contact";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { Conflict, NotFound, ValidationFailed } from "@/platform/errors";
import type { HttpClient } from "@/platform/http";
import { uuidv7 } from "@/platform/ids";
import { bucketKey, takeToken } from "@/platform/ratelimit";
import { termsFor } from "./campaigns";
import { BOT_NAME, checkSite, readSite, SiteRefused } from "./company-site";
import { extract, siteName } from "./extract";
import { ingest, loadCities } from "./ingest";

const ID = "company-site";

/** Limits set by whoever runs the server; a workspace cannot loosen them. */
export interface OperatorPolicy {
  disabled: string[];
  deny: string[];
}

const list = (value: string) =>
  value
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);

export const operatorPolicy = (env: {
  CONNECTORS_DISABLED: string;
  SITE_DENY_LIST: string;
}): OperatorPolicy => ({
  disabled: list(env.CONNECTORS_DISABLED),
  deny: list(env.SITE_DENY_LIST),
});

export const userAgent = (appUrl: string) => `${BOT_NAME}/1.0 (+${appUrl})`;

export const siteRequestInput = z.object({
  url: z.string().trim().min(4).max(500),
  campaignId: z.union([z.literal(""), z.uuid()]).optional(),
});

const domain = z.string().regex(/^[a-z0-9\u0600-\u06ff-]+(\.[a-z0-9\u0600-\u06ff-]+)+$/);

export const siteSettingsInput = z.object({
  enabled: z.boolean(),
  deny: z
    .string()
    .max(5000)
    .transform((v) => [
      ...new Set(list(v.replace(/[\s،]+/g, ",")).map((d) => d.replace(/^www\./, ""))),
    ])
    .pipe(z.array(domain).max(200)),
});

async function settingsIn(tx: Tx) {
  const [row] = await tx
    .select()
    .from(connectorConfigs)
    .where(eq(connectorConfigs.connectorId, ID));
  return { enabled: row?.enabled ?? true, deny: row?.settings.deny ?? [] };
}

export async function getSiteSettings(database: Database, ctx: Ctx, operator: OperatorPolicy) {
  assertCan(ctx, "campaign:read");
  const settings = await database.withWorkspace(ctx, settingsIn);
  return { ...settings, disabledByOperator: operator.disabled.includes(ID) };
}

export async function saveSiteSettings(
  database: Database,
  ctx: Ctx,
  input: { enabled: boolean; deny: string },
) {
  assertCan(ctx, "connector:configure");
  const { enabled, deny } = siteSettingsInput.parse(input);
  await database.withWorkspace(ctx, async (tx) => {
    const values = { enabled, settings: { deny }, updatedBy: ctx.userId, updatedAt: new Date() };
    await tx
      .insert(connectorConfigs)
      .values({ id: uuidv7(), workspaceId: ctx.workspaceId, connectorId: ID, ...values })
      .onConflictDoUpdate({
        target: [connectorConfigs.workspaceId, connectorConfigs.connectorId],
        set: values,
      });
    await recordAudit(tx, ctx, {
      action: "connector.update",
      entityType: "connector",
      diff: { connectorId: ID, enabled, denied: deny.length },
    });
  });
}

/** Refusals that are knowable without the network are answered at once. */
export async function requestSiteFetch(
  database: Database,
  boss: PgBoss,
  ctx: Ctx,
  input: z.input<typeof siteRequestInput>,
  operator: OperatorPolicy,
) {
  assertCan(ctx, "lead:review");
  const data = siteRequestInput.parse(input);
  const id = uuidv7();
  await database.withWorkspace(ctx, async (tx) => {
    const settings = await settingsIn(tx);
    if (!settings.enabled || operator.disabled.includes(ID)) {
      throw new Conflict("Website reading is turned off", { site: "disabled" });
    }
    let url: URL;
    try {
      url = checkSite(data.url, [...operator.deny, ...settings.deny]);
    } catch (e) {
      if (e instanceof SiteRefused) throw new ValidationFailed("Refused", { site: e.code });
      throw e;
    }
    if (data.campaignId) await termsFor(tx, data.campaignId);
    await tx.insert(siteFetches).values({
      id,
      workspaceId: ctx.workspaceId,
      campaignId: data.campaignId || null,
      url: url.href,
      requestedBy: ctx.userId,
    });
    const queued = await enqueue(
      boss,
      tx,
      ctx,
      siteQueue,
      { fetchId: id },
      { dedupeKey: `site:${url.host}`, entity: { type: "site_fetch", id } },
    );
    if (!queued) throw new Conflict("This site is already being read", { site: "queued" });
  });
  return { id };
}

export async function listSiteFetches(database: Database, ctx: Ctx) {
  assertCan(ctx, "lead:read");
  return database.withWorkspace(ctx, (tx) =>
    tx.select().from(siteFetches).orderBy(desc(siteFetches.createdAt)).limit(10),
  );
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function runSiteFetch(
  deps: { database: Database; http: HttpClient; operator: OperatorPolicy; signal?: AbortSignal },
  ctx: Ctx,
  fetchId: string,
) {
  const { database, http, operator, signal } = deps;
  assertCan(ctx, "lead:review");
  const { row, settings } = await database.withWorkspace(ctx, async (tx) => {
    const [row] = await tx.select().from(siteFetches).where(eq(siteFetches.id, fetchId));
    return { row, settings: await settingsIn(tx) };
  });
  if (!row) throw new NotFound("Site read not found");
  if (row.status !== "queued") return;

  const finish = (tx: Tx, values: Partial<typeof siteFetches.$inferInsert>) =>
    tx
      .update(siteFetches)
      .set({ ...values, finishedAt: new Date() })
      .where(eq(siteFetches.id, fetchId));
  const fail = (code: string) =>
    database.withWorkspace(ctx, (tx) => finish(tx, { status: "failed", outcome: code }));

  if (!settings.enabled || operator.disabled.includes(ID)) return void (await fail("disabled"));

  const politely = async (host: string) => {
    // One request a second per host, shared by every workspace and worker.
    while (
      !(await takeToken(database.db, bucketKey("host", host), {
        capacity: 1,
        refillSeconds: 1,
      }))
    ) {
      signal?.throwIfAborted();
      await sleep(2100);
    }
  };

  let site: Awaited<ReturnType<typeof readSite>>;
  try {
    site = await readSite(row.url, {
      http,
      deny: [...operator.deny, ...settings.deny],
      politely,
      signal,
    });
  } catch (e) {
    if (e instanceof SiteRefused) return void (await fail(e.code));
    throw e;
  }

  const cities = await loadCities(database);
  await database.withWorkspace(ctx, async (tx) => {
    const terms = await termsFor(tx, row.campaignId ?? undefined);
    const item = { contentType: "text/html" as const, payload: site.payload };
    const found = extract(item, { cities, terms: terms.terms });
    // Only here is the site's own name the business's name: a pasted listing page would not be.
    const own = siteName(site.payload);
    if (own) {
      found.name = own;
      found.evidence = found.evidence.map((e) =>
        e.field === "name" ? { ...e, value: own, snippet: own } : e,
      );
    }
    // The pages are the business's own, so their address is one of its contacts.
    const website = new URL(site.url).origin;
    const norm = normalizeContact("website", website);
    if (norm && !found.contacts.some((c) => c.kind === "website" && c.norm === norm)) {
      found.contacts.push({ kind: "website", value: website, norm });
    }
    const result = await ingest(
      tx,
      ctx,
      {
        ...item,
        connectorId: ID,
        sourceUrl: site.url,
        extracted: found,
        ...(row.campaignId ? { campaignId: row.campaignId } : {}),
        ...(terms.projectId ? { projectId: terms.projectId } : {}),
      },
      { cities, terms: terms.terms },
    );
    await finish(tx, {
      status: "done",
      outcome: result.outcome,
      pages: site.pages,
      leadId: result.leadId ?? null,
    });
  });
}
