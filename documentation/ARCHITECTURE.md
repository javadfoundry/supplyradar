# SupplyRadar — Architecture

Status: Decided v0.1 · 2026-12-21

## 1. Architectural style

**Modular monolith**, one TypeScript codebase, two processes from one image:

- `app` — Next.js server: UI (RSC), Server Actions, Route Handlers.
- `worker` — Node process: pg-boss workers (discovery, import/export, scheduling, notifications, maintenance).

Both talk to one PostgreSQL. No Redis, no message broker, no separate services.

```mermaid
flowchart LR
  U[Browser<br/>Persian RTL UI] -->|HTTPS| C[Caddy]
  C --> A[app<br/>Next.js]
  A -->|SQL via wf_app role + RLS| D[(PostgreSQL 16)]
  A -->|enqueue| D
  W[worker<br/>pg-boss handlers] -->|SQL via wf_app role + RLS| D
  W -->|fetch| X1[Company websites]
  W -->|HTTP| X2[Search providers]
  W -->|HTTP| X3[LLM providers]
  W -->|HTTP| X4[Notification bots]
  A --- F[(File volume<br/>uploads, exports)]
  W --- F
  B[backup job] -->|pg_dump| D
```

## 2. Layering and module boundaries

```
src/
  app/                    # Next.js delivery layer ONLY (routes, layouts, server actions, route handlers)
  components/             # UI components (shadcn-based, RTL-safe) – no business logic
  modules/                # Business modules; each owns schema slice, services, contracts
    workspace/            # workspaces, members, invitations, settings
    projects/             # projects, project products, criteria
    catalog/              # categories, products
    suppliers/            # suppliers, contact points, addresses, offerings, notes, ratings
    pipeline/             # stages, supplier↔project placement, moves
    interactions/         # calls/messages, follow-ups
    quotes/               # quotes, comparison queries
    discovery/            # campaigns, runs, query planner, tasks, raw results, leads, review, promotion
    connectors/           # Connector interface, registry, policies, one folder per connector
    extraction/           # deterministic parsers + AI extraction orchestration
    dedupe/               # normalization keys, blocking, scoring, merge
    ai/                   # LLMProvider port, adapters, prompts, evals, ai_runs
    io/                   # import/export engines, templates, reports
    jobs/                 # queue facade, job_runs, rate limiter, schedules
    notifications/        # in-app, bot adapters
    audit/                # audit log writer/reader
    analytics/            # dashboard & report queries
  platform/               # cross-cutting: env, db (withWorkspace), auth, authz, logger, crypto, errors, storage, mail, ids, http (SSRF-safe client)
  db/                     # drizzle schema, migrations (SQL), seed
  worker/                 # worker entrypoint, handler registration
  i18n/                   # fa dictionary, formatters (Jalali, numbers)
tests/                    # integration + e2e
documentation/
```

### Dependency rules (enforced by a lint/import check in CI)

```
app, worker ──▶ modules/*/service ──▶ platform, db
modules/* may depend on other modules only via their public `index.ts`
modules/* never import from app/ or components/
components/ never import from modules/*/service (use server actions / props)
platform/ never imports from modules/
```

