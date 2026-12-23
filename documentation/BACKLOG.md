# SupplyRadar — Backlog (Epic → Story → Task)

Status legend: `[ ]` todo · `[~]` in progress · `[x]` done · `[S]` spike. Update this file at the end of every phase.
Story IDs are stable: `E<epic>-S<n>`. Acceptance criteria (AC) are testable. Epics map 1:1 to phases in `ROADMAP.md` (E1b = Phase 1b).

---
## E0 — Foundation (P0)
**E0-S1 Scaffold & toolchain** [x] — AC: `pnpm verify` runs typecheck + Biome + tests; Node 22; versions pinned in lockfile. (Verified on Node 22.24 in the container and on local Node 26.)
- [x] Create Next.js 16 app (App Router, `src/`), pnpm 12 (ADR 015), `output: "standalone"`
- [x] TS strict (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), path alias `@/`
- [x] Biome config; scripts: `dev, build, start, verify, test, test:int, e2e, db:generate, db:migrate, worker`
- [x] [S] confirm TypeScript 6.x vs 7.x with Next/Vitest/Drizzle/Biome; record result in `TECH-STACK.md` — **TS 7.1.2 adopted** (ADR 016)
- [x] [S] confirm TanStack Table 9 stable API or fall back to 8 — **9.3.3 confirmed, no fallback** (ADR 016; not installed until first list screen)
**E0-S2 Env, logger, errors, ids** [x] — AC: app fails fast on invalid env; UUIDv7 util tested.
- [x] `platform/env.ts` (Zod), `.env.example`
- [x] `platform/logger.ts` (pino + redaction), `platform/errors.ts`, `platform/ids.ts`
**E0-S3 Database & migrations** [x] — AC: `docker compose up db` + `pnpm db:migrate` creates schema with roles.
- [x] Docker Compose `db` (postgres:16), `db-test`
- [x] Roles `wf_owner`, `wf_app`, `wf_system`; extensions `pg_trgm`, `citext`
- [x] Drizzle config, schema folder, migration runner script (owner role)
- [x] `platform/db.ts` with `withWorkspace()`; RLS migration helper; CI check "every tenant table has forced RLS + policy"
**E0-S4 UI base** [x] — AC: RTL Persian layout renders; dark/light optional.
- [x] Tailwind 4, shadcn init, logical-property convention test, Dastkhat Bar self-hosted (ADR 014)
- [x] `i18n/fa.ts` dictionary + `t()`; `Intl` helpers (Jalali date, fa-IR numbers)
- [x] App shell: sidebar, topbar, empty states, toast, error boundary
**E0-S5 Packaging (local-first)** [x] — AC: `docker compose up` runs db + app + worker locally on `http://localhost:3000`; a `prod` profile adds Caddy for a future VPS.
- [x] Multi-stage Dockerfile (non-root), Compose `db`, `migrate`, `app`, `worker`, health checks; `caddy` only under `profile: prod` — verified: image builds, stack healthy, graceful worker stop. `worker` is a labelled PLACEHOLDER until Phase 1b; `caddy` untested.
**E0-S6 Repo docs/rules** [x] — AC: `CLAUDE.md` + `documentation/` committed; ADR log started.

## E1 — Authentication & workspace (P1)
**E1-S1 Better Auth integration** [x] — AC: register/login/logout work; session cookie flags verified.
- [x] Auth tables via adapter; `platform/auth` facade (`getSession`, `requireUser`)
- [x] Rate limit buckets for auth endpoints; generic errors
**E1-S2 Workspace creation & switching** [x] — AC: new user creates workspace → becomes Owner; user with 2 workspaces can switch.
- [x] Organization plugin wiring; `workspace_settings` row on create; default pipeline stages seeded
**E1-S3 AuthZ core** [x] — AC: permission matrix constant + `assertCan`; snapshot test equals `SECURITY.md` matrix.
- [x] `platform/authz.ts`; `ctx` builder from session
**E1-S4 Tenant isolation tests** [x] — AC: cross-tenant read/insert/update/delete via `wf_app` fail for all existing tenant tables.

