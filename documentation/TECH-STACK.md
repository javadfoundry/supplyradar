# SupplyRadar — Technology Stack Decisions

Status: Decided v0.1 · 2026-12-21

Versions below are the **latest published versions seen on the npm registry on 2026-12-21**. They are *candidates to pin*; every one must be confirmed by installing, type-checking and building during Phase 0 (E0-S1). Items marked **[verify]** have an unresolved compatibility or maturity question and have a spike in the backlog.

## 1. Selection rules

1. One deployable codebase (modular monolith); no separate backend framework; no microservices.
2. Prefer the simplest reliable tool; one tool per job.
3. Prefer boring and widely used over new — but not at the cost of RLS/security needs.
4. Everything must self-host on one VPS with Docker.
5. Each dependency must pay for itself: removing it must cost more than keeping it.
6. Isolate volatile dependencies (auth, AI, queue, ORM) behind thin internal ports so replacement is a contained change.

## 2. Summary

| Area | Decision | Version (npm, 2026-12-21) |
|---|---|---|
| Runtime | Node.js 22 LTS | 22.x (≥ 22.12 required by pg-boss) |
| Language | TypeScript strict | **7.1.2** (spike S0 passed; ADR 016) |
| Full-stack framework | Next.js (App Router, Server Actions, Route Handlers), `output: "standalone"` | 16.5.x |
| UI | React 19, Tailwind CSS 4, shadcn/ui components (copied into repo), lucide-react | 19.3.x / 4.3.x |
| Database | PostgreSQL 16 (+ `pg_trgm`, `citext`) | 16.x |
| DB access | Drizzle ORM + drizzle-kit (SQL migrations), `pg` driver | drizzle-orm 0.45.x (1.0 still beta) |
| Auth | Better Auth (+ organization plugin for workspaces/membership) | 1.7.x |
| Authorization | In-house static RBAC (`can()`), plus Postgres RLS | — |
| Job queue | pg-boss on the same Postgres | 12.x (Node ≥ 22.12, PG ≥ 13) |
| Validation | Zod (shared by server, forms, env, LLM output) | 4.x |
| Forms | react-hook-form + `@hookform/resolvers`; `useActionState` for trivial forms | 7.x |
| Data tables | TanStack Table (headless), server-side paging/sort/filter in URL | **9.3.3** confirmed (ADR 016); add when the first list screen lands |
| Kanban | @dnd-kit | core 6.x |
| Charts | Recharts (via shadcn chart wrapper) | 3.x |
| Excel / CSV | exceljs (xlsx, streaming) · csv-parse / csv-stringify (csv) | 4.4.x |
| HTML parsing | rule-based for now (`cheerio` deferred); `node:http`/`node:https` behind an SSRF guard (ADR 034) | — |
| Phone normalization | libphonenumber-js | 1.13.x |
| Logging | pino (JSON to stdout) | 10.x |
| Testing | Vitest (unit+integration, real Postgres) · Playwright (few E2E) | 5.x / 1.66.x |
| Lint/format | Biome + `tsc --noEmit` | 2.6.x |
| AI integration | Own `LLMProvider` port; OpenAI-compatible + Anthropic adapters over `fetch` | no SDK |
| i18n | Typed Persian dictionary + `Intl` (no i18n library in v1) | — |
| Packaging | pnpm 12 (single package, not a monorepo) — see ADR 015 | 12.26.0 |
| Deployment | Docker multi-stage image; Compose: `app`, `worker`, `db`, `caddy`, `backup` | — |

## 3. Decisions with alternatives

### 3.1 Framework — Next.js 16 (App Router)

| Option | Pros | Cons |
|---|---|---|
| **Next.js** ✅ | Full-stack in one project, Server Actions + Route Handlers, largest ecosystem (shadcn, Better Auth, Drizzle docs), `standalone` Docker output, strong fit with React/TS skills of the team | Fast-moving; RSC caching semantics can surprise; some features optimized for Vercel |
| TanStack Start / React Router v7 | Lighter mental model | Smaller ecosystem for this stack; less proven in production |
| SvelteKit / Nuxt | Excellent DX | Different language ecosystem for team; fewer admin-UI building blocks |
| NestJS + React SPA | Strong structure | Violates "no separate backend framework"; two deployables |

