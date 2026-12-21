# CLAUDE.md — SupplyRadar standing rules

Read this file at the start of every session. It is short on purpose; the details are in `documentation/`.

## What this project is

Supplier discovery engine + sourcing CRM for Iranian wholesalers/manufacturers. Modular monolith: Next.js 16 app + a worker process (pg-boss) on PostgreSQL 16. See `documentation/ARCHITECTURE.md`.

## Source of truth (read before coding a phase)

`documentation/ROADMAP.md` (phase scope) → `documentation/BACKLOG.md` (stories/AC) → the relevant design docs (`ARCHITECTURE`, `DATABASE`, `SECURITY`, `DISCOVERY-ENGINE`, `JOB-QUEUE`, `INTEGRATIONS`, `TECH-STACK`). If code and docs disagree, stop and reconcile: either fix the code or update the doc **and add an ADR line** in `ARCHITECTURE.md` §6. Never silently deviate.

## Working rules

1. Work on **one phase at a time**, in `ROADMAP.md` order. Do not start a phase before the previous exit criteria are verified by running commands.
2. Small vertical slices; the repo must build, pass `pnpm verify` and start with `docker compose up` after every slice.
3. TypeScript strict; no unjustified `any`; no `// @ts-ignore` without a comment explaining why.
4. Business logic in `src/modules/*/service.ts`; `src/app` and `src/components` are delivery/UI only. Respect the dependency rules in `ARCHITECTURE.md` §2.
5. Validate every input on the server with Zod; authorize with `assertCan(ctx, permission)` in the **service**, never only in UI.
6. Every tenant table: `workspace_id`, RLS enabled **and forced**, policy, composite FKs, index leading with `workspace_id`. All tenant queries go through `withWorkspace(ctx, …)`. Run the RLS CI check.
7. Multi-step writes use a transaction; never hold a transaction across a network call.
8. Sensitive mutations write `audit_events` in the same transaction.
9. Jobs must be idempotent, have timeouts, retry rules and a dedupe key (`JOB-QUEUE.md`).
10. Leads ≠ Suppliers. Discovered data enters the CRM only through the promotion service.
11. Never present data as verified/trusted without evidence. No fake credibility scores.
12. Integrations: follow `INTEGRATIONS.md` onboarding checklist. Unimplemented or unverified → UI badge **Not Implemented/Restricted/Manual only**. Never mock success.
13. Tests: unit + real-Postgres integration + few E2E. **Do not mock the database or the code under test.** External HTTP/LLM only via recorded fixtures at the HTTP boundary.
14. Dependencies: justify each in the PR/report; stay inside the budget in `TECH-STACK.md` §4; verify the latest stable version and compatibility before installing; pin versions.
15. UI strings Persian (from `src/i18n/fa.ts`), RTL via Tailwind **logical** utilities (`ms-/me-/ps-/pe-/start-/end-`), never `ml-/mr-/left-/right-` for layout. Code, identifiers, comments, docs, commit messages: English.
16. Security: SSRF-safe client for all outbound fetches, text-only rendering of scraped content, spreadsheet-formula escaping on export, secrets only via env/encrypted columns, redacted logs.
17. Do not run `git commit/push` or modify git config unless the user asks; the user manages git. Do not commit `.env` or secrets.
18. Do not claim a feature is done if only its UI exists. State clearly what is real, what is stubbed, what is untested.

## Commands (valid after Phase 0)

`pnpm dev` · `pnpm worker` · `pnpm verify` (typecheck + biome + unit) · `pnpm test:int` (needs `docker compose up -d db-test`) · `pnpm e2e` · `pnpm db:generate` · `pnpm db:migrate`

## End-of-phase report (required)

Files created/changed · architecture decisions (ADR changes) · new dependencies + reason · tests run + results (paste actual output summary) · remaining problems · `BACKLOG.md` updated · next phase.

## When unsure

Ask a short, specific question _only_ if the answer changes architecture or is irreversible; otherwise choose the safest option consistent with the docs, state the assumption in the report, and continue.