## E1b — Queue runtime (P1b)
**E1b-S1 pg-boss install & facade** [x] — AC: enqueue + handle a job; `job_runs` populated; payload validated.
- [x] [S] verify transactional enqueue in pinned pg-boss version (record in `JOB-QUEUE.md`)
- [x] `jobs/queue.ts`, `jobs/handler.ts`, queue config
**E1b-S2 Worker process** [x] — AC: `pnpm worker` runs; SIGTERM graceful; heartbeat row updates.
- [x] Compose `worker` service; `maintenance.heartbeat` real job
**E1b-S3 Resilience test** [x] — AC: kill-and-resume integration test passes; duplicate enqueue deduped.

## E2 — Members & audit (P2)
**E2-S1 Invitations** ✅ — AC: Admin creates link with role; accept creates membership; expired/used links rejected.
**E2-S2 Member management** ✅ — AC: change role/remove; last Owner cannot be removed; ownership transfer.
**E2-S3 Audit log** ✅ — AC: append-only for `wf_app`; viewer with filters; audit completeness test for all P1–P2 mutations.
**E2-S4 Settings page** ✅ — AC: workspace name, currency display (Rial/Toman), retention, AI toggle placeholder.
**E2-S5 Permission matrix tests** ✅ — AC: role×permission test passes.

## E3 — Projects & products (P3)
**E3-S1 Cities reference** ✅ — AC: seeded provinces/cities with normalized names; reviewed dataset license noted.
**E3-S2 Categories tree** ✅ — AC: CRUD, move, subtree query, unique sibling names (normalized).
**E3-S3 Products catalog** ✅ — AC: CRUD, unique normalized names, category link.
**E3-S4 Projects** ✅ — AC: CRUD, archive, status, owner, target count, criteria (Zod-validated JSON), cities, products.
**E3-S5 Project detail shell** ✅ — AC: tabs (Overview, Suppliers, Campaigns, Leads, Quotes, Activity, Report) with honest empty/Not Implemented states.

## E4 — Supplier CRM (P4)
**E4-S1 Supplier core** ✅ — AC: create/edit/archive with permissions; audit; search keys populated.
- [x] Normalization library (`platform/text`) with unit tests on Persian samples (ي/ی, ك/ک, digits, ZWNJ, legal words)
- [x] Phone normalization (libphonenumber, IR) tests: mobile, landline w/ area code, +98/0098, extensions, invalid
**E4-S2 Contact points & addresses** ✅ — AC: multiple per supplier; primary flag; unique constraints; conflict surfaces merge UI.
**E4-S3 Offerings, categories, tags** ✅ — AC: link/unlink, trigram search over offerings.
**E4-S4 Notes, interactions, follow-ups** ✅ — AC: timeline; overdue detection; assignee; own-record rule for Sales.
**E4-S5 Pipeline Kanban** ✅ — AC: per-project board, drag/drop (mouse + keyboard), optimistic update with rollback, `stage_transitions` + audit, RTL correct.
**E4-S6 Quotes & comparison** ✅ — AC: CRUD; Rial storage + Toman display; comparison table per product with latest + history; unit handling rules documented.
**E4-S7 Ratings** ✅ — AC: criteria 1–5, comment, per-rater; aggregate display with count.
**E4-S8 List UX** ✅ — AC: server-side pagination/sort/filter in URL; Persian full-text + fuzzy search; saved views; p95 < 500 ms at 100k rows (perf test).
**E4-S9 Dedupe on create & merge** ✅ — AC: create warns on probable duplicates; merge preserves provenance, interactions, quotes (single transaction); `supplier_merges` snapshot.
**E4-S10 Do-not-contact** ✅ — AC: flag + reason; shown everywhere; export honours.

## E5 — Import / export (P5)
**E5-S1 Upload & storage** ✅ — AC: size/type/magic-byte checks; `StoragePort` local; authenticated download.
**E5-S2 Parsing engine** ✅ — AC: streaming xlsx/csv (BOM, Windows-1256 detection) to `import_rows` staging; memory bounded in test with 100k rows.
**E5-S3 Mapping & validation** ✅ — AC: column mapping UI, templates, Zod validation, row errors.
**E5-S4 Duplicate handling** ✅ — AC: match against suppliers by phone/domain/name; per-row choice skip/merge/create; summary before commit.
**E5-S5 Commit & report** ✅ — AC: batched transactions, resumable, downloadable error/result report, audit event.
**E5-S6 Export** ✅ — AC: filters applied; streaming xlsx/csv; formula-injection escaping tested; permission `export:run` + audit.
**E5-S7 Workspace data export (backup-style)** ✅ — AC: zip of CSV/JSON for all entities by Owner/Admin. (P1)

