// All queues and their limits (JOB-QUEUE.md §3). `migrate` creates them.
import { z } from "zod";
import { defineQueue, type QueueDefinition } from "./contract";

export const heartbeatQueue = defineQueue({
  name: "maintenance.heartbeat",
  scope: "system",
  data: z.object({}),
  retryLimit: 1,
  retryDelay: 5,
  retryBackoff: false,
  expireInSeconds: 60,
  concurrency: 1,
});

export const discoveryQueue = defineQueue({
  name: "discovery.run",
  scope: "tenant",
  data: z.object({ runId: z.uuid() }),
  retryLimit: 3,
  retryDelay: 30,
  retryBackoff: true,
  expireInSeconds: 30 * 60,
  concurrency: 1,
});

export const siteQueue = defineQueue({
  name: "discovery.site",
  scope: "tenant",
  data: z.object({ fetchId: z.uuid() }),
  retryLimit: 2,
  retryDelay: 30,
  retryBackoff: true,
  expireInSeconds: 5 * 60,
  concurrency: 1,
});

export const importQueue = defineQueue({
  name: "import.process",
  scope: "tenant",
  data: z.object({ batchId: z.uuid(), phase: z.enum(["parse", "validate", "commit"]) }),
  retryLimit: 2,
  retryDelay: 10,
  retryBackoff: true,
  expireInSeconds: 30 * 60,
  concurrency: 1,
});

export const QUEUES: readonly QueueDefinition<never>[] = [
  importQueue as unknown as QueueDefinition<never>,
  discoveryQueue as unknown as QueueDefinition<never>,
  siteQueue as unknown as QueueDefinition<never>,
  heartbeatQueue as unknown as QueueDefinition<never>,
];
