// Campaigns, their keywords, runs and manual capture.
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { PgBoss } from "pg-boss";
import { campaignRuns, campaigns, keywords, searchTasks } from "@/db/schema/discovery";
import { projectProducts, projects } from "@/db/schema/projects";
import { recordAudit } from "@/modules/audit";
import { discoveryQueue, enqueue } from "@/modules/jobs";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database, Tx } from "@/platform/db";
import { Conflict, NotFound, ValidationFailed } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { normalizeName } from "@/platform/text";
import { type CampaignInput, type CaptureInput, campaignInput, captureInput } from "./contract";
import { ingest, loadCities } from "./ingest";
import { expandKeywords } from "./keywords";

export function parseProducts(text: string) {
  return text
    .split("\n")
    .map((line) => {
      const [name = "", rest = ""] = line.split(/[:：]/);
      const synonyms = rest
        .split(/[،,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      return { name: name.trim(), synonyms };
    })
    .filter((p) => p.name)
    .slice(0, 20);
}

async function lockCampaign(tx: Tx, id: string) {
  const [row] = await tx.select().from(campaigns).where(eq(campaigns.id, id)).for("update");
  if (!row) throw new NotFound("Campaign not found");
  return row;
}

export async function saveCampaign(database: Database, ctx: Ctx, input: CampaignInput) {
  assertCan(ctx, "campaign:create");
  const data = campaignInput.parse(input);
  const config = {
    configVersion: 1 as const,
    products: parseProducts(data.products),
    supplierTypes: data.supplierTypes,
    cityCodes: data.cityCodes,
    // Phase 7 adds searchable sources; until then their tasks are reported as blocked.
    connectors: ["web-search"],
    limits: { maxTasks: data.maxTasks, maxLeads: data.maxLeads },
  };
  if (config.products.length === 0) throw new ValidationFailed("At least one product is needed");
  const id = data.id ?? uuidv7();
  await database.withWorkspace(ctx, async (tx) => {
    const [project] = await tx.select().from(projects).where(eq(projects.id, data.projectId));
    if (!project) throw new NotFound("Project not found");
    if (project.status === "archived") throw new Conflict("The project is archived");
    if (data.id) {
      await lockCampaign(tx, id);
      await tx
        .update(campaigns)
        .set({ name: data.name, config, updatedAt: new Date() })
        .where(eq(campaigns.id, id));
    } else {
      await tx.insert(campaigns).values({
        id,
        workspaceId: ctx.workspaceId,
        projectId: data.projectId,
        name: data.name,
        config,
        createdBy: ctx.userId,
      });
    }
    await recordAudit(tx, ctx, {
      action: data.id ? "campaign.update" : "campaign.create",
      entityType: "campaign",
      entityId: id,
      diff: { name: data.name, config },
    });
  });
  return { id };
}

export async function listCampaigns(database: Database, ctx: Ctx) {
  assertCan(ctx, "campaign:read");
  return database.withWorkspace(ctx, (tx) =>
    tx
      .select({ campaign: campaigns, projectTitle: projects.title })
      .from(campaigns)
      .innerJoin(projects, eq(projects.id, campaigns.projectId))
      .orderBy(desc(campaigns.createdAt))
      .limit(100),
  );
}

export async function getCampaign(database: Database, ctx: Ctx, id: string) {
  assertCan(ctx, "campaign:read");
  return database.withWorkspace(ctx, async (tx) => {
    const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.id, id));
    if (!campaign) throw new NotFound("Campaign not found");
    const terms = await tx
      .select()
      .from(keywords)
      .where(eq(keywords.campaignId, id))
      .orderBy(desc(keywords.weight), asc(keywords.termNorm));
    const runs = await tx
      .select()
      .from(campaignRuns)
      .where(eq(campaignRuns.campaignId, id))
      .orderBy(desc(campaignRuns.createdAt))
      .limit(10);
    const tasks = runs[0]
      ? await tx
          .select()
          .from(searchTasks)
          .where(eq(searchTasks.runId, runs[0].id))
          .orderBy(asc(searchTasks.id))
          .limit(200)
      : [];
    return { campaign, terms, runs, tasks };
  });
}

/** Rule-based terms, not yet approved. Terms already there keep their approval. */
export async function generateKeywords(database: Database, ctx: Ctx, campaignId: string) {
  assertCan(ctx, "campaign:create");
  const all = await loadCities(database);
  await database.withWorkspace(ctx, async (tx) => {
    const campaign = await lockCampaign(tx, campaignId);
    const { config } = campaign;
    const terms = expandKeywords({
      products: config.products,
      supplierTypes: config.supplierTypes,
      cities: all.filter((c) => config.cityCodes.includes(c.code)).map((c) => c.name),
    }).slice(0, config.limits.maxTasks);
    if (terms.length === 0) return;
    await tx
      .insert(keywords)
      .values(
        terms.map((t) => ({
          id: uuidv7(),
          workspaceId: ctx.workspaceId,
          campaignId,
          origin: "rule" as const,
          ...t,
        })),
      )
      .onConflictDoNothing();
  });
}