## E6 — Discovery Engine (P6)
**E6-S1 Campaign model & UI** ✅ — AC: create/edit/draft/ready; config Zod versioned.
**E6-S2 Keyword rules** ✅ — AC: deterministic expansion with templates/lexicon; user approval UI; tests on Persian examples.
**E6-S3 Planner & tasks** ✅ — AC: idempotent task creation; budgets; blocked tasks for non-permitted connectors.
**E6-S4 Connector framework** ✅ — AC: interface, registry, policy record mandatory, status badges; stubs for unimplemented sources marked **Not Implemented**.
**E6-S5 Raw results** (retention job pending, E8) — AC: immutable (no UPDATE grant), unique on source+hash; retention job.
**E6-S6 Deterministic extraction** ✅ — AC: phones/emails/URLs/social/JSON-LD/contact-page extractor with evidence spans; fixtures from real-like Persian pages.
**E6-S7 Entity resolution** ✅ — AC: blocking + scoring + thresholds; golden duplicate set precision/recall reported; shared-switchboard rule.
**E6-S8 Leads & review queue** (partial: bulk approve and source/city filters pending) — AC: filters, bulk actions, reasons, rejection fingerprint, audit.
**E6-S9 Promotion** ✅ — AC: single transaction; provenance rows; race-safe re-dedupe; conflict path tested.
**E6-S10 Manual capture** ✅ — AC: paste URL/text → lead via same pipeline; works with AI off.
**E6-S13 Forward-to-capture bots (P1)** (not started) — AC: own Telegram bot (long polling) and Bale bot accept forwarded messages/links from authorized workspace members only (linked by a one-time code); content goes through Capture; bot tokens encrypted; no reading of channels the bot is not messaged from; recorded-fixture contract tests.
**E6-S11 `file-import` connector** ✅ — AC: import as leads or suppliers selectable.
**E6-S12 Run reports** ✅ — AC: stats per connector, blocked/failed reasons, new vs duplicate counts.

## E7 — Connectors (P7)
**E7-S1 [S] Apify feasibility** — AC: account creation/payment confirmed by the owner; 2 Actors (Maps, Search) tried with Persian/Iran queries; coverage, fields, cost per 1k recorded in `INTEGRATIONS.md` §10; default Actor IDs chosen.
**E7-S2 `company-site` connector** — AC: robots.txt, rate limit, page cap, SSRF guard, extraction; contract tests. ✅ (sitemap pages not yet read)
**E7-S3 SSRF-safe HTTP client** — AC: security tests in `SECURITY.md` §12.3 pass. ✅ (no outbound proxy)
**E7-S4 `apify-google-search` + `apify-google-maps` connectors** — AC: encrypted token; configurable Actor IDs; `maxItems` + max-charge per task; polling with timeout; mappers with recorded-dataset contract tests; budget enforcement; cost in run report; `search-operator` templates (`site:`) in planner; honest badge. If E7-S1 fails they remain **Not Implemented**.
**E7-S5 [S] Neshan (and other Iranian POI APIs)** — AC: docs/terms recorded; implement only if permitted.
**E7-S6 [S] Basalam / Baskol review** — AC: access mode and terms recorded; decision.
**E7-S8 [S] Divar Kenar** — AC: docs/terms read, app registered, permitted reads documented in `INTEGRATIONS.md` §4; connector implemented only for permitted operations, otherwise stays Manual only.
**E7-S9 [S] Uniom messenger gateway** — AC: docs/terms/pricing read; decide whether `NotificationChannel` and capture bots use Uniom (multi-messenger) or direct Telegram/Bale APIs; record decision.
**E7-S7 Connector settings UI** — AC: enable/disable, encrypted credentials, health check, honest badges, terms acknowledgement stored. ◐ enable/disable and deny list only
**E7-S8 Global kill switch** — AC: `CONNECTORS_DISABLED` env and per-workspace disable respected by planner and worker. ✅

