// Tenant tables: RLS enabled + forced in the migration (src/db/rls.ts).
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};
const workspaceId = () =>
  uuid("workspace_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });

export const workspaceSettings = pgTable(
  "workspace_settings",
  {
    workspaceId: workspaceId().primaryKey(),
    currencyDisplay: text("currency_display").notNull().default("toman"),
    aiEnabled: boolean("ai_enabled").notNull().default(false),
    enabledConnectors: jsonb("enabled_connectors").$type<string[]>().notNull().default([]),
    retentionDays: integer("retention_days").notNull().default(365),
    ...timestamps,
  },
  (t) => [check("workspace_settings_currency_ck", sql`${t.currencyDisplay} in ('rial', 'toman')`)],
);

export const pipelineStages = pgTable(
  "pipeline_stages",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    kind: text("kind").$type<"open" | "won" | "lost">().notNull(),
    color: text("color").notNull(),
    ...timestamps,
  },
  (t) => [
    unique("pipeline_stages_ws_id_uq").on(t.workspaceId, t.id),
    unique("pipeline_stages_ws_position_uq").on(t.workspaceId, t.position),
    check("pipeline_stages_kind_ck", sql`${t.kind} in ('open', 'won', 'lost')`),
  ],
);
