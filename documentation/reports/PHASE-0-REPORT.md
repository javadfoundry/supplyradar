# SupplyRadar — Phase 0 (Foundation) report

Date: 2026-12-21 · Status: **COMPLETE — all exit criteria verified (2026-12-21)**

## 1. Exit criteria (ROADMAP §2, P0)

| Criterion | Result | Evidence |
|---|---|---|
| `pnpm verify` green (typecheck, lint, unit) | **Pass** | `next typegen && tsc --noEmit` (TS 7.1.2), Biome 55 files clean, Vitest unit: 7 files / 41 tests passed |
| Integration tests green | **Pass** | `pnpm test:int` against real Postgres 16 (`db-test`): 1 file / 9 tests passed |
| RLS check script passes | **Pass** | `pnpm db:migrate` (run twice, idempotent) then `pnpm db:rls-check` → "RLS check passed" on the `db` service |
| `docker compose up` serves the placeholder | **Pass** | Image built from the Dockerfile (Node 22.24.0). `docker compose up -d --wait`: db, migrate (exited 0), app and worker all healthy; `/api/health` 200, `/api/ready` 200, `/` renders `<html lang="fa" dir="rtl">`, font asset served (200, 150,696 B), app runs as non-root `node` |

Note: `pnpm verify` = typecheck + Biome + unit (per `CLAUDE.md`); integration runs via `pnpm test:int` (needs `db-test`). ROADMAP wording was aligned to this.

## 2. Files created / changed

- **Toolchain:** `package.json`, `tsconfig.json` (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `@/` alias), `biome.json`, `next.config.ts` (standalone), `vitest.config.ts` (unit + integration projects), `postcss.config.mjs`, `.gitignore`, `.gitattributes`, `.dockerignore`, `components.json`.
- **Platform (`src/platform`):** `env.ts`, `logger.ts`, `errors.ts`, `ids.ts` (UUIDv7), `context.ts` (Ctx, roles), `db.ts` (`withWorkspace`); `src/instrumentation.ts` (fail-fast env at boot).
- **Database:** `docker-compose.yml`, `docker/db/01-roles.sh`, `drizzle.config.ts`, `src/db/migrations/0000_foundation.sql`, `src/db/rls.ts` (RLS helper + CI check), `scripts/migrate.ts`, `scripts/rls-check.ts`.
- **UI:** `src/app` (layout, `(app)` shell group, error/global-error/not-found, icon, fonts incl. OFL license), `src/components/{ui,shell}`, `src/i18n/{fa,format,index}.ts`, `src/lib/utils.ts`.
- **Packaging:** `Dockerfile`, `docker/caddy/Caddyfile`, `src/worker/index.ts` (placeholder), `src/app/api/{health,ready}/route.ts`.
- **Tests:** `src/platform/*.test.ts`, `src/db/rls.test.ts`, `src/i18n/format.test.ts`, `tests/unit/rtl-logical.test.ts`, `tests/integration/tenancy.test.ts`, `tests/helpers/db.ts`.
- **Docs:** `BACKLOG.md` (E0 statuses), `ARCHITECTURE.md` (ADR 013–016), `TECH-STACK.md`, `DATABASE.md` (RLS predicate), this report; product renamed to **SupplyRadar** across docs.

## 3. Architecture decisions (ADR changes)

- **013** RLS predicate uses `nullif(current_setting('app.workspace_id', true), '')::uuid` (a reused pooled connection holds `''` after a transaction-local `set_config`; a bare `::uuid` cast would error rather than fail closed). Proven by a test.
- **014** UI font is Dastkhat Bar (variable, SIL OFL 1.1), self-hosted; shadcn used as convention with hand-kept components (no Base UI/Radix yet).
- **015** pnpm 12.26.0 pinned (docs said 10); worker/migrate bundled with esbuild into `dist/`; one image for app/worker/migrate.
- **016** TypeScript 7.1.2 adopted; TanStack Table 9.3.3 confirmed; `@types/node` pinned to 22.

## 4. Dependencies added (all exact-pinned) and why

