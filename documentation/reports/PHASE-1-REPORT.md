# SupplyRadar — Phase 1 (Auth & Workspace) report

Date: 2026-12-23 · Status: **exit criteria met**

## 1. Exit criteria

| Criterion | Result | Evidence |
|---|---|---|
| Registration → workspace creation E2E | **Pass** | `pnpm e2e` (Edge, production build on `db-test`): 1 passed. Same spec against the Docker stack (`E2E_BASE_URL`): 1 passed |
| Cross-tenant suite passes for all tables so far | **Pass** | `workspace_settings`, `pipeline_stages`: read/insert/update/delete across workspaces blocked as `wf_app`; a test fails if a new `workspace_id` table is not listed |

## 2. What was built

- **Schema** (`src/db/schema`, migration `0001_auth_and_workspace`): Better Auth tables with UUIDv7 ids, `rate_limit_buckets`, `workspace_settings` and `pipeline_stages` (forced RLS).
- **Auth** (`src/platform/auth`): email + password (min 10), 7-day sliding session, httpOnly / SameSite=Lax / Secure (production) cookies, generic sign-in error, token-bucket limits per IP and per account, `requireViewer()` builds `ctx` and re-reads membership each request.
- **AuthZ** (`src/platform/authz.ts`): matrix + `can` / `assertCan`; a test compares it cell by cell with `SECURITY.md` §3.2.
- **Workspaces** (`src/modules/workspace`): atomic creation with owner, settings and six default stages; switching limited to memberships.
- **UI**: login, register, onboarding, workspace switcher, logout.
- **Changes**: `WF_DB_PORT` for the compose database port.

## 3. Decisions

ADR 017 (no public auth route, own rate limiter, atomic workspace creation), ADR 018 (session secret derived from `APP_ENCRYPTION_KEY`). `SECURITY.md`: the Sales cell of `follow_up:update` now uses `○` (own records), matching its own legend.

## 4. New dependencies

`better-auth` 1.7.31 (auth and organization plugin; in the `TECH-STACK.md` budget) · dev: `@playwright/test` 1.66.1 (E2E).

## 5. Tests

- `pnpm verify`: typecheck, Biome, unit 8 files / 51 tests passed.
- `pnpm test:int`: 2 files / 22 tests passed (real Postgres 16, real Better Auth).
- `pnpm e2e`: 1 passed.

## 6. Not done / limits

- **No audit events** for sign-up, sign-in or workspace creation: the audit table and writer are Phase 2 (its completeness test covers Phase 1 actions).
- No invitations or member management (Phase 2); only the owner role occurs in practice. `assertCan` has no caller yet.
- Sign-up with an existing email fails with a generic message, but the failure itself can reveal that the address is registered (rate limited). Closing this needs email verification.
- No absolute session timeout, "sign out everywhere", password reset or 2FA.
- Client IP comes from `x-forwarded-for`, which can be spoofed without a trusted proxy; the per-account bucket still applies.
- Old rate-limit buckets are never purged (add to maintenance jobs, Phase 8).
- The module dependency rules of `ARCHITECTURE.md` §2 are still not enforced by a tool (open since Phase 0).
- Workspace switching and the forms were checked at desktop width only.

## 7. Next phase

**Phase 1b — Queue runtime** (pg-boss, `job_runs`, real worker and heartbeat).
