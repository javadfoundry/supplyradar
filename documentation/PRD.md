# SupplyRadar — Product Requirements (PRD)

Status: Draft v0.1 · 2026-12-21

Priority legend: **P0** = MVP-blocking, **P1** = needed for a complete v1, **P2** = after v1.
Status legend in the final product UI for integrations: *Implemented · Manual only · Not Implemented · Restricted*.

## 1. Scope of the first release

**MVP (usable end-to-end by a small team)** = Phases 0–6 in `ROADMAP.md`:
Foundation, auth/workspaces/roles, background-job runtime, projects & products, supplier CRM with pipeline and quotes, Excel/CSV import-export, and a Discovery Engine with the connectors that are legally and technically feasible (file import, company-website extraction, one pluggable web-search provider, assisted manual capture).

**v1 complete** = adds automation/scheduling, AI features, dashboards/reports, production hardening.

## 2. Functional requirements

### 2.1 Workspaces, users, access (FR-WS)

| ID | Requirement | Pri |
|---|---|---|
| FR-WS-1 | A user registers with email + password and can belong to several workspaces. | P0 |
| FR-WS-2 | A user creates a workspace and becomes its Owner. | P0 |
| FR-WS-3 | Admins invite members by link (email sending optional) with a chosen role; invitations expire. | P0 |
| FR-WS-4 | Roles: Owner, Admin, Researcher, Sales, Analyst, Viewer, with the permission matrix in `SECURITY.md`. | P0 |
| FR-WS-5 | All business data is scoped to a workspace; users can never read or write another workspace's data (enforced in services **and** database). | P0 |
| FR-WS-6 | Every sensitive mutation is written to an append-only audit log (who, what, when, before/after). | P0 |
| FR-WS-7 | Entity change history is viewable on supplier and project pages. | P1 |
| FR-WS-8 | Work assignment: suppliers/leads/follow-ups have an assignee. | P0 |
| FR-WS-9 | Member removal, role change, ownership transfer. | P1 |
| FR-WS-10 | Optional TOTP 2FA. | P2 |
| FR-WS-11 | Phone-number OTP login via an Iranian SMS gateway (port + adapter). | P2 |

### 2.2 Projects & products (FR-PR)

| ID | Requirement | Pri |
|---|---|---|
| FR-PR-1 | Create/edit/archive a sourcing project: title, description, target supplier count, status, due date. | P0 |
| FR-PR-2 | A project lists required products (name, description, optional category, unit, estimated quantity). | P0 |
| FR-PR-3 | Project selection criteria (free-text + structured: cities, supplier types, ships-to-other-cities, minimum order limits). | P1 |
| FR-PR-4 | Project holds: campaigns, leads, approved suppliers, quotes, activities, final report. | P0 |
| FR-PR-5 | A workspace-level category tree (hierarchical) used by products and suppliers. | P0 |
| FR-PR-6 | Project final report (summary, shortlist, price comparison, activity), exportable. | P1 |

### 2.3 Supplier CRM (FR-CRM)

