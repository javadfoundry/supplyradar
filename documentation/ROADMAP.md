# SupplyRadar — Roadmap

Status: Plan v0.1 · 2026-12-21 · Effort: S ≈ 1–2 days · M ≈ 3–5 days · L ≈ 1–2 weeks (single developer, with AI assistance)

## 1. Order of work and one deliberate deviation

The 12 phases follow the requested order, with **one change**: the *minimal job-queue runtime* (queue facade, `job_runs`, worker process, health) is pulled forward into **Phase 1b**, because imports (Phase 5), discovery (Phase 6) and connectors (Phase 7) all require background execution. Phase 8 keeps the advanced parts (scheduling, rate limits, circuit breaker, DLQ UI, reaper, alerts).

```
P0 Foundation ─▶ P1 Auth/Workspace ─▶ P1b Queue runtime ─▶ P2 Members/Audit ─▶ P3 Projects/Products
  ─▶ P4 Supplier CRM ─▶ P5 Import/Export ─▶ P6 Discovery Engine ─▶ P7 Connectors
  ─▶ P8 Automation (queue advanced) ─▶ P9 AI ─▶ P10 Reports/Analytics ─▶ P11 Hardening
```

## 2. Phases

| Phase | Scope | Exit criteria (all verified by tests/commands) | Effort |
|---|---|---|---|
| **P0 Foundation** | Repo scaffold (Next 16, TS strict, Biome, Tailwind 4, shadcn base, RTL layout, Vazirmatn), Drizzle + migrations, Docker Compose (app/db/caddy), env validation, logger, CI script `pnpm verify`, `CLAUDE.md`, spikes S0 (versions, TS 6 vs 7, TanStack Table 9), DB roles + RLS helper | `pnpm verify` green (typecheck, lint, unit) and `pnpm test:int` green (integration, real Postgres); `docker compose up` serves login placeholder; RLS check script passes | M |
| **P1 Auth & Workspace** | Better Auth, register/login/logout, create workspace, active workspace switching, `withWorkspace`, `platform/authz`, role matrix, base layout (sidebar, Persian) | Registration → workspace creation E2E; cross-tenant test suite passes for tables so far | M |
| **P1b Queue runtime** | pg-boss install, queue facade, `job_runs`, worker entrypoint, health, graceful shutdown, a real demo job (`maintenance.heartbeat`) | Kill-and-resume integration test; worker heartbeat shown | S–M |
| **P2 Members & Audit** | Invitations (link), roles, member management, `audit_events` writer + viewer, settings page | Permission matrix test (role×permission); audit completeness test for P1–P2 actions | M |
| **P3 Projects & Products** | Categories tree, products, projects, project products, cities reference data, criteria | Project CRUD with permissions; categories subtree queries; E2E create project | M |
| **P4 Supplier CRM** | Suppliers, contact points, addresses, offerings, notes, interactions, follow-ups, ratings, pipeline Kanban, stage transitions, quotes + comparison, duplicate detection on create, merge, search/filter/sort, saved views | MVP CRM E2E: create supplier → move stage → log call → add quote → compare; dedupe on create; Persian search tests; Kanban RTL test | L |
| **P5 Import / Export** | Upload, parse (xlsx/csv streaming), mapping UI, staging, validation, dup check, error report, commit batches, templates, export with filters, formula-injection escaping | 100k-row import without memory growth > budget; error report downloadable; export round-trip test | M–L |
| **P6 Discovery Engine** | Campaigns, keyword rules, planner, `search_tasks`, raw results, extraction (deterministic), normalization, entity resolution, leads, evidence, review queue, promotion, manual capture, `file-import` connector, run reports | Acceptance scenario steps 3–7 pass with connectors available; promotion transactional test; re-run produces only new leads | L |
| **P7 Connectors** | Connector registry + policy UI, `company-site` connector (SSRF-safe, robots), **Apify Google Maps + Google Search connectors** (spike E7-S1 first), Neshan/Basalam/Baskol spikes (optional), honest status badges | Contract tests with recorded fixtures; SSRF test suite; each connector policy recorded in `INTEGRATIONS.md` | M–L |
| **P8 Automation** | Schedules, `schedule.tick`, rate limiter, circuit breaker, DLQ view, reaper, follow-up reminders, in-app notifications, bot notification adapters | Double-fire test, rate-limit concurrency test, cancel test, reminders delivered | M |
| **P9 AI & Intelligence** | `LLMProvider` port + adapters, `ai_runs`, budgets, keyword expansion, AI extraction w/ evidence verification, relevance, categorization, duplicate adjudication, supplier summary, quote comparison, golden eval | Eval thresholds met on golden set; AI-off mode passes full suite; no output stored without schema validation | L |
| **P10 Reports & Analytics** | Dashboard, project report, campaign report, team performance, exports | Every dashboard number reconciled against SQL in tests; report export opens in Excel | M |
| **P12 Verification & enrichment (post-v1)** | api.ir company/Enamad/license/postal inquiries on approved suppliers, user-triggered, evidence-based | E12 acceptance criteria | S–M |
| **P11 Production hardening** | Backups + restore drill script, security review checklist, rate limits, CSP/headers, log redaction test, performance tests (100k suppliers), runbook, admin System health, dependency audit | All items in `SECURITY.md` §12 green; restore drill executed; load test notes recorded | M |