Mitigations: keep business logic in plain TS modules (`src/modules/*`) so Next is only the delivery layer; no reliance on Next caching for correctness; run `output: "standalone"`; pin minor versions.
Maintenance cost: medium (framework upgrades 1–2×/year). Fit: high.

### 3.2 Runtime — Node.js 22 LTS
Bun/Deno rejected: compatibility risk with Next, pg-boss and native deps for no needed benefit. Node 24 LTS is a later, low-risk upgrade.

### 3.3 Database — PostgreSQL 16
One datastore for relational data, full-text search, fuzzy matching (`pg_trgm`), job queue, rate-limit buckets and audit log. Row-Level Security gives database-level tenant isolation. Rejected: MongoDB (weak relational integrity for CRM), SQLite (no RLS, concurrent worker writes), separate Elasticsearch/Meilisearch (extra service; Postgres FTS + trigram is enough up to ~10⁶ rows; revisit if Persian relevance ranking proves poor). `pgvector` is **deferred**: add only if semantic matching proves necessary.
Maintenance cost: low–medium (backups, upgrades). IDs: UUIDv7 generated in app (index locality, no dependency; ~20 lines).

### 3.4 ORM — Drizzle

| Option | Pros | Cons |
|---|---|---|
| **Drizzle** ✅ | SQL-close, type-safe, no engine binary, schema-declared RLS policies (`pgPolicy`), plain SQL migrations reviewable in PRs, fast cold start | Pre-1.0 (0.45.x) → pin exact version; fewer guardrails; relational query API still evolving |
| Prisma | Mature DX, big community | Engine/generator weight; RLS needs raw SQL / client extensions; heavier runtime |
| Kysely | Excellent query builder | No schema/migration tooling → more glue |
| Raw `pg` + SQL files | Max control | Loses type safety for most queries |

Rules: schema in `src/db/schema/*.ts`; migrations generated by drizzle-kit and **hand-reviewed**; RLS policies and extensions in hand-written SQL migrations where drizzle-kit cannot express them; complex reads may use `sql` templates but still via Drizzle.

### 3.5 Authentication — Better Auth

| Option | Pros | Cons |
|---|---|---|
| **Better Auth** ✅ | Self-hosted, TypeScript-first, Drizzle adapter, **organization plugin** (members, invitations, roles) maps to Workspaces, sessions in our DB, no per-user fees | Young and fast-moving → pin & integration-test; plugin APIs may shift |
| Auth.js (NextAuth) | Mature | Organizations/RBAC not built in; session/DB model less ergonomic |
| Clerk/WorkOS/Auth0 | Polished | SaaS, not self-hosted, cost, reachability from Iran uncertain |
| Lucia | — | Deprecated as a library |
| Custom | Full control | Security liability; more code to own |

