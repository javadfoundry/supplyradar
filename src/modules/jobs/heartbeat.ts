import { desc, sql } from "drizzle-orm";
import { workerHeartbeats } from "@/db/schema/jobs";
import type { Db } from "@/platform/db";

export const HEARTBEAT_MS = 15_000;
/** JOB-QUEUE.md §8: older than 2 minutes means the worker is considered down. */
export const STALE_AFTER_MS = 120_000;

export async function beat(db: Db, workerId: string, hostname: string): Promise<void> {
  await db
    .insert(workerHeartbeats)
    .values({ workerId, hostname })
    .onConflictDoUpdate({ target: workerHeartbeats.workerId, set: { lastSeenAt: sql`now()` } });
}

export async function recordHeartbeatJob(db: Db, workerId: string): Promise<void> {
  await db
    .update(workerHeartbeats)
    .set({ lastJobAt: sql`now()` })
    .where(sql`${workerHeartbeats.workerId} = ${workerId}`);
}

/** Keeps the table small across restarts. */
export async function pruneHeartbeats(db: Db): Promise<void> {
  await db
    .delete(workerHeartbeats)
    .where(sql`${workerHeartbeats.lastSeenAt} < now() - interval '7 days'`);
}

export interface WorkerStatus {
  alive: boolean;
  lastSeenAt: Date | null;
  lastJobAt: Date | null;
}

export async function getWorkerStatus(db: Db, now = new Date()): Promise<WorkerStatus> {
  const [latest] = await db
    .select()
    .from(workerHeartbeats)
    .orderBy(desc(workerHeartbeats.lastSeenAt))
    .limit(1);
  const [job] = await db
    .select({ at: sql<string | null>`max(${workerHeartbeats.lastJobAt})` })
    .from(workerHeartbeats);
  const lastSeenAt = latest?.lastSeenAt ?? null;
  return {
    alive: lastSeenAt !== null && now.getTime() - lastSeenAt.getTime() < STALE_AFTER_MS,
    lastSeenAt,
    lastJobAt: job?.at ? new Date(job.at) : null,
  };
}