| ID | Requirement | Pri |
|---|---|---|
| FR-CRM-1 | Supplier record: name, legal name, type (wholesaler / manufacturer / distributor / importer / retailer-with-wholesale / other), description, status, categories, tags, assignee. | P0 |
| FR-CRM-2 | Multiple contact points per supplier: phone, mobile, WhatsApp, Telegram, Bale, Eitaa, email, website, Instagram, other — each with label, primary flag, normalized value, source, last-verified date. | P0 |
| FR-CRM-3 | Multiple addresses with city/province and optional coordinates. | P0 |
| FR-CRM-4 | Supplier offerings: product/service list with notes (and optional link to workspace products). | P0 |
| FR-CRM-5 | Notes and interaction log: call, message, meeting, email, site-visit; direction; outcome; who; when. | P0 |
| FR-CRM-6 | Follow-ups (tasks): due date, assignee, status, link to supplier/project; overdue detection. | P0 |
| FR-CRM-7 | Per-project pipeline (Kanban) with customizable stages; drag to move; each move logged. | P0 |
| FR-CRM-8 | Quotes: product, unit, unit price, currency (IRR/Toman display), min order quantity, lead time, validity, inquiry date, notes, attachment. | P0 |
| FR-CRM-9 | Price comparison view per product across suppliers, latest-quote and history, normalized to a common unit when convertible. | P0 |
| FR-CRM-10 | Human supplier rating on defined criteria (price, reliability, response speed, quality, shipping) with comments. | P1 |
| FR-CRM-11 | Duplicate detection on create/import/promotion with merge workflow (keeps provenance and history). | P0 |
| FR-CRM-12 | Advanced filters, full-text search (Persian-aware), saved views, sorting, pagination. | P0 |
| FR-CRM-13 | "Do not contact" flag with reason. | P1 |
| FR-CRM-14 | Supplier timeline combining notes, interactions, quotes, status changes, source events. | P1 |

### 2.4 Discovery Engine (FR-DISC)

| ID | Requirement | Pri |
|---|---|---|
| FR-DISC-1 | A campaign is defined by product(s), keywords, cities/areas, supplier types, selected sources, limits (max queries, max results, schedule). | P0 |
| FR-DISC-2 | Keyword expansion: rule-based Persian variants and templates (always available); AI expansion (optional); user approves final keyword set. | P0 / P1 |
| FR-DISC-3 | Query planner produces `source × query × geography` search tasks, scoped and budgeted. | P0 |
| FR-DISC-4 | Each connector runs independently, rate-limited, policy-gated; failures in one don't affect others. | P0 |
| FR-DISC-5 | Raw results are stored immutably with source, URL, fetched-at, content hash. | P0 |
| FR-DISC-6 | Extraction: business name, phones, address, website, products, description — deterministic parsers first, AI structured extraction second; every extracted field carries an evidence span. | P0 |
| FR-DISC-7 | Normalization: Persian text, Iranian phone numbers (E.164), URLs/domains, city names. | P0 |
| FR-DISC-8 | Dedup / entity resolution against existing leads **and** suppliers; uncertain matches go to a "possible duplicates" queue. | P0 |
| FR-DISC-9 | Lead quality signals (completeness, relevance-with-evidence, source count, freshness) with a visible breakdown. No unevidenced credibility claims. | P1 |
| FR-DISC-10 | Review queue: approve (promote to supplier), reject (with reason), merge into existing, defer; bulk actions. | P0 |
| FR-DISC-11 | Promotion is transactional and audited; creates supplier + contact points + provenance links. | P0 |
| FR-DISC-12 | Re-running a campaign only surfaces *new* leads; previously rejected leads stay rejected unless evidence changed. | P1 |
| FR-DISC-13 | Assisted manual capture: user pastes a URL or text (e.g. a Telegram post, a Divar ad) → extraction → lead. No automated access to the platform. | P0 |
| FR-DISC-14 | Campaign run report: queries run, results per source, new leads, duplicates, errors, cost (if AI used). | P1 |

### 2.5 Connectors (FR-CONN) — see `INTEGRATIONS.md`

| ID | Requirement | Pri |
|---|---|---|
| FR-CONN-1 | Common `Connector` interface and registry; each connector declares capabilities and a **policy** (access mode, terms-reviewed date, automation allowed). | P0 |
| FR-CONN-2 | Every connector is shown in the UI with an honest status badge. | P0 |
| FR-CONN-3 | Connector credentials are stored encrypted per workspace. | P0 |
| FR-CONN-4 | Respect robots.txt, per-host rate limits, and identify the crawler with a contact-bearing User-Agent for public-web connectors. | P0 |
| FR-CONN-5 | Connectors needing official APIs are implemented only after their documentation and terms are reviewed and recorded. | P0 |