export async function addKeyword(database: Database, ctx: Ctx, campaignId: string, term: string) {
  assertCan(ctx, "campaign:create");
  await database.withWorkspace(ctx, async (tx) => {
    await lockCampaign(tx, campaignId);
    await tx
      .insert(keywords)
      .values({
        id: uuidv7(),
        workspaceId: ctx.workspaceId,
        campaignId,
        term,
        termNorm: normalizeName(term),
        origin: "user",
        approved: true,
        weight: 200,
      })
      .onConflictDoNothing();
  });
}

/** The given terms are approved and every other one is not. */
export async function approveKeywords(
  database: Database,
  ctx: Ctx,
  campaignId: string,
  ids: string[],
) {
  assertCan(ctx, "campaign:create");
  await database.withWorkspace(ctx, async (tx) => {
    await lockCampaign(tx, campaignId);
    await tx.update(keywords).set({ approved: false }).where(eq(keywords.campaignId, campaignId));
    if (ids.length) {
      await tx
        .update(keywords)
        .set({ approved: true })
        .where(and(eq(keywords.campaignId, campaignId), inArray(keywords.id, ids)));
    }
    await tx
      .update(campaigns)
      .set({ status: ids.length ? "ready" : "draft", updatedAt: new Date() })
      .where(eq(campaigns.id, campaignId));
  });
}

export async function startRun(database: Database, boss: PgBoss, ctx: Ctx, campaignId: string) {
  assertCan(ctx, "campaign:run");
  const runId = uuidv7();
  await database.withWorkspace(ctx, async (tx) => {
    const campaign = await lockCampaign(tx, campaignId);
    if (campaign.status !== "ready") throw new Conflict("Approve keywords before running");
    const active = await tx
      .select({ id: campaignRuns.id })
      .from(campaignRuns)
      .where(
        and(
          eq(campaignRuns.campaignId, campaignId),
          inArray(campaignRuns.status, ["queued", "running"]),
        ),
      );
    if (active.length) throw new Conflict("A run is already in progress");
    await tx
      .insert(campaignRuns)
      .values({ id: runId, workspaceId: ctx.workspaceId, campaignId, startedBy: ctx.userId });
    await enqueue(
      boss,
      tx,
      ctx,
      discoveryQueue,
      { runId },
      {
        dedupeKey: `discovery:${runId}`,
        entity: { type: "campaign_run", id: runId },
      },
    );
    await recordAudit(tx, ctx, {
      action: "campaign.run",
      entityType: "campaign",
      entityId: campaignId,
      diff: { runId },
    });
  });
  return { runId };
}

export async function cancelRun(database: Database, ctx: Ctx, runId: string) {
  assertCan(ctx, "campaign:cancel");
  await database.withWorkspace(ctx, async (tx) => {
    const [run] = await tx
      .select()
      .from(campaignRuns)
      .where(eq(campaignRuns.id, runId))
      .for("update");
    if (!run) throw new NotFound("Run not found");
    if (run.status !== "queued" && run.status !== "running") return;
    await tx
      .update(campaignRuns)
      .set({ status: "cancelled", finishedAt: new Date() })
      .where(eq(campaignRuns.id, runId));
    await recordAudit(tx, ctx, {
      action: "campaign.cancel",
      entityType: "campaign",
      entityId: run.campaignId,
      diff: { runId },
    });
  });
}

/** Product words to look for in captured text. */
export async function termsFor(tx: Tx, campaignId: string | undefined) {
  if (campaignId) {
    const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.id, campaignId));
    if (!campaign) throw new NotFound("Campaign not found");
    return {
      projectId: campaign.projectId,
      terms: campaign.config.products.flatMap((p) => [p.name, ...p.synonyms]),
    };
  }
  const names = await tx.selectDistinct({ name: projectProducts.name }).from(projectProducts);
  return { projectId: null, terms: names.map((n) => n.name) };
}

/** Pasted text or link. Nothing is fetched: only what the user gave is read. */
export async function capture(database: Database, ctx: Ctx, input: CaptureInput) {
  assertCan(ctx, "lead:review");
  const data = captureInput.parse(input);
  const cities = await loadCities(database);
  return database.withWorkspace(ctx, async (tx) => {
    const { projectId, terms } = await termsFor(tx, data.campaignId);
    const result = await ingest(
      tx,
      ctx,
      {
        connectorId: "manual-capture",
        contentType: /<\/?[a-z][\s\S]*>/i.test(data.text) ? "text/html" : "text/plain",
        payload: data.text || (data.url ?? ""),
        ...(data.url ? { sourceUrl: data.url } : {}),
        campaignId: data.campaignId ?? null,
        projectId,
      },
      { cities, terms },
    );
    await recordAudit(tx, ctx, {
      action: "lead.capture",
      entityType: "lead",
      ...(result.leadId ? { entityId: result.leadId } : {}),
      diff: { outcome: result.outcome, url: data.url },
    });
    return result;
  });
}
