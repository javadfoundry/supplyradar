// `cities` is global read-only reference data. The other tables are tenant tables (forced RLS).
import {
  doublePrecision,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { organization } from "./auth";

export const cities = pgTable(
  "cities",
  {
    /** National statistics code. */
    code: text("code").primaryKey(),
    province: text("province").notNull(),
    nameFa: text("name_fa").notNull(),
    nameNorm: text("name_norm").notNull(),
    lat: doublePrecision("lat"),
    lon: doublePrecision("lon"),
  },
  (t) => [index("cities_province_idx").on(t.province, t.nameNorm)],
);

const tenantColumns = () => ({
  id: uuid("id").primaryKey(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const categories = pgTable(
  "categories",
  {
    ...tenantColumns(),
    parentId: uuid("parent_id"),
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    /** Materialized path of ids, "/root/child/", for subtree queries. */
    path: text("path").notNull(),
  },
  (t) => [
    unique("categories_ws_id_uq").on(t.workspaceId, t.id),
    unique("categories_sibling_name_uq")
      .on(t.workspaceId, t.parentId, t.nameNorm)
      .nullsNotDistinct(),
    index("categories_ws_path_idx").on(t.workspaceId, t.path.op("text_pattern_ops")),
    foreignKey({
      name: "categories_parent_fk",
      columns: [t.workspaceId, t.parentId],
      foreignColumns: [t.workspaceId, t.id],
    }),
  ],
);

export const products = pgTable(
  "products",
  {
    ...tenantColumns(),
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    categoryId: uuid("category_id"),
    defaultUnit: text("default_unit"),
    description: text("description"),
  },
  (t) => [
    unique("products_ws_id_uq").on(t.workspaceId, t.id),
    unique("products_ws_name_uq").on(t.workspaceId, t.nameNorm),
    index("products_ws_category_idx").on(t.workspaceId, t.categoryId),
    foreignKey({
      name: "products_category_fk",
      columns: [t.workspaceId, t.categoryId],
      foreignColumns: [categories.workspaceId, categories.id],
    }),
  ],
);
