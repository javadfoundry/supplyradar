// Tenant tables: RLS enabled + forced in the migration (src/db/rls.ts).
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { categories, cities, products } from "./catalog";

const workspaceId = () =>
  uuid("workspace_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const suppliers = pgTable(
  "suppliers",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    /** `name_norm` without legal-form words, for duplicate detection. */
    nameMatch: text("name_match").notNull(),
    legalName: text("legal_name"),
    type: text("type").notNull(),
    description: text("description"),
    status: text("status")
      .$type<"active" | "inactive" | "blacklisted">()
      .notNull()
      .default("active"),
    doNotContact: boolean("do_not_contact").notNull().default(false),
    doNotContactReason: text("do_not_contact_reason"),
    assigneeId: uuid("assignee_id").references(() => user.id, { onDelete: "set null" }),
    /** Normalized text of the record and its offerings and tags. Never holds contact values. */
    searchText: text("search_text").notNull().default(""),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("suppliers_ws_id_uq").on(t.workspaceId, t.id),
    index("suppliers_ws_status_idx").on(t.workspaceId, t.status),
    index("suppliers_ws_assignee_idx").on(t.workspaceId, t.assigneeId),
    index("suppliers_ws_name_idx").on(t.workspaceId, t.nameNorm),
    index("suppliers_ws_match_idx").on(t.workspaceId, t.nameMatch),
    index("suppliers_ws_created_idx").on(t.workspaceId, t.createdAt),
    index("suppliers_search_trgm_idx").using("gin", t.searchText.op("gin_trgm_ops")),
    index("suppliers_name_match_trgm_idx").using("gin", t.nameMatch.op("gin_trgm_ops")),
    check("suppliers_status_ck", sql`${t.status} in ('active','inactive','blacklisted')`),
  ],
);

/** Composite key to the owning supplier: a child can never point into another workspace. */
const ofSupplier = (name: string, ws: never, id: never) =>
  foreignKey({
    name,
    columns: [ws, id],
    foreignColumns: [suppliers.workspaceId, suppliers.id],
  }).onDelete("cascade");

export const contactPoints = pgTable(
  "contact_points",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    supplierId: uuid("supplier_id").notNull(),
    kind: text("kind").notNull(),
    valueRaw: text("value_raw").notNull(),
    valueNorm: text("value_norm"),
    label: text("label"),
    isPrimary: boolean("is_primary").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index("contact_points_ws_supplier_idx").on(t.workspaceId, t.supplierId),
    index("contact_points_ws_value_idx").on(t.workspaceId, t.valueNorm),
    uniqueIndex("contact_points_ws_value_uq")
      .on(t.workspaceId, t.kind, t.valueNorm)
      .where(sql`kind in ('phone','mobile','email','website') and value_norm is not null`),
    uniqueIndex("contact_points_primary_uq").on(t.workspaceId, t.supplierId).where(sql`is_primary`),
    ofSupplier("contact_points_supplier_fk", t.workspaceId as never, t.supplierId as never),
  ],
);

export const addresses = pgTable(
  "addresses",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    supplierId: uuid("supplier_id").notNull(),
    cityCode: text("city_code").references(() => cities.code),
    addressText: text("address_text"),
    postalCode: text("postal_code"),
    lat: doublePrecision("lat"),
    lon: doublePrecision("lon"),
    createdAt: createdAt(),
  },
  (t) => [
    index("addresses_ws_supplier_idx").on(t.workspaceId, t.supplierId),
    index("addresses_ws_city_idx").on(t.workspaceId, t.cityCode),
    ofSupplier("addresses_supplier_fk", t.workspaceId as never, t.supplierId as never),
  ],
);

export const supplierOfferings = pgTable(
  "supplier_offerings",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    supplierId: uuid("supplier_id").notNull(),
    productId: uuid("product_id"),
    text: text("text").notNull(),
    textNorm: text("text_norm").notNull(),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [
    index("supplier_offerings_ws_supplier_idx").on(t.workspaceId, t.supplierId),
    index("supplier_offerings_trgm_idx").using("gin", t.textNorm.op("gin_trgm_ops")),
    ofSupplier("supplier_offerings_supplier_fk", t.workspaceId as never, t.supplierId as never),
    foreignKey({
      name: "supplier_offerings_product_fk",
      columns: [t.workspaceId, t.productId],
      foreignColumns: [products.workspaceId, products.id],
    }),
  ],
);

export const tags = pgTable(
  "tags",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("tags_ws_id_uq").on(t.workspaceId, t.id),
    unique("tags_ws_name_uq").on(t.workspaceId, t.nameNorm),
  ],
);

export const supplierTags = pgTable(
  "supplier_tags",
  {
    workspaceId: workspaceId(),
    supplierId: uuid("supplier_id").notNull(),
    tagId: uuid("tag_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.supplierId, t.tagId] }),
    ofSupplier("supplier_tags_supplier_fk", t.workspaceId as never, t.supplierId as never),
    foreignKey({
      name: "supplier_tags_tag_fk",
      columns: [t.workspaceId, t.tagId],
      foreignColumns: [tags.workspaceId, tags.id],
    }).onDelete("cascade"),
  ],
);

export const supplierCategories = pgTable(
  "supplier_categories",
  {
    workspaceId: workspaceId(),
    supplierId: uuid("supplier_id").notNull(),
    categoryId: uuid("category_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.supplierId, t.categoryId] }),
    ofSupplier("supplier_categories_supplier_fk", t.workspaceId as never, t.supplierId as never),
    foreignKey({
      name: "supplier_categories_category_fk",
      columns: [t.workspaceId, t.categoryId],
      foreignColumns: [categories.workspaceId, categories.id],
    }),
  ],
);

/** Append-only record of a merge: the loser is archived, its rows move to the winner. */
export const supplierMerges = pgTable(
  "supplier_merges",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    winnerId: uuid("winner_id").notNull(),
    loserId: uuid("loser_id").notNull(),
    /** The loser as it was, including what could not be moved. */
    snapshot: jsonb("snapshot").notNull(),
    mergedBy: uuid("merged_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [unique("supplier_merges_loser_uq").on(t.workspaceId, t.loserId)],
);

/** A user's named filter of the supplier list. */
export const savedViews = pgTable(
  "saved_views",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    query: text("query").notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique("saved_views_name_uq").on(t.workspaceId, t.userId, t.name)],
);
