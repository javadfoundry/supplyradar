// Tenant tables: RLS enabled + forced in the migration (src/db/rls.ts).
import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { cities, products } from "./catalog";

const workspaceId = () =>
  uuid("workspace_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export interface ProjectCriteria {
  notes?: string | undefined;
  supplierTypes: string[];
  shipsToOtherCities: boolean;
  maxMinimumOrder?: number | undefined;
}

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status")
      .$type<"draft" | "active" | "paused" | "done" | "archived">()
      .notNull()
      .default("draft"),
    targetSupplierCount: integer("target_supplier_count"),
    dueAt: date("due_at"),
    ownerId: uuid("owner_id").references(() => user.id, { onDelete: "set null" }),
    criteria: jsonb("criteria").$type<ProjectCriteria>().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("projects_ws_id_uq").on(t.workspaceId, t.id),
    index("projects_ws_status_idx").on(t.workspaceId, t.status, t.createdAt),
    check("projects_status_ck", sql`${t.status} in ('draft','active','paused','done','archived')`),
    check("projects_target_ck", sql`${t.targetSupplierCount} > 0`),
  ],
);

export const projectProducts = pgTable(
  "project_products",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    projectId: uuid("project_id").notNull(),
    productId: uuid("product_id"),
    name: text("name").notNull(),
    unit: text("unit"),
    estQuantity: numeric("est_quantity", { precision: 18, scale: 3, mode: "number" }),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [
    index("project_products_ws_project_idx").on(t.workspaceId, t.projectId),
    foreignKey({
      name: "project_products_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "project_products_product_fk",
      columns: [t.workspaceId, t.productId],
      foreignColumns: [products.workspaceId, products.id],
    }),
  ],
);

export const projectCities = pgTable(
  "project_cities",
  {
    workspaceId: workspaceId(),
    projectId: uuid("project_id").notNull(),
    cityCode: text("city_code")
      .notNull()
      .references(() => cities.code),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.projectId, t.cityCode] }),
    foreignKey({
      name: "project_cities_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }).onDelete("cascade"),
  ],
);
