import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import type { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  beat,
  createBoss,
  deadLetterName,
  enqueue,
  getWorkerStatus,
  heartbeatQueue,
  recordHeartbeatJob,
  registerHandler,
  STALE_AFTER_MS,
} from "@/modules/jobs";
import { createQueues } from "@/modules/jobs/setup";
import { createWorkspace } from "@/modules/workspace";
import type { Database } from "@/platform/db";
import { PermanentError, RetryableError } from "@/platform/errors";
import { uuidv7 } from "@/platform/ids";
import { createLogger } from "@/platform/logger";
import { APP_URL, appDatabase, migrateTestDb, ownerPool } from "../helpers/db";
import { insertEffect, newMarker, type ProbeData, probeQueue } from "../helpers/test-queue";

let owner: Pool;
let database: Database;
let boss: PgBoss;
let ctx: { workspaceId: string; userId: string; requestId: string };
const log = createLogger({ level: "silent" });
const attempts = new Map<string, number>();

const send = (data: ProbeData, dedupeKey = data.marker) =>
  database.withWorkspace(ctx, (tx) => enqueue(boss, tx, ctx, probeQueue, data, { dedupeKey }));

async function runs(workspaceId = ctx.workspaceId) {
  const res = await database.withWorkspace({ workspaceId }, (tx) =>
    tx.execute<{ id: string; status: string; attempt: number; error: string | null }>(
      sql`SELECT id, status, attempt, error FROM job_runs`,
    ),
  );
  return res.rows;
}

