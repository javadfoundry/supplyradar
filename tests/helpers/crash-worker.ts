// A real worker process that takes a job, performs the effect, then hangs until it is killed.

import { createBoss } from "@/modules/jobs/boss";
import { registerHandler } from "@/modules/jobs/handler";
import { createDatabase } from "@/platform/db";
import { createLogger } from "@/platform/logger";
import { APP_URL } from "./db";
import { insertEffect, probeQueue } from "./test-queue";

const database = createDatabase(APP_URL, { max: 2 });
const boss = createBoss(APP_URL);
boss.on("error", () => {});
await boss.start();
await registerHandler(
  { boss, database, log: createLogger({ level: "silent" }) },
  probeQueue,
  async (data, job) => {
    await insertEffect(database, job.workspaceId ?? "", data.marker);
    process.stdout.write("EFFECT_DONE\n");
    await new Promise(() => {});
  },
  { pollingIntervalSeconds: 0.5 },
);
