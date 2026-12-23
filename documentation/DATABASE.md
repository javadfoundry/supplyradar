# SupplyRadar — Database Design

Status: Decided v0.1 · 2026-12-21 · PostgreSQL 16 · Drizzle ORM

This is the logical design. Exact column types/migrations are produced in Phase 0–1 and must follow these rules; deviations are recorded here.

## 1. Conventions

| Topic | Rule |
|---|---|
| IDs | `uuid` primary keys generated **in the app as UUIDv7** (time-ordered). |
| Tenant column | Every business table has `workspace_id uuid not null`. |
| Timestamps | `timestamptz`, UTC. `created_at`, `updated_at` default `now()`; `created_by`, `updated_by` where relevant. |
| Soft delete | Only for `suppliers`, `projects`, `campaigns` (`archived_at`/`deleted_at`). Hard delete elsewhere; audit log keeps history. |
| Enums | Postgres enums only for stable sets (role, lead status). Volatile sets use `text` + `check` constraint or lookup table. |
| Text keys | `*_norm` columns hold normalized text for search/dedupe (see §6); originals are never altered. |
| Money | `bigint` in **Rial** + `currency` text (`IRR` default). Toman is display-only (÷10). |
| JSONB | Only for raw payloads, extraction output, score breakdown, settings, audit diffs. Never for data we filter/join on. |
| Naming | `snake_case`, plural tables, FK `<entity>_id`. |
| Composite FKs | Child tables reference `(workspace_id, id)` so a row can never point at another tenant's parent. |
| Indexes | Always lead with `workspace_id`. Partial indexes for status queues. |
| RLS | Enabled **and forced** on all tenant tables (see §7). |
| Extensions | `pg_trgm`, `citext`. (`pgvector` deferred.) |

## 2. Entity overview

```mermaid
erDiagram
  USER ||--o{ MEMBER : has
  WORKSPACE ||--o{ MEMBER : has
  WORKSPACE ||--o{ PROJECT : owns
  PROJECT ||--o{ PROJECT_PRODUCT : needs
  PROJECT ||--o{ CAMPAIGN : runs
  CAMPAIGN ||--o{ CAMPAIGN_RUN : executes
  CAMPAIGN_RUN ||--o{ SEARCH_TASK : plans
  SEARCH_TASK ||--o{ RAW_RESULT : returns
  RAW_RESULT ||--o{ LEAD_EVIDENCE : supports
  LEAD ||--o{ LEAD_EVIDENCE : has
  LEAD ||--o{ LEAD_CONTACT_POINT : has
  LEAD ||--o| SUPPLIER : "promoted to"
  SUPPLIER ||--o{ CONTACT_POINT : has
  SUPPLIER ||--o{ ADDRESS : has
  SUPPLIER ||--o{ SUPPLIER_OFFERING : sells
  SUPPLIER ||--o{ SUPPLIER_SOURCE : "provenance"
  SUPPLIER ||--o{ INTERACTION : logs
  SUPPLIER ||--o{ FOLLOW_UP : schedules
  SUPPLIER ||--o{ SUPPLIER_RATING : rated
  PROJECT ||--o{ PROJECT_SUPPLIER : shortlists
  SUPPLIER ||--o{ PROJECT_SUPPLIER : placed
  PIPELINE_STAGE ||--o{ PROJECT_SUPPLIER : "current stage"
  PROJECT_SUPPLIER ||--o{ QUOTE : receives
  PROJECT_PRODUCT ||--o{ QUOTE : "priced for"
```

## 3. Tables

### 3.1 Identity & tenancy (Better Auth–managed + ours)

