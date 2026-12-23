// The `discovery.run` job: plan the tasks, run those a source allows, ingest what comes back.
// Re-running after a crash skips finished tasks and ignores results already stored.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { campaignRuns, campaigns, keywords, leads, searchTasks } from "@/db/schema/discovery";
import { assertCan } from "@/platform/authz";
import type { Ctx } from "@/platform/context";
import type { Database } from "@/platform/db";
import { uuidv7 } from "@/platform/ids";
import { type Connector, canSearch, findConnector, type RawItem } from "./connectors";
import { ingest, loadCities } from "./ingest";

export interface RunDeps {
  database: Database;
  connectors: readonly Connector[];
  signal?: AbortSignal;
}

const MAX_RESULTS_PER_TASK = 50;

export async function runCampaign(deps: RunDeps, ctx: Ctx, runId: string): Promise<void> {
  assertCan(ctx, "campaign:run");
  const { database, connectors, signal } = deps;
  const cities = await loadCities(database);

  const plan = await database.withWorkspace(ctx, async (tx) => {
    const [run] = await tx
      .select()
      .from(campaignRuns)
      .where(eq(campaignRuns.id, runId))
      .for("update");
    if (run?.status !== "queued" && run?.status !== "running") return null;
    const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.id, run.campaignId));
    if (!campaign) return null;
    const terms = await tx
      .select()
      .from(keywords)
      .where(and(eq(keywords.campaignId, campaign.id), eq(keywords.approved, true)))
      .orderBy(sql`${keywords.weight} desc`, asc(keywords.termNorm));
    const tasks = terms
      .flatMap((term) =>
        campaign.config.connectors.map((connectorId) => ({
          id: uuidv7(),
          workspaceId: ctx.workspaceId,
          runId,
          connectorId,
          query: term.term,
          status: canSearch(findConnector(connectors, connectorId))
            ? ("pending" as const)
            : ("blocked" as const),
          idemKey: `${connectorId}:${term.termNorm}`,
        })),
      )
      .slice(0, campaign.config.limits.maxTasks);
    if (tasks.length) await tx.insert(searchTasks).values(tasks).onConflictDoNothing();
    await tx
      .update(campaignRuns)
      .set({ status: "running", startedAt: run.startedAt ?? new Date() })
      .where(eq(campaignRuns.id, runId));
    return { campaign };
  });
  if (!plan) return;
  const { campaign } = plan;
  const terms = campaign.config.products.flatMap((p) => [p.name, ...p.synonyms]);

  const todo = await database.withWorkspace(ctx, (tx) =>
    tx
      .select()
      .from(searchTasks)
      .where(and(eq(searchTasks.runId, runId), inArray(searchTasks.status, ["pending", "running"])))
      .orderBy(asc(searchTasks.id)),
  );

  for (const task of todo) {
    signal?.throwIfAborted();
    const stop = await database.withWorkspace(ctx, async (tx) => {
      const [run] = await tx.select().from(campaignRuns).where(eq(campaignRuns.id, runId));
      if (run?.status !== "running") return true;
      const created = await tx.$count(leads, eq(leads.campaignId, campaign.id));
      const full = created >= campaign.config.limits.maxLeads;
      await tx
        .update(searchTasks)
        .set(full ? { status: "skipped" } : { status: "running", attempts: task.attempts + 1 })
        .where(eq(searchTasks.id, task.id));
      return false;
    });
    if (stop) return;
    const connector = findConnector(connectors, task.connectorId);
    if (!canSearch(connector) || !connector?.search) continue;

    // The source is read outside any transaction; one failing source does not stop the others.
    const items: RawItem[] = [];
    let errorCode: string | null = null;
    try {
      for await (const item of connector.search(task, signal ?? new AbortController().signal)) {
        items.push(item);
        if (items.length >= MAX_RESULTS_PER_TASK) break;
      }
    } catch (e) {
      if (signal?.aborted) throw e;
      errorCode = e instanceof Error ? e.message.slice(0, 200) : "error";
    }
    for (const item of items) {
      await database.withWorkspace(ctx, async (tx) => {
        const [current] = await tx.select().from(searchTasks).where(eq(searchTasks.id, task.id));
        if (current?.status !== "running") return;
        const { outcome } = await ingest(
          tx,
          ctx,
          {
            ...item,
            connectorId: task.connectorId,
            campaignId: campaign.id,
            projectId: campaign.projectId,
          },
          { cities, terms },
        );
        await tx
          .update(campaignRuns)
          .set({
            stats: sql`jsonb_set(${campaignRuns.stats}, ${`{${outcome}}`}::text[],
              to_jsonb(coalesce((${campaignRuns.stats} ->> ${outcome})::int, 0) + 1))`,
          })
          .where(eq(campaignRuns.id, runId));
      });
    }
    await database.withWorkspace(ctx, (tx) =>
      tx
        .update(searchTasks)
        .set({
          status: errorCode ? "failed" : "done",
          errorCode,
          resultCount: items.length,
        })
        .where(and(eq(searchTasks.id, task.id), eq(searchTasks.status, "running"))),
    );
  }

  await database.withWorkspace(ctx, async (tx) => {
    const counts = await tx
      .select({ status: searchTasks.status, n: sql<number>`count(*)`.mapWith(Number) })
      .from(searchTasks)
      .where(eq(searchTasks.runId, runId))
      .groupBy(searchTasks.status);
    const of = (status: string) => counts.find((c) => c.status === status)?.n ?? 0;
    const [run] = await tx
      .select()
      .from(campaignRuns)
      .where(eq(campaignRuns.id, runId))
      .for("update");
    if (run?.status !== "running") return;
    await tx
      .update(campaignRuns)
      .set({
        status: of("failed") ? (of("done") ? "partial" : "failed") : "completed",
        finishedAt: new Date(),
        stats: {
          ...run.stats,
          done: of("done"),
          failed: of("failed"),
          blocked: of("blocked"),
          skipped: of("skipped"),
        },
      })
      .where(eq(campaignRuns.id, runId));
  });
}
