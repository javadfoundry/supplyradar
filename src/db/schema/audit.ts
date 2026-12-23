import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { organization } from "./auth";

/** Append-only for wf_app (SELECT + INSERT only). RLS in the migration. */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id"),
    actorKind: text("actor_kind").$type<"user" | "system" | "worker">().notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    diff: jsonb("diff").$type<Record<string, unknown>>(),
    requestId: text("request_id"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("audit_events_ws_at_idx").on(t.workspaceId, t.at),
    index("audit_events_ws_action_idx").on(t.workspaceId, t.action, t.at),
  ],
);

/** Sign-up/in/out. Global: a sign-in belongs to a person, not to one workspace. Append-only. */
export const authEvents = pgTable("auth_events", {
  id: uuid("id").primaryKey(),
  kind: text("kind").$type<"sign_up" | "sign_in" | "sign_in_failed" | "sign_out">().notNull(),
  userId: uuid("user_id"),
  /** SHA-256 of the email, only for failures (no account is known). */
  emailHash: text("email_hash"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});
