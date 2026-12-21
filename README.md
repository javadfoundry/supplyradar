# SupplyRadar

An intelligent platform for **discovering, verifying, organising and managing wholesalers, manufacturers and suppliers in Iran** — a supplier-discovery engine plus a specialised sourcing CRM for small teams.

> **Status: planning complete, implementation not started.** This repository currently contains the product, architecture and security documentation and the execution backlog. No application code exists yet. Nothing in this README describes a working feature.

```md
Define need → Automated search → Discover lead → Extract data → Review & approve
→ Record in CRM → Contact & follow up → Request price → Compare & report
```

## Documentation

| Document                                                               | Purpose                                                     |
| ---------------------------------------------------------------------- | ----------------------------------------------------------- |
| [documentation/PRODUCT-OVERVIEW.md](documentation/PRODUCT-OVERVIEW.md) | Vision, users, glossary, principles                         |
| [documentation/PRD.md](documentation/PRD.md)                           | Requirements, acceptance scenario, open questions           |
| [documentation/ARCHITECTURE.md](documentation/ARCHITECTURE.md)         | Modular monolith, layering, tenancy, ADRs                   |
| [documentation/TECH-STACK.md](documentation/TECH-STACK.md)             | Technology decisions with alternatives                      |
| [documentation/DATABASE.md](documentation/DATABASE.md)                 | Schema design, RLS, normalization, retention                |
| [documentation/SECURITY.md](documentation/SECURITY.md)                 | Threat model, RBAC matrix, controls, test plan              |
| [documentation/DISCOVERY-ENGINE.md](documentation/DISCOVERY-ENGINE.md) | Pipeline, connectors contract, extraction, dedupe, AI rules |
| [documentation/INTEGRATIONS.md](documentation/INTEGRATIONS.md)         | Per-source feasibility, terms findings, statuses            |
| [documentation/JOB-QUEUE.md](documentation/JOB-QUEUE.md)               | Queues, reliability rules, worker design                    |
| [documentation/ROADMAP.md](documentation/ROADMAP.md)                   | Phases, milestones, risks, Definition of Done               |
| [documentation/BACKLOG.md](documentation/BACKLOG.md)                   | Epics → stories → tasks with acceptance criteria            |
| [CLAUDE.md](CLAUDE.md)                                                 | Standing rules for AI coding sessions                       |

## Decisions in one paragraph

A single Next.js 16 (TypeScript strict) codebase delivers UI, Server Actions and API routes; a second process from the same image runs background jobs with **pg-boss** on the same **PostgreSQL 16**; **Drizzle** for data access; **Better Auth** for identity with workspaces; tenant isolation enforced by service-level RBAC **and** Postgres Row-Level Security; Tailwind 4 + shadcn/ui in Persian RTL; Excel via exceljs; AI behind a provider-agnostic port with evidence-verified, schema-validated output. Deployment: **local-first** Docker Compose (db + app + worker on the owner's machine); a `prod` profile for a VPS comes later. Maps/Search discovery runs through **Apify** Actors. Details and trade-offs: `documentation/TECH-STACK.md`.

## Conventions

- Code, identifiers, commits and technical docs: **English**. User interface: **Persian (RTL)**.
- Leads (unverified) and Suppliers (human-approved) are separate; discovered data never enters the CRM without review.
- Unimplemented integrations are shown as **Not Implemented**; never fake success.
- Every phase ends runnable and tested; see `documentation/ROADMAP.md` Definition of Done.

## Planned quick start (will be valid after Phase 0)

```bash
pnpm install
cp .env.example .env
docker compose up -d db
pnpm db:migrate
pnpm dev          # app
pnpm worker       # background worker
pnpm verify       # typecheck + lint + tests
```