Each module exposes: `contract.ts` (Zod input/output schemas + types — the module's API contract), `service.ts` (use cases), `queries.ts` (read models), `index.ts` (public surface). Server Actions and Route Handlers are thin adapters: parse input with the contract → build `ctx` → call service → map errors.

## 3. Request lifecycle & the security context

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Server Action
  participant S as Service
  participant P as platform/db withWorkspace
  participant D as Postgres
  B->>A: form submit
  A->>A: auth session → user, active workspace, role
  A->>A: Zod parse (server-side)
  A->>S: service(ctx, input)
  S->>S: can(ctx, "supplier:update") else Forbidden
  S->>P: withWorkspace(ctx, tx => ...)
  P->>D: BEGIN; set_config('app.workspace_id', ..., true)
  S->>D: queries (RLS enforces workspace_id)
  S->>D: audit_events insert (same tx)
  P->>D: COMMIT
  S-->>A: result | DomainError
  A-->>B: UI state
```

`ctx = { userId, workspaceId, role, requestId, source: "ui" | "worker" | "system" }`. No service accepts a bare `workspaceId` parameter from user input; it always comes from `ctx` (derived from session membership).

## 4. Multi-tenancy

- Every tenant table has `workspace_id uuid not null`, an index leading with it, and composite unique constraints include it (e.g. `unique (workspace_id, normalized_key)`).
- **RLS enabled and forced** on every tenant table; policy: `workspace_id = current_setting('app.workspace_id', true)::uuid`.
- Two DB roles: `wf_owner` (migrations only, owns tables) and `wf_app` (runtime; **no** `BYPASSRLS`, not owner). A third narrow `wf_system` role (or `SECURITY DEFINER` functions) is used only for cross-tenant maintenance such as "find workspaces with due scheduled campaigns".
- Foreign keys that cross entities include `workspace_id` in composite FKs where practical to prevent cross-tenant references (e.g. `(workspace_id, supplier_id)` → `suppliers (workspace_id, id)`).
- Worker jobs carry `workspaceId` in the payload; handlers must open `withWorkspace`.
- Tests: an integration test suite attempts cross-tenant reads/writes through the **app role** and must fail at the database level, independent of service checks.

Details: `DATABASE.md`, `SECURITY.md`.

## 5. Discovery pipeline (data flow)

```mermaid
flowchart TD
  C[Campaign + run] --> P[Query planner<br/>keywords × geo × source]
  P --> T[search_tasks]
  T --> Q1{{queue: discovery.search}}
  Q1 --> CN[Connector.search / fetch<br/>policy-gated + rate-limited]
  CN --> R[(raw_results<br/>immutable + provenance)]
  R --> Q2{{queue: extract.lead}}
  Q2 --> E[Deterministic parsers<br/>→ AI extraction w/ evidence]
  E --> N[Normalize<br/>text, phones, urls, cities]
  N --> Q3{{queue: dedupe.resolve}}
  Q3 --> M{Match?}
  M -->|exact key| ML[Attach evidence to existing lead / supplier]
  M -->|possible| DQ[(duplicate candidates queue)]
  M -->|none| L[(leads: new)]
  L --> S[Quality signals]
  S --> RV[Review queue]
  RV -->|approve| PR[Promotion tx] --> SUP[(suppliers + provenance)]
  RV -->|reject| RJ[(rejected, reason)]
```

Each arrow that is a queue boundary is a separate retryable, idempotent job. See `DISCOVERY-ENGINE.md`, `JOB-QUEUE.md`.

## 6. Key design decisions (ADR summary)

| ADR | Decision | Why | Consequence |
|---|---|---|---|
| 001 | Modular monolith in Next.js, worker as second process of same image | Low ops, one codebase, shared types | Must enforce module boundaries by tooling |
| 002 | PostgreSQL as the only datastore (data, queue, rate limit, audit) | Fewest moving parts; transactional consistency | Watch queue load; can split DB later |
| 003 | Tenant isolation via service `ctx` **and** RLS | Defense in depth against the most damaging bug class | Slightly more complex DB access (`withWorkspace`) |
| 004 | Leads and Suppliers are separate tables; promotion is explicit | Prevents unvalidated data polluting the CRM | Promotion logic and provenance copying must be solid |
| 005 | Raw results immutable; derived data recomputable | Reprocess when extraction improves | Storage growth → retention job |
| 006 | Connector policy metadata is mandatory and surfaced in UI | Compliance and honesty | Connectors cannot be added without a policy record |
| 007 | AI behind a port; schema-validated; evidence-required | Replaceable providers; trustworthy output | Needs eval dataset and cost/budget tracking |
| 008 | Server Actions + service layer instead of tRPC/GraphQL | Fewer dependencies | External API later needs Route Handlers reusing contracts |
| 009 | Workspace = Better Auth organization; authorization matrix is ours | One identity system, one permission model | Coupled to plugin tables; isolated in `platform/auth` |
| 010 | Rial as canonical money unit (integer); Toman is display | Avoid rounding and ambiguity | UI toggle and clear labelling |
| 011 | Job history in our own `job_runs` (tenant-scoped) in addition to pg-boss tables | Users must see their own jobs; pg-boss tables aren't tenant-scoped | Keep both in sync via worker wrapper |
| 012 | No browser automation in v1 | Image size, ops cost, ToS risk | Some JS-only sites unsupported; manual capture covers gaps |
| 013 | RLS policy reads `nullif(current_setting('app.workspace_id', true), '')::uuid` | After a transaction-local `set_config`, a pooled connection keeps `''` (not NULL) and a bare `::uuid` cast would raise instead of failing closed | Use the `enableTenantRls()` helper; never hand-write the predicate |
| 014 | UI font is **Dastkhat Bar** (variable, SIL OFL 1.1, self-hosted via `next/font/local`) instead of Vazirmatn; shadcn/ui is used as a convention (`components.json`, `rtl: true`) with hand-kept components, no Base UI/Radix until a component needs it | Owner's choice of font (Dastkhat derives from Vazirmatn); fewer dependencies | License file ships next to the font; Bar variant is display-oriented, so revisit legibility for dense tables (alternative builds `Dastkhat`/`Mono` exist) |
| 015 | Package manager pinned to pnpm 12.26.0 (`packageManager` field, Dockerfile) instead of pnpm 10; worker and migrate are bundled with esbuild into `dist/` and run by the same image as the app | pnpm 12 is what the owner's machine and lockfile use; bundling avoids shipping a full `node_modules` for the worker | Reproduce the lockfile with the same pnpm major; esbuild added as a dev dependency |
| 016 | TypeScript **7.1.2** (native compiler) adopted; TanStack Table **9.3.3** confirmed (no v8 fallback); `@types/node` pinned to 22 | Spike S0: typecheck, Biome, Vitest, `next build`, `drizzle-kit check` all pass on TS 7; Table 9 sorting/pagination (manual, state-controlled) type-checks and renders under TS 6.0.3 and 7.1.2 | Keep `next typegen` before `tsc`; re-run the spike if Next/Drizzle majors change; Table 9 requires stable module-scope `features`/`columns` |
| 017 | No public `/api/auth` HTTP route: sign-in/up/out and workspace switching are server actions calling Better Auth server-side; rate limiting is our own Postgres token bucket (per IP and per account). Workspace creation is our service (organization, owner, settings, stages in one transaction), not the plugin endpoint | Better Auth's limiter only covers its HTTP handler; an exposed handler would bypass ours; the plugin's create is not atomic with our rows | Any future client-side auth SDK or API client needs the route added together with limiting |
| 018 | Session signing secret is derived from `APP_ENCRYPTION_KEY` with HKDF (domain-separated) | One secret to manage | Rotating the key signs everyone out |
| 019 | Jobs are enqueued inside the business transaction; queue schema and queues are created by `migrate` (owner), never at runtime | pg-boss 12 supports a Drizzle transaction adapter, which removes the "committed but not queued" gap; `wf_app` stays DDL-free | A new queue needs a `migrate` run before the worker or app can use it |
| 020 | Invitations are our own single-use link tokens (32 random bytes, only the SHA-256 stored, 7 days, accepted under row lock), not the Better Auth plugin's flow | The plugin's flow is bound to an email address and there is no mail delivery; its invitation id is not a secret. Anyone holding a link can use it once, so links are shown once and are revocable | No email delivery or address check; a proxy that logs URL paths would record tokens |
| 021 | Sign-up / sign-in / sign-out go to a global `auth_events` table, not `audit_events` | They have no workspace; `audit_events` is tenant-scoped under forced RLS | No viewer or retention for `auth_events` yet |
| 022 | Workspace settings are Owner-only | SECURITY.md role summary said Admins manage settings, the permission matrix did not; the matrix (stricter) wins and the summary was corrected | Admins can read settings but not change them |
| 023 | Categories and products have no permissions of their own: reading needs `project:read`, writing `project:update` | The SECURITY.md matrix has no catalog rows and the catalog exists to serve projects | Sales, analyst and viewer cannot edit the catalog |
| 024 | City reference data ships as a SQL seed migration generated from a pinned MIT dataset | Deterministic, no network or seed step at deploy | Updating the data means a new migration |
| 025 | Supplier search is `like` over a normalized `search_text` with a `word_similarity` fallback, not `tsvector`; the fallback runs only when exact words match nothing | Persian has no Postgres stemmer; under RLS the trigram index cannot serve `like` (not leakproof), so each strategy scans the workspace and only the needed one may run. 100k rows: p95 under 350 ms locally | Scan cost grows linearly; a much larger workspace needs a dedicated search path |
| 026 | Merge moves the loser's rows to the winner and archives the loser; what cannot exist twice (same contact, second rating by one person, second place on one board and its stage history) survives only in the append-only `supplier_merges` snapshot | Keeps unique constraints and append-only history intact | A merge cannot be undone from the UI |
| 027 | Notes hang off suppliers (`supplier_id`), not a polymorphic `entity_type/entity_id`; quotes reference project and supplier rather than `project_suppliers` | Real composite foreign keys; quotes outlive removal from the board | Notes on other entities need their own column later |
| 028 | Exports are built in the request: written to a temporary file, audited, streamed, deleted. No `export.generate` job or `export_jobs` table | A list export is bounded and fast enough; nothing to store, expire or poll | A very large export holds one request open; move to a job if that hurts |
| 029 | Upload and download use route handlers with their own same-origin check | Server actions cap bodies at 1 MB and cannot return attachments | Each new mutating route must repeat the check |
| 030 | Import rows stay in `import_rows` until committed; duplicates are matched by exact contact key, then exact normalized name | Nothing unconfirmed enters the CRM; trigram matching per row is too slow at 100k rows | Imports do not warn about merely similar names |
| 031 | One `discovery.run` job plans, searches and ingests, instead of the plan/search/extract/dedupe/score queues | Each step is already resumable from task status and the raw-result uniqueness; fewer moving parts | One run is processed serially; split the queues when a slow source makes that matter |
| 032 | Extraction and resolution run in the transaction that stores the raw result, serialized per workspace by an advisory lock | Two copies of one business cannot both become leads; re-running never half-applies | Ingestion does not parallelize within a workspace |
| 033 | The source URL is kept as provenance but not read as a claim about the business | A listing site or channel address would mark every post on it as the same business | A lead captured with a profile link needs the handle in the text too |
| 034 | Outbound page reads use one client on `node:http`/`node:https` that validates the address inside the socket's own DNS lookup, without connection pooling | The address that is checked is the one connected to; no extra dependency, and no `cheerio` while extraction is rule-based | An outbound proxy is required, or DOM-level extraction is needed |
| 035 | Company websites are read only by the worker (`discovery.site` job, one row in `site_fetches` per request); off switches are `CONNECTORS_DISABLED`, `SITE_DENY_LIST` and per-workspace `connector_configs` | The web process never fetches; refusals are visible to the person who asked | A synchronous preview is needed |

## 7. Cross-cutting concerns

### 7.1 Error handling
- Domain errors are typed (`NotFound`, `Forbidden`, `Conflict`, `ValidationFailed`, `ConnectorBlocked`, `RateLimited`, `ExternalFailure`) in `platform/errors`.
- Server Actions return a discriminated result `{ ok: true, data } | { ok: false, error }`; the UI renders Persian messages from an error-code dictionary. Unexpected exceptions are logged with request id and shown as a generic message.
- Worker: throw `RetryableError` / `PermanentError`; wrapper maps to pg-boss retry/fail and records in `job_runs`.

### 7.2 Transactions
Multi-step writes (promotion, merge, import commit batch, pipeline move + audit) run in a single `withWorkspace` transaction. Jobs that call external services never hold a transaction open across the network call.

### 7.3 Idempotency
Jobs use deterministic singleton keys (e.g. `fetch:{taskId}`), and writes use unique constraints + `ON CONFLICT` so a retried job cannot duplicate leads/raw results.

### 7.4 Configuration
Env parsed by Zod at boot; `.env.example` is the contract. Per-workspace settings (enabled connectors, AI toggle/budget, currency display) live in `workspace_settings`.

### 7.5 Observability
`requestId` / `jobId` in every log line; `job_runs` and `ai_runs` tables are the operational source of truth shown in an admin "System health" page.

### 7.6 Persian/RTL specifics
- `<html lang="fa" dir="rtl">`; Tailwind logical utilities only; icons that imply direction are mirrored.
- Numbers: store as numbers, render via `Intl.NumberFormat("fa-IR")`; user input accepts Persian/Arabic/Latin digits (normalized on the server).
- Text normalization (`platform/text`): unify `ي→ی`, `ك→ک`, remove tatweel and diacritics, normalize ZWNJ/spaces, convert digits — applied to search keys and dedupe keys, **never** to the user-visible original.
- Dates: UTC in DB; Jalali display; week starts Saturday.
- Data tables and Kanban tested in RTL (drag direction, sticky columns).

### 7.7 Files
Uploaded imports and generated exports live under a storage prefix `workspaces/{id}/…` via `StoragePort`; access only through authenticated Route Handlers that check workspace membership; time-limited retention job.

## 8. Deployment topology

```
VPS (2 vCPU / 4 GB)
 ├─ caddy        :80/:443  → app:3000
 ├─ app          next standalone, env, volume /data/files
 ├─ worker       same image, command `node dist/worker.js`
 ├─ db           postgres:16, volume /var/lib/postgresql/data, roles wf_owner / wf_app / wf_system
 ├─ migrate      one-shot job on deploy (wf_owner)
 └─ backup       cron: pg_dump → /backups (retention) → optional remote
```

Rolling restarts are not required; deploy = build image → run `migrate` → restart `app` and `worker`. Jobs are durable across restarts (see `JOB-QUEUE.md`).

## 9. Testing architecture

| Layer | Tool | What is real |
|---|---|---|
| Unit | Vitest | pure functions: normalization, phone parsing, scoring, planner |
| Integration | Vitest + real PG16 | services, RLS, queue handlers, import pipeline |
| Contract | Vitest + recorded HTTP fixtures | connectors, LLM adapters |
| E2E | Playwright | login → project → import → review → CRM → export |
| Security | Vitest | cross-tenant attempts via `wf_app`; SSRF guard; upload validation |
| AI eval | Vitest (offline dataset) | extraction/dedupe precision-recall thresholds |

## 10. Evolution paths (not now)
Dedicated search engine; Redis/BullMQ if throughput demands; separate worker hosts; object storage; public API; SSO; billing. Ports (`StoragePort`, `MailPort`, `LLMProvider`, `SearchProvider`, `Connector`) exist so these are additions, not rewrites.
