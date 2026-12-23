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

export const QUEUES: readonly QueueDefinition<never>[] = [
  heartbeatQueue as unknown as QueueDefinition<never>,
];
