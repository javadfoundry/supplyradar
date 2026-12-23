// Tenant tables: RLS enabled + forced in the migration (src/db/rls.ts).
import {
  bigint,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { projects } from "./projects";
import { suppliers } from "./suppliers";
import { pipelineStages } from "./workspace";

const workspaceId = () =>
  uuid("workspace_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const person = (name: string) => uuid(name).references(() => user.id, { onDelete: "set null" });

/** A supplier's place in one project's pipeline. */
export const projectSuppliers = pgTable(
  "project_suppliers",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    projectId: uuid("project_id").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    stageId: uuid("stage_id").notNull(),
    enteredStageAt: timestamp("entered_stage_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("project_suppliers_ws_id_uq").on(t.workspaceId, t.id),
    unique("project_suppliers_pair_uq").on(t.workspaceId, t.projectId, t.supplierId),
    index("project_suppliers_ws_supplier_idx").on(t.workspaceId, t.supplierId),
    foreignKey({
      name: "project_suppliers_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "project_suppliers_supplier_fk",
      columns: [t.workspaceId, t.supplierId],
      foreignColumns: [suppliers.workspaceId, suppliers.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "project_suppliers_stage_fk",
      columns: [t.workspaceId, t.stageId],
      foreignColumns: [pipelineStages.workspaceId, pipelineStages.id],
    }),
  ],
);

/** Append-only history of moves. */
export const stageTransitions = pgTable(
  "stage_transitions",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    projectSupplierId: uuid("project_supplier_id").notNull(),
    fromStageId: uuid("from_stage_id"),
    toStageId: uuid("to_stage_id").notNull(),
    movedBy: person("moved_by"),
    createdAt: createdAt(),
  },
  (t) => [
    index("stage_transitions_ws_ps_idx").on(t.workspaceId, t.projectSupplierId),
    foreignKey({
      name: "stage_transitions_ps_fk",
      columns: [t.workspaceId, t.projectSupplierId],
      foreignColumns: [projectSuppliers.workspaceId, projectSuppliers.id],
    }).onDelete("cascade"),
  ],
);

export const quotes = pgTable(
  "quotes",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    projectId: uuid("project_id").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    projectProductId: uuid("project_product_id"),
    productName: text("product_name").notNull(),
    unit: text("unit").notNull(),
    /** Integer Rial (ADR 010). */
    unitPriceRial: bigint("unit_price_rial", { mode: "number" }).notNull(),
    minOrderQty: numeric("min_order_qty", { precision: 18, scale: 3, mode: "number" }),
    leadTimeDays: integer("lead_time_days"),
    validUntil: date("valid_until"),
    receivedAt: date("received_at").notNull(),
    paymentTerms: text("payment_terms"),
    notes: text("notes"),
    enteredBy: person("entered_by"),
    createdAt: createdAt(),
  },
  (t) => [
    index("quotes_ws_project_idx").on(t.workspaceId, t.projectId, t.receivedAt),
    index("quotes_ws_supplier_idx").on(t.workspaceId, t.supplierId),
    foreignKey({
      name: "quotes_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "quotes_supplier_fk",
      columns: [t.workspaceId, t.supplierId],
      foreignColumns: [suppliers.workspaceId, suppliers.id],
    }).onDelete("cascade"),
  ],
);
