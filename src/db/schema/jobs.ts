import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";

const at = (name: string) => timestamp(name, { withTimezone: true });

/** Tenant-scoped, user-visible job history (ADR 011). RLS in the migration. */
export const jobRuns = pgTable(
  "job_runs",
  {
    id: uuid("id").primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    queue: text("queue").notNull(),
    pgBossJobId: uuid("pg_boss_job_id").notNull(),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    status: text("status")
      .$type<"queued" | "running" | "retrying" | "succeeded" | "failed" | "cancelled">()
      .notNull()
      .default("queued"),
    attempt: integer("attempt").notNull().default(0),
    queuedAt: at("queued_at").notNull().defaultNow(),
    startedAt: at("started_at"),
    finishedAt: at("finished_at"),
    updatedAt: at("updated_at").notNull().defaultNow(),
    error: text("error"),
    progress: jsonb("progress").$type<{ done: number; total: number; phase: string }>(),
  },
  (t) => [
    unique("job_runs_ws_boss_job_uq").on(t.workspaceId, t.pgBossJobId),
    index("job_runs_ws_queued_idx").on(t.workspaceId, t.queuedAt),
    check(
      "job_runs_status_ck",
      sql`${t.status} in ('queued','running','retrying','succeeded','failed','cancelled')`,
    ),
  ],
);

/** Global (no tenant data): one row per worker process. */
export const workerHeartbeats = pgTable("worker_heartbeats", {
  workerId: text("worker_id").primaryKey(),
  hostname: text("hostname").notNull(),
  startedAt: at("started_at").notNull().defaultNow(),
  lastSeenAt: at("last_seen_at").notNull().defaultNow(),
  /** Set by the `maintenance.heartbeat` job: proves the queue is actually being consumed. */
  lastJobAt: at("last_job_at"),
});
