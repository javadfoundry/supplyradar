// Tenant tables: RLS enabled + forced in the migration (src/db/rls.ts). `raw_results` and
// `supplier_sources` are append-only for the runtime role.
import {
  boolean,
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
import { projects } from "./projects";
import { suppliers } from "./suppliers";

const workspaceId = () =>
  uuid("workspace_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });
const at = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => at("created_at").notNull().defaultNow();
const person = (name: string) => uuid(name).references(() => user.id, { onDelete: "set null" });

export interface CampaignConfig {
  configVersion: 1;
  products: { name: string; synonyms: string[] }[];
  supplierTypes: string[];
  cityCodes: string[];
  connectors: string[];
  limits: { maxTasks: number; maxLeads: number };
}

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    projectId: uuid("project_id").notNull(),
    name: text("name").notNull(),
    status: text("status").$type<"draft" | "ready" | "archived">().notNull().default("draft"),
    config: jsonb("config").$type<CampaignConfig>().notNull(),
    createdBy: person("created_by"),
    createdAt: createdAt(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("campaigns_ws_id_uq").on(t.workspaceId, t.id),
    index("campaigns_ws_project_idx").on(t.workspaceId, t.projectId),
    foreignKey({
      name: "campaigns_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }).onDelete("cascade"),
  ],
);

const ofCampaign = (name: string, ws: never, id: never) =>
  foreignKey({
    name,
    columns: [ws, id],
    foreignColumns: [campaigns.workspaceId, campaigns.id],
  }).onDelete("cascade");

export const keywords = pgTable(
  "keyword_sets",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    campaignId: uuid("campaign_id").notNull(),
    term: text("term").notNull(),
    termNorm: text("term_norm").notNull(),
    origin: text("origin").$type<"user" | "rule" | "ai">().notNull(),
    approved: boolean("approved").notNull().default(false),
    weight: integer("weight").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    unique("keyword_sets_term_uq").on(t.workspaceId, t.campaignId, t.termNorm),
    ofCampaign("keyword_sets_campaign_fk", t.workspaceId as never, t.campaignId as never),
  ],
);

export const campaignRuns = pgTable(
  "campaign_runs",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    campaignId: uuid("campaign_id").notNull(),
    status: text("status")
      .$type<"queued" | "running" | "completed" | "partial" | "failed" | "cancelled">()
      .notNull()
      .default("queued"),
    stats: jsonb("stats").$type<Record<string, number>>().notNull().default({}),
    startedBy: person("started_by"),
    startedAt: at("started_at"),
    finishedAt: at("finished_at"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("campaign_runs_ws_id_uq").on(t.workspaceId, t.id),
    index("campaign_runs_ws_campaign_idx").on(t.workspaceId, t.campaignId, t.createdAt),
    ofCampaign("campaign_runs_campaign_fk", t.workspaceId as never, t.campaignId as never),
  ],
);

export const searchTasks = pgTable(
  "search_tasks",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    runId: uuid("run_id").notNull(),
    connectorId: text("connector_id").notNull(),
    query: text("query").notNull(),
    cityCode: text("city_code"),
    status: text("status")
      .$type<"pending" | "running" | "done" | "failed" | "blocked" | "skipped">()
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    errorCode: text("error_code"),
    resultCount: integer("result_count").notNull().default(0),
    idemKey: text("idem_key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("search_tasks_ws_id_uq").on(t.workspaceId, t.id),
    unique("search_tasks_idem_uq").on(t.workspaceId, t.runId, t.idemKey),
    foreignKey({
      name: "search_tasks_run_fk",
      columns: [t.workspaceId, t.runId],
      foreignColumns: [campaignRuns.workspaceId, campaignRuns.id],
    }).onDelete("cascade"),
  ],
);

export const rawResults = pgTable(
  "raw_results",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    campaignId: uuid("campaign_id"),
    connectorId: text("connector_id").notNull(),
    sourceUrl: text("source_url"),
    /** Normalized URL, or "" for text without one. */
    sourceUrlNorm: text("source_url_norm").notNull().default(""),
    contentHash: text("content_hash").notNull(),
    contentType: text("content_type").notNull(),
    payload: text("payload").notNull(),
    capturedBy: person("captured_by"),
    fetchedAt: at("fetched_at").notNull().defaultNow(),
  },
  (t) => [
    unique("raw_results_ws_id_uq").on(t.workspaceId, t.id),
    unique("raw_results_content_uq").on(
      t.workspaceId,
      t.connectorId,
      t.sourceUrlNorm,
      t.contentHash,
    ),
    ofCampaign("raw_results_campaign_fk", t.workspaceId as never, t.campaignId as never),
  ],
);

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    projectId: uuid("project_id"),
    campaignId: uuid("campaign_id"),
    status: text("status")
      .$type<"needs_review" | "possible_duplicate" | "approved" | "rejected" | "merged">()
      .notNull()
      .default("needs_review"),
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    nameMatch: text("name_match").notNull(),
    type: text("type").notNull().default("other"),
    description: text("description"),
    cityCode: text("city_code"),
    address: text("address"),
    products: jsonb("products").$type<string[]>().notNull().default([]),
    score: integer("score").notNull().default(0),
    scoreBreakdown: jsonb("score_breakdown").$type<Record<string, number>>().notNull().default({}),
    rejectReason: text("reject_reason"),
    rejectNote: text("reject_note"),
    deferredAt: at("deferred_at"),
    reviewedBy: person("reviewed_by"),
    reviewedAt: at("reviewed_at"),
    promotedSupplierId: uuid("promoted_supplier_id"),
    sourceCount: integer("source_count").notNull().default(1),
    firstSeenAt: at("first_seen_at").notNull().defaultNow(),
    lastSeenAt: at("last_seen_at").notNull().defaultNow(),
  },
  (t) => [
    unique("leads_ws_id_uq").on(t.workspaceId, t.id),
    index("leads_ws_status_idx").on(t.workspaceId, t.status, t.score),
    index("leads_ws_match_idx").on(t.workspaceId, t.nameMatch),
    index("leads_name_trgm_idx").using("gin", t.nameMatch.op("gin_trgm_ops")),
    foreignKey({
      name: "leads_project_fk",
      columns: [t.workspaceId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }).onDelete("cascade"),
    ofCampaign("leads_campaign_fk", t.workspaceId as never, t.campaignId as never),
    foreignKey({
      name: "leads_supplier_fk",
      columns: [t.workspaceId, t.promotedSupplierId],
      foreignColumns: [suppliers.workspaceId, suppliers.id],
    }).onDelete("cascade"),
  ],
);

