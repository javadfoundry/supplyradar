// Wrapper around every job (JOB-QUEUE.md §2, §4).
import { eq } from "drizzle-orm";
import type { JobResult, JobWithMetadata, PgBoss } from "pg-boss";
import type { Logger } from "pino";
import { jobRuns } from "@/db/schema/jobs";
import type { Database } from "@/platform/db";
import { PermanentError } from "@/platform/errors";
import { type QueueDefinition, tenantEnvelope } from "./contract";

export interface JobContext {
  jobId: string;
  /** Present for tenant jobs. */
  workspaceId?: string;
  userId?: string;
  attempt: number;
  /** Aborts when the job exceeds the queue's time limit. */
  signal: AbortSignal;
  log: Logger;
}

export type Handler<T> = (data: T, job: JobContext) => Promise<void>;

export interface WorkerDeps {
  boss: PgBoss;
  database: Database;
  log: Logger;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 500);

async function runOne<T>(
  { database, log }: WorkerDeps,
  queue: QueueDefinition<T>,
  handler: Handler<T>,
  job: JobWithMetadata<unknown>,
): Promise<JobResult> {
  const attempt = job.retryCount + 1;
  const started = Date.now();
  const base = { jobId: job.id, queue: queue.name, attempt };

  let workspaceId: string | undefined;
  let userId: string | undefined;
  let data: unknown = job.data ?? {};
  if (queue.scope === "tenant") {
    const envelope = tenantEnvelope.safeParse(job.data);
    if (!envelope.success) {
      log.error(base, "job rejected: invalid envelope");
      return { id: job.id, status: "deadletter", output: { error: "invalid envelope" } };
    }
    ({ workspaceId, userId, data } = envelope.data);
  }

  const record = async (values: Partial<typeof jobRuns.$inferInsert>): Promise<boolean> => {
    if (!workspaceId) return true;
    const rows = await database.withWorkspace({ workspaceId }, (tx) =>
      tx
        .update(jobRuns)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(jobRuns.pgBossJobId, job.id))
        .returning({ id: jobRuns.id }),
    );
    return rows.length > 0;
  };

  const jobLog = log.child({ ...base, ...(workspaceId ? { workspaceId } : {}) });
  try {
    const payload = queue.data.safeParse(data);
    if (!payload.success) throw new PermanentError("invalid payload");
    // No row = the workspace (or the job's history) is gone: never run it.
    if (!(await record({ status: "running", attempt, startedAt: new Date(), error: null }))) {
      throw new PermanentError("job has no job_runs row");
    }
    await handler(payload.data, {
      jobId: job.id,
      attempt,
      signal: AbortSignal.timeout(queue.expireInSeconds * 1000),
      log: jobLog,
      ...(workspaceId ? { workspaceId } : {}),
      ...(userId ? { userId } : {}),
    });
    await record({ status: "succeeded", finishedAt: new Date() });
    jobLog.info({ durationMs: Date.now() - started, outcome: "succeeded" }, "job done");
    return { id: job.id, status: "completed" };
  } catch (e) {
    const permanent = e instanceof PermanentError;
    const final = permanent || job.retryCount >= job.retryLimit;
    await record({
      status: final ? "failed" : "retrying",
      error: message(e),
      ...(final ? { finishedAt: new Date() } : {}),
    });
    jobLog.error(
      { err: e, durationMs: Date.now() - started, outcome: final ? "failed" : "retrying" },
      "job failed",
    );
    return {
      id: job.id,
      status: permanent ? "deadletter" : "failed",
      output: { error: message(e) },
    };
  }
}

export async function registerHandler<T>(
  deps: WorkerDeps,
  queue: QueueDefinition<T>,
  handler: Handler<T>,
  options: { pollingIntervalSeconds?: number } = {},
): Promise<void> {
  await deps.boss.work(
    queue.name,
    { includeMetadata: true, perJobResults: true, localConcurrency: queue.concurrency, ...options },
    async (jobs: JobWithMetadata<unknown>[]) =>
      Promise.all(jobs.map((job) => runOne(deps, queue, handler, job))),
  );
}
