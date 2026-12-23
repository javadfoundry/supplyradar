// Tenant tables: RLS enabled + forced in the migration (src/db/rls.ts).
import {
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { suppliers } from "./suppliers";

const workspaceId = () =>
  uuid("workspace_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });
const at = (name: string) => timestamp(name, { withTimezone: true });

export const files = pgTable(
  "files",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    storageKey: text("storage_key").notNull(),
    originalName: text("original_name").notNull(),
    format: text("format").$type<"csv" | "xlsx">().notNull(),
    size: integer("size").notNull(),
    sha256: text("sha256").notNull(),
    expiresAt: at("expires_at").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [unique("files_ws_id_uq").on(t.workspaceId, t.id)],
);

export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    kind: text("kind").$type<"suppliers" | "leads" | "products">().notNull(),
    fileId: uuid("file_id").notNull(),
    status: text("status")
      .$type<
        | "parsing"
        | "awaiting_mapping"
        | "validating"
        | "awaiting_confirmation"
        | "importing"
        | "completed"
        | "failed"
        | "cancelled"
      >()
      .notNull(),
    headers: jsonb("headers").$type<string[]>(),
    /** Field name -> column index. */
    mapping: jsonb("mapping").$type<Record<string, number>>(),
    stats: jsonb("stats").$type<Record<string, number>>().notNull().default({}),
    error: text("error"),
    createdBy: uuid("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("import_batches_ws_id_uq").on(t.workspaceId, t.id),
    index("import_batches_ws_created_idx").on(t.workspaceId, t.createdAt),
    foreignKey({
      name: "import_batches_file_fk",
      columns: [t.workspaceId, t.fileId],
      foreignColumns: [files.workspaceId, files.id],
    }).onDelete("cascade"),
  ],
);

/** Staging: nothing here is part of the CRM until the batch is committed. */
export const importRows = pgTable(
  "import_rows",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    batchId: uuid("batch_id").notNull(),
    rowNo: integer("row_no").notNull(),
    raw: jsonb("raw").$type<string[]>().notNull(),
    normalized: jsonb("normalized").$type<Record<string, unknown>>(),
    status: text("status")
      .$type<"pending" | "ok" | "error" | "duplicate" | "imported" | "skipped">()
      .notNull()
      .default("pending"),
    action: text("action").$type<"create" | "merge" | "skip">(),
    errors: jsonb("errors").$type<{ field: string; code: string }[]>(),
    matchReason: text("match_reason").$type<"contact" | "name" | "file">(),
    matchedSupplierId: uuid("matched_supplier_id"),
  },
  (t) => [
    unique("import_rows_no_uq").on(t.workspaceId, t.batchId, t.rowNo),
    index("import_rows_status_idx").on(t.workspaceId, t.batchId, t.status, t.rowNo),
    foreignKey({
      name: "import_rows_batch_fk",
      columns: [t.workspaceId, t.batchId],
      foreignColumns: [importBatches.workspaceId, importBatches.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "import_rows_supplier_fk",
      columns: [t.workspaceId, t.matchedSupplierId],
      foreignColumns: [suppliers.workspaceId, suppliers.id],
    }).onDelete("cascade"),
  ],
);
