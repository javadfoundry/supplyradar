// Worker process entrypoint.
// STATUS: PLACEHOLDER (E0-S5). It does NOT process jobs: the pg-boss runtime arrives in Phase 1b.
// It exists so the `worker` service, its health check and graceful shutdown are in place.
import { utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getEnv } from "@/platform/env";
import { getLogger } from "@/platform/logger";

const HEARTBEAT_MS = 15_000;
const heartbeatFile = process.env.WORKER_HEARTBEAT_FILE ?? path.join(tmpdir(), "worker-heartbeat");

getEnv(); // fail fast on invalid env
const log = getLogger().child({ process: "worker" });

function beat() {
  const now = new Date();
  try {
    utimesSync(heartbeatFile, now, now);
  } catch {
    writeFileSync(heartbeatFile, String(now.getTime()));
  }
}

beat();
const timer = setInterval(beat, HEARTBEAT_MS);
log.warn("worker started in PLACEHOLDER mode: no queues are consumed yet (Phase 1b)");

let stopping = false;
function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info({ signal }, "worker shutting down");
  clearInterval(timer);
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
