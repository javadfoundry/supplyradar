import { z } from "zod";

export const QUEUE_SCHEMA = "pgboss";

export interface QueueDefinition<T = unknown> {
  name: string;
  /** "tenant" jobs carry a workspace and are recorded in `job_runs`; "system" jobs do not. */
  scope: "tenant" | "system";
  data: z.ZodType<T>;
  retryLimit: number;
  /** Seconds; doubled on each retry when `retryBackoff`. */
  retryDelay: number;
  retryBackoff: boolean;
  /** A job active longer than this is considered lost and retried. */
  expireInSeconds: number;
  concurrency: number;
}

export function defineQueue<T>(definition: QueueDefinition<T>): QueueDefinition<T> {
  return definition;
}

export const deadLetterName = (queue: string) => `${queue}.dlq`;

/** What is stored in pg-boss for a tenant job. */
export const tenantEnvelope = z.object({
  workspaceId: z.uuid(),
  userId: z.uuid(),
  requestId: z.string().min(1),
  data: z.unknown(),
});