Boundary: all auth access goes through `src/platform/auth` (`getSession()`, `requireUser()`, etc.). **Workspace = Better Auth organization.** Better Auth owns users/sessions/memberships/invitations; **our code owns the permission matrix** (not Better Auth's AC) so authorization stays one concept.
v1 methods: email + password; invitation links. Email verification and SMTP are optional adapters (reachability varies). Phone-OTP via an SMS-gateway port is P2.

### 3.6 Authorization — static RBAC + RLS
Six roles, ~40 permissions: a plain `Record<Role, Permission[]>` and `can(ctx, permission)` is clearer than CASL/Casbin. Record-level rules are few (e.g. "Sales can edit only assigned suppliers" is **not** required in v1). RLS enforces *tenant* isolation; the service layer enforces *role* permissions. See `SECURITY.md`.

### 3.7 Job queue — pg-boss

| Option | Pros | Cons |
|---|---|---|
| **pg-boss** ✅ | Uses existing Postgres (no Redis), `SKIP LOCKED`, retries with backoff, delayed jobs, cron schedules, singleton/dedupe keys, dead-letter queues, priority, active maintenance | DB load grows with throughput (fine for our tens of jobs/s); queue tables not tenant-scoped (we add our own `job_runs`) |
| BullMQ + Redis | Very popular, rich UI ecosystem | Extra stateful service to run/back up; no transactional enqueue with business data |
| Graphile Worker | Postgres-based, good | Smaller feature set for rate limiting/dedupe/DLQ; less TS ergonomics |
| Inngest / Trigger.dev | Great DX | Heavy, hosted or heavy self-host; against low-ops goal |
| `cron` + own table | Zero deps | Reinvents retries, locking, DLQ |

Fit with Node 22.12+ requirement: matches our runtime. **[verify]** in spike: transactional enqueue (job created in the same DB transaction as business writes), exact cron/rate-limit options in v12.

### 3.8 Validation — Zod 4
One schema language for server actions, forms, env, connector outputs and **LLM structured output**. Alternatives (Valibot, ArkType) are fine but offer no benefit that justifies a second ecosystem here.

### 3.9 UI system — Tailwind 4 + shadcn/ui

| Option | Pros | Cons |
|---|---|---|
| **Tailwind + shadcn/ui** ✅ | Components are copied into the repo (we own them), tiny runtime, accessible primitives, CSS logical properties for RTL, huge ecosystem | RTL needs care per component (use `ms-/me-/ps-/pe-/start/end`, never `ml-/mr-`); we maintain component code |
| MUI | Complete | Heavy; RTL needs emotion plugin setup; look is opinionated |
| Mantine | Good RTL | Another full design system to learn/upgrade |
| Ant Design | RTL + Jalali ecosystem exists | Large bundle, opinionated styles |

Font: **Dastkhat Bar** variable (SIL OFL 1.1, from github.com/dastyar-io/dastkhat-font) self-hosted via `next/font/local` — see ADR 014 (replaces the original Vazirmatn plan). Dates: store UTC; display Jalali with `Intl.DateTimeFormat("fa-IR-u-ca-persian")`. A Jalali date *picker* is needed (due dates) — **[verify]** whether `react-day-picker`'s Persian calendar support is adequate; fallback is a small in-house picker.

### 3.10 Forms, tables, board, charts
- **react-hook-form + Zod resolver** for multi-field/array forms (suppliers with many contact points); native `<form action>` + `useActionState` for simple forms.
- **TanStack Table** headless for column definitions; **state lives in URL search params** (shareable, server-rendered); data is paged on the server. No client-side bulk data.
- **@dnd-kit** for Kanban with optimistic update and keyboard support.
- **Recharts** for dashboard charts; every chart is fed by SQL aggregates.
- **TanStack Query** is *not* adopted initially; polling for job progress uses a small client hook + route handler. Revisit if client caching needs grow.

### 3.11 Excel / CSV
- `archiver` 7.0.1: the zip of the workspace export (already a dependency of `exceljs`).
- `exceljs`: streaming reader and writer (memory-safe for large files), MIT, maintained enough for our needs.
- Rejected: the `xlsx` (SheetJS) package from npm — the public npm build is stale (0.18.5) with published security advisories; its maintained build is distributed outside npm.
- CSV via `csv-parse`/`csv-stringify` (streaming, strict, handles BOM and Persian encodings; we detect and convert Windows-1256 when needed).
- Import architecture: upload → store file → background job parses in streaming mode into `import_rows` staging (JSONB) → validate with Zod → duplicate check → user reviews summary → commit in batched transactions. Export: streaming writer with formula-injection escaping.

### 3.12 Logging & monitoring
`pino` JSON logs to stdout (Docker log driver handles rotation) with request/job correlation ids and PII redaction; `/api/health` (liveness) and `/api/ready` (DB + queue); job health from `job_runs`; optional Sentry-compatible error reporting behind an env flag. OpenTelemetry/Prometheus deferred. An external uptime check is a deployment-doc item.

### 3.13 Testing
- **Vitest** for unit and integration tests; integration tests run against a **real PostgreSQL 16 container** (compose `db-test`), using a template database cloned per test file. No mocking of the database or of business logic under test.
- **Playwright** for ~10 critical E2E flows (auth, create project, import, review/promotion, pipeline move, RLS isolation).
- External services (LLM, web) are replaced by **recorded fixtures** at the HTTP boundary — never by stubs that return success regardless of input. Connectors have contract tests against saved real responses.
- AI evaluation: a small golden dataset (Persian extraction/dedupe cases) with precision/recall thresholds in CI for prompt changes.

### 3.14 Lint/format
Biome (single tool) + `tsc --noEmit` in `pnpm verify`. Trade-off vs ESLint+Prettier: fewer dependencies and faster, but fewer Next/React-specific lint rules → covered by TypeScript strictness and tests. Next 16 no longer ships `next lint`.

### 3.15 AI integration
Own port (`src/modules/ai/ports.ts`): `generateStructured({ schema, messages, model, budget })`. Adapters: **OpenAI-compatible HTTP** (works with OpenAI, OpenRouter, and self-hosted vLLM/Ollama or local-region providers) and **Anthropic**. No vendor SDK or Vercel AI SDK initially: our surface is two calls (chat + JSON-schema output), SDK churn is high, and a thin adapter keeps provider-swapping trivial. Prompts are versioned files; all calls are logged and budgeted. See `DISCOVERY-ENGINE.md` §AI.

### 3.16 Deployment
**Decision (2026-12-21): local-first.** Default `docker compose up` runs `db`, `migrate`, `app`, `worker` on the owner's machine (`http://localhost:3000`, no TLS needed; browsers treat localhost as a secure context for `Secure` cookies). The `caddy` and remote-backup services exist only under a `prod` profile for a future VPS.

Multi-stage Dockerfile → one image used for both `app` (`node server.js`) and `worker` (`node dist/worker.js`); Compose adds `db` (postgres:16 with volume), `caddy` (automatic TLS, simple config) and `backup` (nightly `pg_dump`, retention, optional upload via rclone). Migrations run as a one-shot `migrate` service using the schema-owner role; the app uses a restricted role. Rejected: Kubernetes, PaaS-only designs.
Baseline VPS: 2 vCPU / 4 GB RAM / 40 GB SSD.

### 3.17 Other small decisions
| Topic | Decision |
|---|---|
| Config | `src/platform/env.ts`: Zod-validated env, fail fast at boot |
| Secrets at rest | AES-256-GCM, key from `APP_ENCRYPTION_KEY`, key-id prefix for rotation |
| Auth rate limiting | Postgres-based token bucket (no Redis) |
| Files | `StoragePort` with local-disk adapter now; S3-compatible later |
| Email | `MailPort`; SMTP adapter optional; invitations work via copied link |
| Search | Postgres FTS (`simple` config on pre-normalized Persian text) + `pg_trgm` for fuzzy |
| Robots | `robots-parser` for robots.txt evaluation |
| Browser automation | **Not in v1** (Playwright/Chromium would double image size and ops cost). Revisit only for a connector that has no other compliant path. |
| API style | Server Actions + typed service layer; Route Handlers only for uploads/downloads/health/webhooks. No tRPC/GraphQL in v1. A public REST API later reuses the same Zod contracts. |

## 4. Runtime dependency budget (target ≤ 30)

`next`, `react`, `react-dom`, `zod`, `drizzle-orm`, `pg`, `better-auth`, `pg-boss`, `pino`, `exceljs`, `csv-parse`, `csv-stringify`, `cheerio`, `libphonenumber-js`, `robots-parser`, `react-hook-form`, `@hookform/resolvers`, `@tanstack/react-table`, `@dnd-kit/core` (+ `sortable`), `recharts`, `lucide-react`, `class-variance-authority`, `clsx`, `tailwind-merge`, `sonner` (toasts), Radix/Base UI primitives (via shadcn, only when a component needs one), `date`/Jalali picker (TBD).
Dev: `typescript`, `drizzle-kit`, `vitest`, `@playwright/test`, `@biomejs/biome`, `tailwindcss`, `@types/*`, `tsx`.
Any addition requires a one-line justification in the PR and an update to this section.

## 5. Risks of the stack and responses

| Risk | Response |
|---|---|
| Better Auth API churn | Pin; isolate in `platform/auth`; integration tests on register/login/invite/role flows |
| Drizzle pre-1.0 breaking changes | Pin exact; migrations are plain SQL; upgrade deliberately |
| Next major upgrades | Keep logic out of framework; upgrade on a branch with full test run |
| TypeScript 7 (native compiler) ecosystem readiness | Start on 6.x; trial 7.x in a spike once Next/Vitest/Drizzle/Biome confirm support |
| pg-boss load on Postgres | Separate schema, maintenance configured, monitored queue depth; can move to dedicated DB if needed |
| TanStack Table 9 maturity | Verify at scaffold; fall back to 8.x |