**MVP = P0–P6** (+ P7's `company-site` and spike outcomes). **v1 = P0–P11.**

## 3. Milestones

| Milestone | Contents | Demonstrable outcome |
|---|---|---|
| M1 "Skeleton" | P0 + P1 + P1b | Team can sign up, create a workspace; worker alive |
| M2 "CRM core" | P2–P4 | Manual sourcing CRM usable by the team (even without discovery) |
| M3 "Data in/out" | P5 | Existing spreadsheets migrate in; reports out |
| M4 "Discovery MVP" | P6 + P7 (company-site, capture) | Acceptance scenario complete |
| M5 "Automation & AI" | P8 + P9 | Recurring discovery, AI-assisted extraction |
| M6 "v1" | P10 + P11 | Production-ready on VPS |

## 4. Risk register

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Apify account/payment unusable from the owner's location, or Actor output weak for Persian/Iran queries | Medium | High | Run spike E7-S1 early (can start in P4); product still works via import, company-site, manual capture; provider port allows replacing Apify |
| R11 | Local-only run: schedules stop when the machine is off; DB lives on one disk | High | Medium | Catch-up on start (JOB-QUEUE §6); local backup script + restore drill; documented VPS profile for later |
| R2 | Better Auth / Drizzle API churn | Medium | Medium | Pin; isolation modules; integration tests |
| R3 | RLS + connection pooling mistakes leak tenant data | Low | Very high | `withWorkspace` only entry; fail-closed policies; automated cross-tenant tests in CI |
| R4 | Persian text quality (normalization, search ranking, extraction) | Medium | Medium | Normalization unit tests with real examples; golden dataset; trigram fallback |
| R5 | ToS/legal exposure from collecting contact data | Medium | High | Connector policy gating, provenance, do-not-contact, no outbound messaging, legal review before public launch |
| R6 | Scope creep from AI features | High | Medium | AI strictly behind port, after P6; eval gates |
| R7 | Single-developer bus factor / long phases | Medium | Medium | Small vertical slices; every phase ends runnable; docs updated per phase |
| R8 | Import volume/perf issues | Low | Medium | Streaming + staging + batch commits; perf test in P5 |
| R9 | TS 7 / TanStack Table 9 / other fresh majors break tooling | Medium | Low | Start on proven versions; spike S0 |
| R10 | LLM cost surprises | Medium | Medium | Budgets, caps, `ai_runs`, AI-off mode |

## 5. Definition of Done (every story)

1. Code merged with TypeScript strict, Biome clean.
2. Server-side validation and authorization present; RLS covers any new tenant table (CI check).
3. Tests: unit for logic, integration for DB/services, E2E for user-critical flow; **no mock of the thing under test**.
4. Audit events for sensitive mutations.
5. Persian UI strings in dictionary; RTL checked.
6. Docs updated (this folder), including `BACKLOG.md` status.
7. Honest labels for anything partial (Not Implemented / Manual only).
8. `pnpm verify` and `docker compose up` still work.

## 6. Phase report template (output of each phase)

Files created/changed · architecture & decisions (ADR updates) · new dependencies + reason · tests run + results · remaining problems · backlog status · next phase.
