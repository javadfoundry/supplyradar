import { sql } from "drizzle-orm";
import { fromDrizzle, type PgBoss } from "pg-boss";
import { jobRuns } from "@/db/schema/jobs";
import type { Ctx } from "@/platform/context";
import type { Tx } from "@/platform/db";
import { uuidv7 } from "@/platform/ids";
import type { QueueDefinition } from "./contract";

export interface EnqueueOptions {
  /** Same key (per workspace) while queued or active = one job. */
  dedupeKey: string;
  entity?: { type: string; id: string };
  startAfterSeconds?: number;
}

/**
 * Enqueues inside the caller's `withWorkspace` transaction, so the job, its `job_runs` row and the
 * business change commit or roll back together. Returns null when an identical job already exists.
 */
export async function enqueue<T>(
  boss: PgBoss,
  tx: Tx,
  ctx: Pick<Ctx, "workspaceId" | "userId" | "requestId">,
  queue: QueueDefinition<T>,
  data: T,
  options: EnqueueOptions,
): Promise<{ jobRunId: string } | null> {
  if (queue.scope !== "tenant") throw new Error(`${queue.name} is not a tenant queue`);
  const payload = queue.data.parse(data) as object;
  const jobId = await boss.send(
    queue.name,
    {
      workspaceId: ctx.workspaceId,
      userId: ctx.userId,
      requestId: ctx.requestId,
      data: payload,
    },
    {
      db: fromDrizzle(tx, sql),
      // Workspace prefix: one tenant's key can never suppress another's job.
      singletonKey: `${ctx.workspaceId}:${options.dedupeKey}`,
      ...(options.startAfterSeconds ? { startAfter: options.startAfterSeconds } : {}),
    },
  );
  if (!jobId) return null;
  const jobRunId = uuidv7();
  await tx.insert(jobRuns).values({
    id: jobRunId,
    workspaceId: ctx.workspaceId,
    queue: queue.name,
    pgBossJobId: jobId,
    entityType: options.entity?.type ?? null,
    entityId: options.entity?.id ?? null,
  });
  return { jobRunId };
}
