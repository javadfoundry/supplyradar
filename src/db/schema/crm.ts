// Tenant tables: RLS enabled + forced in the migration (src/db/rls.ts).
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { projects } from "./projects";
import { suppliers } from "./suppliers";

const base = () => ({
  id: uuid("id").primaryKey(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  supplierId: uuid("supplier_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
const person = (name: string) => uuid(name).references(() => user.id, { onDelete: "set null" });

export const notes = pgTable(
  "notes",
  { ...base(), body: text("body").notNull(), createdBy: person("created_by") },
  (t) => [
    index("notes_ws_supplier_idx").on(t.workspaceId, t.supplierId),
    foreignKey({
      name: "notes_supplier_fk",
      columns: [t.workspaceId, t.supplierId],
      foreignColumns: [suppliers.workspaceId, suppliers.id],
    }).onDelete("cascade"),
  ],
);

export const interactions = pgTable(
  "interactions",
  {
    ...base(),
    projectId: uuid("project_id"),
    kind: text("kind").notNull(),
    direction: text("direction").$type<"inbound" | "outbound">().notNull(),
    outcome: text("outcome"),
    summary: text("summary").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdBy: person("created_by"),
  },
  (t) => [
    index("interactions_ws_supplier_idx").on(t.workspaceId, t.supplierId, t.occurredAt),
    foreignKey({
      name: "interactions_supplier_fk",
      columns: [t.workspaceId, t.supplierId],
      foreignColumns: [suppliers.workspaceId, suppliers.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "interactions_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }),
  ],
);

export const followUps = pgTable(
  "follow_ups",
  {
    ...base(),
    title: text("title").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    assigneeId: person("assignee_id"),
    status: text("status").$type<"open" | "done" | "cancelled">().notNull().default("open"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdBy: person("created_by"),
  },
  (t) => [
    index("follow_ups_ws_supplier_idx").on(t.workspaceId, t.supplierId),
    index("follow_ups_open_idx")
      .on(t.workspaceId, t.assigneeId, t.dueAt)
      .where(sql`status = 'open'`),
    check("follow_ups_status_ck", sql`${t.status} in ('open','done','cancelled')`),
    foreignKey({
      name: "follow_ups_supplier_fk",
      columns: [t.workspaceId, t.supplierId],
      foreignColumns: [suppliers.workspaceId, suppliers.id],
    }).onDelete("cascade"),
  ],
);

export interface RatingCriteria {
  price: number;
  reliability: number;
  speed: number;
  quality: number;
  shipping: number;
}

export const supplierRatings = pgTable(
  "supplier_ratings",
  {
    ...base(),
    raterId: uuid("rater_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    criteria: jsonb("criteria").$type<RatingCriteria>().notNull(),
    comment: text("comment"),
  },
  (t) => [
    unique("supplier_ratings_rater_uq").on(t.workspaceId, t.supplierId, t.raterId),
    foreignKey({
      name: "supplier_ratings_supplier_fk",
      columns: [t.workspaceId, t.supplierId],
      foreignColumns: [suppliers.workspaceId, suppliers.id],
    }).onDelete("cascade"),
  ],
);