## E8 — Automation (P8)
**E8-S1 Scheduling** — AC: cron campaigns, `schedule.tick`, no double start with 2 workers (test).
**E8-S2 Rate limiter & circuit breaker** — AC: DB token buckets; concurrency test; open/half-open/closed states.
**E8-S3 Cancel & DLQ UI** — AC: cancelling stops tasks; DLQ items viewable/redrivable by Admin.
**E8-S4 Reaper & heartbeats** — AC: stuck jobs reconciled; System health page.
**E8-S5 Reminders & in-app notifications** — AC: due/overdue follow-ups; unread badges.
**E8-S6 Bot notification adapters** — AC (P1): Telegram/Bale/Eitaa outbound after terms check; tokens encrypted; test with recorded fixtures.
**E8-S7 Incremental recurring discovery** — AC: recurring run surfaces only new leads; rejected stay rejected.

## E9 — AI (P9)
**E9-S1 LLM port & adapters** — AC: OpenAI-compatible + Anthropic adapters; timeouts; retries; base URL/proxy config; contract tests with fixtures.
**E9-S2 `ai_runs`, budgets** — AC: cost/tokens recorded; per-run and monthly caps enforced; budget-exceeded path tested.
**E9-S3 Keyword expansion** — AC: AI terms enter as unapproved; schema-validated.
**E9-S4 AI extraction with evidence verification** — AC: fields without verbatim evidence dropped; prompt-injection test fixtures.
**E9-S5 Relevance & categorization** — AC: outputs include quoted evidence; marked AI.
**E9-S6 Duplicate adjudication** — AC: suggestion only; humans decide.
**E9-S7 Summaries & quote comparison** — AC: summary cites stored facts; no invented data (checked by test fixtures).
**E9-S8 Golden evaluation** — AC: CI thresholds; manual live-eval script.
**E9-S9 AI-off mode** — AC: full E2E passes with AI disabled.

## E10 — Reports & analytics (P10)
**E10-S1 Dashboard** — AC: each metric from SQL; reconciliation tests.
**E10-S2 Project report** — AC: summary, shortlist, price comparison, activities; Excel export.
**E10-S3 Campaign report** — AC: matches `campaign_runs.stats`.
**E10-S4 Team performance** — AC: per-member counts with date range.
**E10-S5 Charts** — AC: Recharts with RTL labels; accessible tables fallback.

## E11 — Production hardening (P11)
**E11-S1 Backups** — AC: scheduled `pg_dump` to a local folder (runs when the machine is on; catch-up on start), retention, restore script + drill documented and executed; optional copy to external drive/cloud.
**E11-S2 Security review** — AC: all `SECURITY.md` §12 tests green; CSP/headers; dependency audit clean or justified.
**E11-S3 Performance** — AC: 100k suppliers / 1M raw results scenario meets NFR targets.
**E11-S4 Runbook** — AC: deploy, rollback, rotate secrets, disable connector, restore.
**E11-S5 System health page** — AC: queue depth, heartbeats, errors, AI spend.
**E11-S6 Retention jobs** — AC: raw payload nulling, file expiry, AI log pruning.
**E11-S7 Legal/privacy checklist** — AC: documented decisions (no code): terms of use, privacy notice, data deletion procedure.

## E12 — Supplier verification & enrichment (post-v1, P2)
**E12-S1 [S] api.ir enrichment feasibility** — AC: OpenAPI at `s.api.ir/json` fetched; own typed client generated (no SDK dep); pricing, auth, request/response schemas and terms read; legal check on stored data; decision whether to implement `CompanyInfo`, `Enamad`, `License`, `PostalCodeInfo` only (no personal/banking endpoints).
**E12-S2 Verification panel on supplier page** — AC: user-triggered inquiry (never automatic), result stored as dated evidence with source `api.ir`, cost shown before/after, no stored "trust score".
**E12-S3 Postal-code → address normalization** — AC: optional, evidence-marked.