async function waitFor<T>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (ok(value)) return value;
    if (Date.now() > end) throw new Error(`timed out; last value: ${JSON.stringify(value)}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}
const runById = (id: string) => async () => (await runs()).find((r) => r.id === id);
const effects = async (marker: string) =>
  (await owner.query("SELECT 1 FROM job_probe WHERE marker = $1", [marker])).rowCount;

async function startWorker() {
  await registerHandler(
    { boss, database, log },
    probeQueue,
    async (data, job) => {
      const n = (attempts.get(data.marker) ?? 0) + 1;
      attempts.set(data.marker, n);
      if (data.mode === "permanent") throw new PermanentError("bad input");
      if (data.mode === "always-fail") throw new RetryableError("still down");
      if (data.mode === "flaky" && n === 1) throw new RetryableError("try again");
      await insertEffect(database, job.workspaceId ?? "", data.marker);
    },
    { pollingIntervalSeconds: 0.5 },
  );
}
const stopWorker = () => boss.offWork(probeQueue.name, { wait: true });

beforeAll(async () => {
  await migrateTestDb();
  owner = ownerPool();
  await owner.query("DROP TABLE IF EXISTS public.job_probe");
  await owner.query(
    "CREATE TABLE public.job_probe (marker uuid PRIMARY KEY, workspace_id uuid NOT NULL)",
  );
  await owner.query("GRANT SELECT, INSERT ON public.job_probe TO wf_app");
  // Start from an empty queue so earlier runs cannot interfere.
  await owner.query("DELETE FROM pgboss.job WHERE name LIKE 'test.%'");
  database = appDatabase();
  boss = createBoss(APP_URL, {
    worker: true,
    superviseIntervalSeconds: 1,
    monitorIntervalSeconds: 1,
  });
  boss.on("error", () => {});
  await boss.start();
  await createQueues(boss, [probeQueue as never]);

  const userId = uuidv7();
  await owner.query('INSERT INTO "user" (id, name, email) VALUES ($1, $2, $3)', [
    userId,
    "queue",
    `q-${userId}@example.com`,
  ]);
  const { workspaceId } = await createWorkspace(database, userId, { name: "صف آزمایشی" });
  ctx = { workspaceId, userId, requestId: randomUUID() };
});

afterAll(async () => {
  await boss.stop({ graceful: false });
  await owner.query("DROP TABLE IF EXISTS public.job_probe");
  await owner.end();
  await database.close();
});

describe("enqueue", () => {
  it("writes job and job_runs in the caller's transaction, and rolls both back together", async () => {
    const marker = newMarker();
    await expect(
      database.withWorkspace(ctx, async (tx) => {
        await enqueue(boss, tx, ctx, probeQueue, { marker, mode: "ok" }, { dedupeKey: marker });
        throw new Error("business write failed");
      }),
    ).rejects.toThrow("business write failed");
    const queued = await owner.query(
      "SELECT 1 FROM pgboss.job WHERE data->'data'->>'marker' = $1",
      [marker],
    );
    expect(queued.rowCount).toBe(0);
    expect(await runs()).toEqual([]);
  });

  it("validates the payload", async () => {
    await expect(send({ marker: "nope", mode: "ok" })).rejects.toThrow();
  });

  it("deduplicates an identical queued job, but not across workspaces", async () => {
    const marker = newMarker();
    const first = await send({ marker, mode: "ok" });
    expect(first).not.toBeNull();
    expect(await send({ marker, mode: "ok" })).toBeNull();
    const other = {
      ...ctx,
      workspaceId: (await createWorkspace(database, ctx.userId, { name: "دیگر" })).workspaceId,
    };
    const theirs = await database.withWorkspace(other, (tx) =>
      enqueue(boss, tx, other, probeQueue, { marker, mode: "ok" }, { dedupeKey: marker }),
    );
    expect(theirs).not.toBeNull();
    expect(await runs()).toHaveLength(1);
    expect(await runs(other.workspaceId)).toHaveLength(1);
  });
});

describe("handling (real worker on real pg-boss)", () => {
  beforeAll(startWorker);
  afterAll(stopWorker);

  it("handles a job and records it in job_runs", async () => {
    const marker = newMarker();
    const job = await send({ marker, mode: "ok" });
    const run = await waitFor(runById(job?.jobRunId ?? ""), (r) => r?.status === "succeeded");
    expect(run?.attempt).toBe(1);
    expect(await effects(marker)).toBe(1);
  });

  it("retries a retryable failure", async () => {
    const marker = newMarker();
    const job = await send({ marker, mode: "flaky" });
    const run = await waitFor(runById(job?.jobRunId ?? ""), (r) => r?.status === "succeeded");
    expect(run?.attempt).toBe(2);
  });

  it("marks exhausted retries failed and dead-letters the job", async () => {
    const marker = newMarker();
    const job = await send({ marker, mode: "always-fail" });
    const run = await waitFor(runById(job?.jobRunId ?? ""), (r) => r?.status === "failed");
    expect(run).toMatchObject({ attempt: 3, error: "still down" });
    await waitFor(
      () => dead(marker),
      (n) => n === 1,
    );
  });

  it("does not retry a permanent failure", async () => {
    const marker = newMarker();
    const job = await send({ marker, mode: "permanent" });
    await waitFor(runById(job?.jobRunId ?? ""), (r) => r?.status === "failed");
    await waitFor(
      () => dead(marker),
      (n) => n === 1,
    );
    expect(attempts.get(marker)).toBe(1);
  });
});

async function dead(marker: string) {
  const res = await owner.query(
    "SELECT 1 FROM pgboss.job WHERE name = $1 AND data->'data'->>'marker' = $2",
    [deadLetterName(probeQueue.name), marker],
  );
  return res.rowCount;
}

describe("kill and resume", () => {
  let child: ChildProcess | undefined;
  afterAll(async () => {
    child?.kill("SIGKILL");
    await stopWorker();
  });

  it("re-runs a job whose worker process was killed, without duplicating the effect", async () => {
    const marker = newMarker();
    const job = await send({ marker, mode: "hang-once" });
    child = spawn(process.execPath, ["--import", "tsx", "tests/helpers/crash-worker.ts"], {
      stdio: ["ignore", "pipe", "inherit"],
      env: process.env,
    });
    await new Promise<void>((resolve, reject) => {
      child?.stdout?.on("data", (d) => String(d).includes("EFFECT_DONE") && resolve());
      child?.on("exit", (code) => reject(new Error(`crash worker exited early (${code})`)));
    });
    const exited = new Promise((r) => child?.on("exit", r));
    child.kill("SIGKILL");
    await exited;
    expect((await runById(job?.jobRunId ?? "")())?.status).toBe("running");

    await startWorker();
    const run = await waitFor(runById(job?.jobRunId ?? ""), (r) => r?.status === "succeeded");
    expect(run?.attempt).toBe(2);
    expect(await effects(marker)).toBe(1);
  }, 60_000);
});

describe("heartbeat", () => {
  it("reports alive, then stale after two minutes, and records the heartbeat job", async () => {
    const workerId = uuidv7();
    await beat(database.db, workerId, "test-host");
    await recordHeartbeatJob(database.db, workerId);
    const status = await getWorkerStatus(database.db);
    expect(status.alive).toBe(true);
    expect(status.lastJobAt).toBeInstanceOf(Date);
    const later = new Date(Date.now() + STALE_AFTER_MS + 1000);
    expect((await getWorkerStatus(database.db, later)).alive).toBe(false);
    expect(heartbeatQueue.scope).toBe("system");
  });
});