| Table | Notes |
|---|---|
| `user`, `session`, `account`, `verification` | Created by Better Auth (names per its Drizzle schema). **Global (not tenant)**; RLS not applied; access limited to auth module. |
| `organization` (= **workspace**) | Better Auth organization plugin. Our extra columns via additional fields/side table `workspace_settings`. |
| `member` | `organization_id, user_id, role` where role ∈ `owner, admin, researcher, sales, analyst, viewer`. Unique `(organization_id, user_id)`. |
| `invitation` | `token_hash` (SHA-256, unique; nullable only for Better Auth's schema check), role, optional email (a note, not a restriction), expires_at, status. Always filtered by `organization_id` (no RLS, like `member`). |
| `auth_events` | **Global** (no workspace): `kind (sign_up/sign_in/sign_in_failed/sign_out), user_id, email_hash, ip, user_agent, at`. `wf_app` has INSERT only. |
| `workspace_settings` | `workspace_id` PK; enabled connectors, AI enabled/budget, currency display, default pipeline, retention days. |

The `workspace_id` of all other tables equals `organization.id`.

### 3.2 Catalog & projects

| Table | Key columns / constraints |
|---|---|
| `categories` | `id, workspace_id, parent_id, name, name_norm`; unique `(workspace_id, parent_id, name_norm)`; materialized `path` (ltree-free: text path) for subtree queries. |
| `products` | workspace-level product catalog: `name, name_norm, category_id, default_unit, description`. Unique `(workspace_id, name_norm)`. |
| `projects` | `title, description, status (draft/active/paused/done/archived), target_supplier_count, due_at, owner_id, criteria jsonb(validated), archived_at`. |
| `project_products` | `project_id, product_id?, name, unit, est_quantity, notes` (product optional so a project can precede catalog work). |
| `project_cities` | `project_id, city_code` (from `cities` reference table). |
| `cities` | **Global reference** (not tenant): `code, province, name_fa, name_norm, lat, lon`. Seeded by migration from `src/db/data` (MIT, see `iran-cities.LICENSE`; 31 provinces, 1354 cities). Coordinates not independently verified. RLS not needed; `wf_app` has SELECT only. |

### 3.3 Supplier CRM

| Table | Key columns / constraints |
|---|---|
| `suppliers` | `name, name_norm, legal_name, type, description, status (active/inactive/blacklisted), do_not_contact bool + reason, assignee_id, website_domain_norm, promoted_from_lead_id, search_tsv, archived_at`. Indexes: GIN `search_tsv`, GIN trigram on `name_norm`, btree `(workspace_id, status)`, `(workspace_id, assignee_id)`. |
| `supplier_categories` | `(supplier_id, category_id)` PK. |
| `supplier_tags` / `tags` | workspace tags. |
| `contact_points` | `supplier_id, kind (phone/mobile/whatsapp/telegram/bale/eitaa/email/website/instagram/other), value_raw, value_norm, label, is_primary, last_verified_at, source_ref`. **Unique `(workspace_id, kind, value_norm)`** partial where kind ∈ (phone, mobile, email, website) to block duplicates across suppliers (conflicts → merge workflow, not error swallow). Index on `(workspace_id, value_norm)`. |
| `addresses` | `supplier_id, province, city_code, address_text, postal_code, lat, lon, is_primary`. |
| `supplier_offerings` | `supplier_id, product_id?, text, text_norm, notes`; trigram index on `text_norm`. |
| `supplier_sources` | **Provenance**: `supplier_id, field (name/phone/address/…), value_snapshot, raw_result_id?, source_kind, source_url, observed_at, lead_id?, confidence_note`. Append-only. |
| `supplier_ratings` | `supplier_id, rater_id, criteria jsonb{price,reliability,speed,quality,shipping: 1..5}, comment, project_id?`. |
| `supplier_merges` | audit of merges: `winner_id, loser_id, snapshot jsonb, merged_by`. |

### 3.4 Pipeline, interactions, quotes

| Table | Notes |
|---|---|
| `pipeline_stages` | `workspace_id, name, position, kind (open/won/lost), color`. Seeded default set per workspace. |
| `project_suppliers` | `project_id, supplier_id, stage_id, assignee_id, position (fractional/rank), entered_stage_at, notes`. Unique `(project_id, supplier_id)`. Kanban reads this. |
| `saved_views` / `supplier_merges` | Per-user list filters / append-only merge snapshots. |
| `stage_transitions` | `project_supplier_id, from_stage, to_stage, by, at, reason`. |
| `interactions` | `supplier_id, project_id?, kind (call/message/email/meeting/visit), direction, channel, outcome, summary, occurred_at, by`. |
| `follow_ups` | `supplier_id?, project_id?, title, due_at, assignee_id, status (open/done/cancelled), completed_at`. Partial index on `(workspace_id, assignee_id, due_at) where status='open'`. |
| `notes` | free notes: `entity_type, entity_id, body, by`. |
| `quotes` | `project_supplier_id, supplier_id, project_product_id?, product_name, unit, unit_price_rial bigint, currency, min_order_qty numeric, lead_time_days, valid_until, inquired_at, received_at, payment_terms, notes, file_id?, entered_by`. Index `(workspace_id, project_product_id, received_at desc)`. |
| `unit_conversions` | optional workspace table for comparable units (e.g. meter↔yard) — **P1**. |

### 3.5 Discovery

| Table | Notes |
|---|---|
| `campaigns` | `project_id, name, status (draft/ready/running/paused/completed/failed/cancelled), config jsonb (validated by Zod), schedule_cron?, next_run_at?, created_by`. |
| `keyword_sets` | `campaign_id, term, term_norm, origin (user/rule/ai), approved bool`. Unique `(campaign_id, term_norm)`. |
| `campaign_runs` | `campaign_id, status, started_at, finished_at, stats jsonb, trigger (manual/schedule)`. |
| `search_tasks` | One unit of connector work: `run_id, connector_id, query, geo, params jsonb, status (pending/running/done/failed/skipped/blocked), attempts, error_code, error_msg, result_count, idem_key`. Unique `(run_id, idem_key)`. |
| `raw_results` | **Immutable**: `search_task_id?, connector_id, source_url, source_url_norm, fetched_at, content_hash, payload jsonb or text, content_type, http_status, policy_snapshot jsonb`. Unique `(workspace_id, connector_id, source_url_norm, content_hash)`. No UPDATE grant. |
| `leads` | `project_id?, status (new/needs_review/possible_duplicate/approved/rejected/merged), name, name_norm, type_guess, description, website_domain_norm, city_code, score int?, score_breakdown jsonb, rejected_reason, reviewed_by/at, promoted_supplier_id?, first_seen_at, last_seen_at, source_count`. |
| `lead_contact_points` | same shape as `contact_points` but for leads; `(lead_id, kind, value_norm)` unique. |
| `lead_evidence` | `lead_id, raw_result_id, field, value, span_start, span_end, snippet text, extractor (rule/ai), extractor_version`. A field without evidence cannot be shown as "verified". |
| `duplicate_candidates` | `a_type, a_id, b_type, b_id, score, reasons jsonb, status (open/merged/dismissed)`. Unique unordered pair. |
| `connector_configs` | `connector_id, enabled, settings jsonb (deny list), updated_by/at`. Unique `(workspace_id, connector_id)`. No row = enabled. `credentials_encrypted` and `tos_ack_by/at` arrive with the first connector that needs them. |
| `site_fetches` | `url, campaign_id, status, outcome (ingest result or refusal code), pages, lead_id, requested_by`. One per requested website read. |
| `rate_limit_buckets` | `key (e.g. connector:host), tokens, refilled_at`. Shared by workspaces for global host politeness (this table is **global**, no RLS; contains no tenant data). |

### 3.6 Platform

| Table | Notes |
|---|---|
| `worker_heartbeats` | **Global** (no tenant data): `worker_id, hostname, started_at, last_seen_at, last_job_at`. |
| `job_runs` | Tenant-scoped history: `queue, pg_boss_job_id, entity_type/id, status, attempt, started_at, finished_at, error, progress jsonb`. |
| `import_batches` | `kind (suppliers/products), file_id, status, headers, mapping jsonb, stats jsonb, error, created_by`. |
| `import_rows` | staging: `batch_id, row_no, raw jsonb, normalized jsonb, status (pending/ok/error/duplicate/imported/skipped), action (create/merge/skip), errors jsonb, match_reason, matched_supplier_id?`. |
| `files` | uploaded import files: `storage_key, original_name, format, size, sha256, expires_at, uploaded_by`. Exports are not stored (ADR 028). |
| `notifications` | `user_id, kind, payload, read_at`. |
| `notification_channels` | per-workspace outbound bot channels (Telegram/Bale/Eitaa) with encrypted token. |
| `audit_events` | **Append-only**: `workspace_id, actor_id, actor_kind (user/system/worker), action, entity_type, entity_id, diff jsonb, request_id, ip, user_agent, at`. `wf_app` has INSERT+SELECT only. Partitioned monthly when large. |
| `ai_runs` | `use_case, provider, model, prompt_version, input_hash, tokens_in/out, cost_micro_usd, latency_ms, status, output jsonb, error, entity refs`. |
| `auth_rate_limits` | token buckets for login/invite endpoints (global). |

## 4. Statuses (state machines)

**Lead**: `new → needs_review → (approved | rejected | merged)`; `possible_duplicate` is a side state resolved to `merged`/`needs_review`. Transitions only via service functions; each writes audit. `approved` is terminal and linked to `promoted_supplier_id`.

**Campaign run**: `queued → running → (completed | failed | cancelled | partial)`; `partial` = some tasks failed permanently.

**Search task**: `pending → running → (done | failed | skipped | blocked)`; `blocked` = connector policy forbids execution (not an error).

**Import batch**: `uploaded → parsing → validated → (awaiting_confirmation) → importing → (completed | failed | cancelled)`.

## 5. Indexing & search

- **Search**: `suppliers.search_tsv` = `to_tsvector('simple', name_norm || ' ' || offerings_norm || ' ' || city_norm || …)` maintained by trigger or in service; queries use `websearch_to_tsquery('simple', normalized_input)`. Persian lacks a Postgres stemmer; light prefix matching + trigram similarity fill the gap.
- **Fuzzy dedupe**: `gin (name_norm gin_trgm_ops)`; similarity threshold tuned with the golden dataset.
- **Queue-style partial indexes**: leads `where status in ('new','needs_review')`; follow_ups open; search_tasks pending.
- Pagination: keyset pagination for large lists (`(created_at, id)`), offset only for small admin tables.

## 6. Normalization keys (`platform/text`, `modules/dedupe`)

| Key | Rule |
|---|---|
| `name_norm` | NFKC → `ي→ی`, `ك→ک`, remove tatweel/diacritics, ZWNJ→space or removed consistently, Persian/Arabic digits→ASCII, lowercase Latin, collapse whitespace, strip legal-form words (`شرکت`, `موسسه`, `گروه`, `تولیدی`, `بازرگانی`… configurable list used for **matching only**). |
| `phone_norm` | libphonenumber, region `IR`; mobiles `09xx…`→`+989xx…`; landlines with area code → `+98<area><number>`; extension kept separately; invalid numbers are stored raw with `value_norm = null` and flagged. |
| `domain_norm` | lowercase, strip `www.`, punycode→unicode normalized, drop tracking params. |
| `handle_norm` | for telegram/instagram/bale/eitaa: lowercase handle without `@`/URL prefix. |

## 7. Row-Level Security

```sql
-- per tenant table (generated by a migration helper, reviewed)
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON suppliers
  USING      (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM wf_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON <mutable tables> TO wf_app;
GRANT SELECT, INSERT ON audit_events, raw_results TO wf_app;   -- append-only
```

- If `app.workspace_id` is unset, `current_setting(..., true)` is NULL → policy yields no rows (fail closed).
- `withWorkspace(ctx, fn)` = transaction + `select set_config('app.workspace_id', $1, true)` (transaction-local, safe with pooling).
- A CI check enumerates every table with a `workspace_id` column and fails if RLS is not enabled+forced or no policy exists.

## 8. Migrations

- Generated by drizzle-kit into `src/db/migrations/*.sql`; **every migration is hand-reviewed**.
- Hand-written migrations for extensions, roles, RLS, triggers, check constraints.
- Migrations run only with `wf_owner` in the `migrate` service; the app role cannot alter schema.
- Forward-only; destructive changes use expand → backfill → contract across two releases.

## 9. Retention & deletion

| Data | Retention |
|---|---|
| `raw_results.payload` | configurable (default 180 days) then payload nulled, metadata + hash kept; evidence snippets remain |
| `files` (imports/exports) | 30 days default |
| `audit_events` | ≥ 1 year, partition-dropped by policy |
| `ai_runs.output` | 90 days |
| Supplier/personal contact data | until archived/deleted by workspace; deletion request procedure documented in `SECURITY.md` |

## 10. Backup

Nightly `pg_dump -Fc` (retention 14 daily + 8 weekly), periodic restore test documented and scripted; optional encrypted copy off-box. Workspace export (zip of CSV/JSON) is a separate product feature (FR-IO-6).
