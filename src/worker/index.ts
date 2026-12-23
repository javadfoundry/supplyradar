// Worker process entrypoint: consumes pg-boss queues, records a heartbeat, stops gracefully.
import { utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { registerDiscoveryHandler, registerSiteHandler } from "@/modules/discovery/handler";
import { operatorPolicy, userAgent } from "@/modules/discovery/site";
import { registerImportHandler } from "@/modules/io/handler";
import {
  beat,
  createBoss,
  HEARTBEAT_MS,
  heartbeatQueue,
  pruneHeartbeats,
  recordHeartbeatJob,
  registerHandler,
} from "@/modules/jobs";
import { createDatabase } from "@/platform/db";
import { getEnv } from "@/platform/env";
import { createHttpClient } from "@/platform/http";
import { uuidv7 } from "@/platform/ids";
import { getLogger } from "@/platform/logger";
import { getStorage } from "@/platform/storage";

const SHUTDOWN_TIMEOUT_MS = 30_000;
const heartbeatFile = process.env.WORKER_HEARTBEAT_FILE ?? path.join(tmpdir(), "worker-heartbeat");

const env = getEnv(); // fail fast on invalid env
const log = getLogger().child({ process: "worker" });
const workerId = uuidv7();
const database = createDatabase(env.DATABASE_URL);
const boss = createBoss(env.DATABASE_URL, { worker: true });
boss.on("error", (err) => log.error({ err }, "queue error"));
boss.on("warning", (warning) => log.warn({ warning }, "queue warning"));

/** The file (compose health check) is touched only when the database write succeeds. */
async function heartbeat() {
  try {
    await beat(database.db, workerId, hostname());
    const now = new Date();
    try {
      utimesSync(heartbeatFile, now, now);
    } catch {
      writeFileSync(heartbeatFile, String(now.getTime()));
    }
  } catch (err) {
    log.error({ err }, "heartbeat failed");
  }
}

await boss.start();
await heartbeat();
const timer = setInterval(heartbeat, HEARTBEAT_MS);

await registerHandler({ boss, database, log }, heartbeatQueue, async () => {
  await recordHeartbeatJob(database.db, workerId);
  await pruneHeartbeats(database.db);
});
const operator = operatorPolicy(env);
await registerDiscoveryHandler({ boss, database, log }, { disabled: operator.disabled });
await registerSiteHandler(
  { boss, database, log },
  { operator, http: createHttpClient({ userAgent: userAgent(env.APP_URL) }) },
);
await registerImportHandler({ boss, database, log, storage: getStorage() });
await boss.schedule(heartbeatQueue.name, "* * * * *", {}, { tz: "Asia/Tehran" });
await boss.send(heartbeatQueue.name, {}, { singletonKey: "startup" });
log.info({ workerId }, "worker started");

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info({ signal }, "worker shutting down");
  clearInterval(timer);
  // Stop fetching, let active jobs finish; unfinished ones expire back into the queue.
  await boss.stop({ graceful: true, timeout: SHUTDOWN_TIMEOUT_MS });
  await database.close();
  log.info("worker stopped");
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