### 2.6 Automation & jobs (FR-JOB)

| ID | Requirement | Pri |
|---|---|---|
| FR-JOB-1 | All long-running work executes in a background worker, independent of browser/HTTP lifetime. | P0 |
| FR-JOB-2 | Retry with backoff, timeouts, per-queue and per-connector concurrency limits, deduplication of identical jobs, dead-letter handling. | P0 |
| FR-JOB-3 | Persistent run history visible in UI (status, attempts, duration, error, progress). | P0 |
| FR-JOB-4 | Cancel a running/queued campaign and its jobs. | P1 |
| FR-JOB-5 | Scheduled recurring campaigns; periodic new-supplier discovery. | P1 |
| FR-JOB-6 | Follow-up reminders and notifications (in-app; optional Telegram/Bale/Eitaa bot *outbound* to the team). | P1 |
| FR-JOB-7 | Jobs resume after worker/app restarts without losing or double-running work. | P0 |

### 2.7 AI capabilities (FR-AI)

| ID | Requirement | Pri |
|---|---|---|
| FR-AI-1 | Provider-agnostic LLM port; swapping provider/model is configuration, not code change. | P1 |
| FR-AI-2 | Use cases: keyword expansion, structured extraction from text, relevance judgement vs. a product, supplier categorization, duplicate adjudication, supplier summary, quote comparison narrative. | P1 |
| FR-AI-3 | All outputs are schema-validated (Zod); invalid output is retried once then rejected, never trusted. | P1 |
| FR-AI-4 | AI output that asserts a fact about a supplier must cite an evidence span from stored source text; claims without evidence are dropped. | P1 |
| FR-AI-5 | Every AI call is logged (prompt version, model, tokens, cost, input hash, output) and budget-limited per workspace. | P1 |
| FR-AI-6 | AI-generated fields are visibly marked and never overwrite human-entered data. | P1 |
| FR-AI-7 | Feature works (degraded) with AI disabled entirely. | P0 |

### 2.8 Dashboard & reports (FR-DASH)

| ID | Requirement | Pri |
|---|---|---|
| FR-DASH-1 | Dashboard: total suppliers, new leads, active campaigns, job health, approved suppliers, overdue follow-ups, team activity, discovery report, comparative charts. All numbers come from real queries. | P1 |
| FR-DASH-2 | Project report and campaign report exports (Excel/PDF-ready HTML). | P1 |
| FR-DASH-3 | Team performance: leads reviewed, interactions logged, quotes collected per member. | P1 |

### 2.9 Import / export / backup (FR-IO)

| ID | Requirement | Pri |
|---|---|---|
| FR-IO-1 | Import suppliers, contact points, products from `.xlsx` and `.csv` with a column-mapping step and downloadable template. | P0 |
| FR-IO-2 | Validation with row-level error report (downloadable), dry-run preview, duplicate detection against the database, choose skip/merge/create. | P0 |
| FR-IO-3 | Imports are processed in the background in batches; large files (≥ 100k rows) supported without memory blowup. | P0 |
| FR-IO-4 | Export suppliers/leads/quotes with the currently applied filters; export project/campaign reports. | P0 |
| FR-IO-5 | Export is safe against spreadsheet formula injection. | P0 |
| FR-IO-6 | Scheduled database backup + documented restore procedure; workspace-level data export (all data as zip of CSV/JSON). | P1 |

## 3. Non-functional requirements