Runtime (12): `next` 16.5.3, `react` / `react-dom` 19.3.1 (framework), `zod` 4.6.7 (validation), `pino` 10.4.0 (logging), `drizzle-orm` 0.45.4 + `pg` 8.23.1 (DB), `clsx` 2.1.1 + `tailwind-merge` 3.7.3 + `class-variance-authority` 0.7.1 (class composition / variants), `lucide-react` 1.94.0 (icons), `sonner` 2.0.8 (toasts).
Dev: `typescript` 7.1.2, `@biomejs/biome` 2.6.11, `vitest` 5.1.2, `tailwindcss` + `@tailwindcss/postcss` 4.3.5, `drizzle-kit` 0.31.11, `tsx` 4.23.16 (scripts), `esbuild` 0.28.2 (worker/migrate bundles), `@types/node` 22.20.8, `@types/pg`, `@types/react(-dom)`.
All are within the `TECH-STACK.md` §4 budget (runtime 12 of ≤ 30). A half-finished `shadcn init` added unrelated packages (`cn`, `shadcn`, Base UI, `tw-animate-css`); they were removed.

## 5. Tests run and results

- Unit: 41 passed (UUIDv7, env validation incl. no secret leakage, logger redaction, errors, Jalali/number/money formatting, RTL logical-utility scan with self-test, RLS SQL helper).
- Integration (real Postgres 16, as `wf_app`): 9 passed — roles are not superuser/BYPASSRLS, `wf_app` cannot run DDL, extensions exist, cross-workspace read/insert/update/delete blocked, fail-closed with no workspace (also on a reused connection), non-UUID workspace id rejected, RLS CI check flags a bad table and passes a good one.
- Native runtime checks: migrate bundle applied twice; worker bundle fails on bad env and heartbeats on good env; standalone app `/api/health` 200, `/api/ready` 200 with DB and 503 (no details) with DB down; app boot fails with `EnvError` on missing env; UI rendered in a browser (RTL, Persian, font loaded, sidebar on the right, 404 page).
- Spike S0 (throwaway copy): TS 7.1.2 passes typecheck, Biome, 41 tests, `next build`, `drizzle-kit check`; `tsc` 0.5 s vs 1.6 s for 6.0.3. TanStack Table 9.3.3 with manual sorting + pagination controlled from external state renders correctly (page count 3 for 5 rows / 2 per page), a wrong column key is a type error, and it type-checks under TS 6.0.3 and 7.1.2.

## 6. What is real, stubbed, untested

- **Real:** env validation, logger, errors, ids, DB roles/migrations/`withWorkspace`/RLS + CI check, UI shell and formatters, health endpoints.
- **Stubbed (labelled):** `worker` is a placeholder (heartbeat only, no queue until Phase 1b); topbar workspace/account and all nav items except Dashboard are disabled with a "coming soon" badge; no login placeholder exists yet (Phase 1).
- **Verified later the same day:** image build and `docker compose up` (see §1); worker SIGTERM graceful stop (0.8 s, exit 0, shutdown logged); `pnpm verify` inside the Node 22 build stage (26 tests — `tests/` is excluded by `.dockerignore`; the full 41 + 9 ran on the host).
- **Untested:** `caddy` profile; mobile/narrow layout; Playwright E2E (none yet).

## 7. Remaining problems / follow-ups

1. ~~Build the image and run `docker compose up`~~ — done. Note: Docker Hub returned 403 from the owner's network, so the base image `node:22-bookworm-slim` was pulled from the `docker.arvancloud.ir` mirror and re-tagged locally (a one-off, owner-approved). Anyone rebuilding from a clean cache on the same network needs the same workaround.
2. ~~Owner's `.env`~~ — done: key set by the owner; DB password aligned to compose (`app-local`) and `DATABASE_OWNER_URL` added.
3. ~~Verify on Node 22~~ — done (§5/§6). Local host is Node 26; CI/container is 22.
4. Integration tests share one test database and create/drop their own tables; before parallel suites, add the per-file template-database clone from `TECH-STACK` §3.13.
5. Dastkhat Bar is display-oriented; re-check legibility on dense tables (Phase 4) — plain `Dastkhat` is the fallback.
6. Local compose passwords are throwaway defaults for localhost only.
7. Local git commits after the first push are not pushed (owner decides).
8. Found while writing this report: pnpm 12 fails `pnpm install` with `ERR_PNPM_IGNORED_BUILDS` until esbuild's build script is approved. Fixed with `pnpm approve-builds esbuild` (writes `pnpm-workspace.yaml`) and the Dockerfile now copies that file; the Dockerfile install step itself is still unexecuted (item 1).

## 8. BACKLOG.md

E0-S1 ✔ (incl. both spikes; Node 22 untested), E0-S2 ✔, E0-S3 ✔, E0-S4 ✔, E0-S5 ✔, E0-S6 ✔.

## 9. Next phase

**Phase 1 — Auth & Workspace** (Better Auth, workspace creation/switching, `platform/authz`, tenant-isolation tests for the first real tenant tables).