const ofLead = (name: string, ws: never, id: never) =>
  foreignKey({
    name,
    columns: [ws, id],
    foreignColumns: [leads.workspaceId, leads.id],
  }).onDelete("cascade");

export const leadContacts = pgTable(
  "lead_contact_points",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    leadId: uuid("lead_id").notNull(),
    kind: text("kind").notNull(),
    valueRaw: text("value_raw").notNull(),
    valueNorm: text("value_norm").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("lead_contacts_uq").on(t.workspaceId, t.leadId, t.kind, t.valueNorm),
    index("lead_contacts_value_idx").on(t.workspaceId, t.valueNorm),
    ofLead("lead_contacts_lead_fk", t.workspaceId as never, t.leadId as never),
  ],
);

export const leadEvidence = pgTable(
  "lead_evidence",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    leadId: uuid("lead_id").notNull(),
    rawResultId: uuid("raw_result_id").notNull(),
    field: text("field").notNull(),
    value: text("value").notNull(),
    spanStart: integer("span_start").notNull(),
    spanEnd: integer("span_end").notNull(),
    snippet: text("snippet").notNull(),
    extractor: text("extractor").$type<"rule" | "ai">().notNull().default("rule"),
    extractorVersion: integer("extractor_version").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("lead_evidence_uq").on(t.workspaceId, t.rawResultId, t.leadId, t.field, t.value),
    index("lead_evidence_lead_idx").on(t.workspaceId, t.leadId),
    ofLead("lead_evidence_lead_fk", t.workspaceId as never, t.leadId as never),
    foreignKey({
      name: "lead_evidence_raw_fk",
      columns: [t.workspaceId, t.rawResultId],
      foreignColumns: [rawResults.workspaceId, rawResults.id],
    }).onDelete("cascade"),
  ],
);

/** A new lead that may be an existing lead or supplier; a person decides. */
export const duplicateCandidates = pgTable(
  "duplicate_candidates",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    leadId: uuid("lead_id").notNull(),
    otherType: text("other_type").$type<"lead" | "supplier">().notNull(),
    otherId: uuid("other_id").notNull(),
    score: integer("score").notNull(),
    reasons: jsonb("reasons").$type<string[]>().notNull(),
    status: text("status").$type<"open" | "merged" | "dismissed">().notNull().default("open"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("duplicate_candidates_uq").on(t.workspaceId, t.leadId, t.otherId),
    ofLead("duplicate_candidates_lead_fk", t.workspaceId as never, t.leadId as never),
  ],
);

/** Provenance of a supplier's fields. Append-only, except that a supplier merge re-points it. */
export const supplierSources = pgTable(
  "supplier_sources",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    supplierId: uuid("supplier_id").notNull(),
    field: text("field").notNull(),
    value: text("value").notNull(),
    rawResultId: uuid("raw_result_id"),
    sourceKind: text("source_kind").notNull(),
    sourceUrl: text("source_url"),
    snippet: text("snippet"),
    leadId: uuid("lead_id"),
    observedAt: at("observed_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("supplier_sources_supplier_idx").on(t.workspaceId, t.supplierId),
    foreignKey({
      name: "supplier_sources_supplier_fk",
      columns: [t.workspaceId, t.supplierId],
      foreignColumns: [suppliers.workspaceId, suppliers.id],
    }).onDelete("cascade"),
  ],
);

/** Per-workspace switch and settings of a connector. No row = enabled with defaults. */
export const connectorConfigs = pgTable(
  "connector_configs",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    connectorId: text("connector_id").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    settings: jsonb("settings").$type<{ deny?: string[] }>().notNull().default({}),
    updatedBy: person("updated_by"),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [unique("connector_configs_uq").on(t.workspaceId, t.connectorId)],
);

/** One requested read of a company website, and what came of it. */
export const siteFetches = pgTable(
  "site_fetches",
  {
    id: uuid("id").primaryKey(),
    workspaceId: workspaceId(),
    campaignId: uuid("campaign_id"),
    url: text("url").notNull(),
    status: text("status").$type<"queued" | "done" | "failed">().notNull().default("queued"),
    /** An ingest outcome when done, a refusal code when failed. */
    outcome: text("outcome"),
    pages: integer("pages").notNull().default(0),
    leadId: uuid("lead_id"),
    requestedBy: person("requested_by"),
    createdAt: createdAt(),
    finishedAt: at("finished_at"),
  },
  (t) => [
    index("site_fetches_ws_created_idx").on(t.workspaceId, t.createdAt),
    ofCampaign("site_fetches_campaign_fk", t.workspaceId as never, t.campaignId as never),
    foreignKey({
      name: "site_fetches_lead_fk",
      columns: [t.workspaceId, t.leadId],
      foreignColumns: [leads.workspaceId, leads.id],
    }).onDelete("cascade"),
  ],
);