| Area | Requirement |
|---|---|
| Security | Server-side validation and authorization on every mutation; tenant isolation enforced by Postgres RLS as defense in depth; secrets encrypted; SSRF-safe fetching; audit log. See `SECURITY.md`. |
| Reliability | No lost jobs on restart; idempotent jobs; at-least-once execution with idempotent effects; nightly backups. |
| Performance | List pages < 500 ms p95 at 100k suppliers/workspace (indexed, server-side pagination); search < 800 ms; import ≥ 1k rows/s validated on a 2-vCPU VPS. |
| Operability | Single `docker compose up` deploy on one VPS (2 vCPU / 4 GB baseline); structured logs; health endpoints; documented runbook. |
| Maintainability | TypeScript strict; module boundaries enforced; ≤ ~30 runtime dependencies; tests for every core flow. |
| Localization | Persian RTL UI, Jalali date display, Persian digit/character normalization in search and dedupe; code/docs in English. |
| Accessibility | Keyboard-navigable forms/tables, sufficient contrast, semantic markup. |
| Privacy | Contact data is treated as personal data: provenance, retention policy, do-not-contact, deletion on request. |
| Honesty | Stubs are labelled "Not Implemented"; no mocked success paths; tests do not mock the thing under test. |

## 4. End-to-end acceptance scenario (defines "MVP done")

1. Owner registers, creates workspace "X", invites a Researcher and a Sales user.
2. Owner creates project "20 bulk fabric suppliers in Tehran" with product "Cotton fabric" and cities Tehran, Isfahan.
3. Researcher creates a campaign (keywords expanded by rules, approved by user) and starts it; the browser tab is closed.
4. The worker runs search tasks across enabled connectors; the run history shows progress and any per-connector failures with honest status.
5. Raw results are extracted into leads with phones, addresses, evidence; duplicates are collapsed; possible duplicates are queued.
6. Researcher reviews the queue, approves 20 leads → suppliers are created with provenance; rejects others with reasons.
7. Sales opens the pipeline board, calls suppliers, logs interactions, creates follow-ups, records quotes.
8. Analyst opens the price-comparison view, exports the report to Excel.
9. A Viewer can read but not edit; a user from another workspace cannot see any of it (verified by automated test against the database).
10. Worker is restarted mid-run; the campaign resumes and finishes without duplicated leads.

## 5. Assumptions

- A1: **(Decided 2026-12-21)** The product runs **locally** on the owner's machine with Docker; there is no server. A VPS deployment remains possible later (same Compose file, `prod` profile).
- A2: Most suppliers are found by Persian queries; Latin-script names exist but are secondary.
- A3: Users enter prices in Toman or Rial; the system stores Rial as the canonical integer and can display Toman.
- A4: Outbound internet access of the server is unrestricted *or* routable through a configurable HTTP proxy (see open question Q1).
- A5: A human always makes the supplier-approval decision.

## 6. Open questions that affect architecture

| # | Question | Default taken in this design | Impact if wrong |
|---|---|---|---|
| Q1 | Where does the server run? | **Resolved: locally (no server).** Outbound access is whatever the owner's network allows; provider base URLs and an optional HTTP proxy remain configurable. Consequence: scheduled work only runs while the machine and worker are on; on start the worker catches up missed schedules once (see `JOB-QUEUE.md` §6). | Low |
| Q2 | Which provider supplies Maps/Search data? | **Resolved: Apify** (Actors via the Apify API) for Google Maps and Google Search. Chosen Actor IDs are configuration, not code. Account/payment feasibility from the owner's location is still to be confirmed (spike E7-S1). | Medium |
| Q3 | Iranian local-data APIs (Neshan etc.) | Still optional spikes after Apify works. | Low |
| Q4 | Legal posture on collecting business contact data | **Owner confirmed legal position is acceptable (2026-12-21).** Technical controls stay (provenance, do-not-contact, retention). Recorded here as an owner decision, not legal advice. | Low |
| Q5 | Internal only or SaaS? | Internal/local first; multi-tenant is built regardless; billing out of scope. | Low |
| Q6 | Email availability for invitations | Invitation by copyable link; SMTP optional. | Low |

## 7. Out of scope (v1)

Payments/orders, outbound bulk messaging, mobile apps, public API, supplier-facing portal, SaaS billing, full ERP integrations, browser-extension capture (candidate for P2).
