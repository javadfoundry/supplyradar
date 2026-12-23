# SupplyRadar — Phase 4 (Supplier CRM) report

Date: 2026-12-23 · Status: **exit criteria met**, with the limits in section 5

## 1. Acceptance criteria

| Story | Result | Evidence (integration tests unless noted) |
|---|---|---|
| E4-S1 Supplier core | Pass | Create/edit/archive by role, audit, normalized keys; unit tests for Persian text and Iranian phones |
| E4-S2 Contacts and addresses | Pass | Several per supplier, one primary, phone/email/site unique; a conflict names the owning supplier, and merge is on the supplier page |
| E4-S3 Offerings, categories, tags | Pass | Link/unlink, searched |
| E4-S4 Notes, interactions, follow-ups | Pass | Timeline, overdue, assignee, Sales own-record rule; dashboard list |
| E4-S5 Pipeline board | Pass | Mouse and keyboard drag in RTL, optimistic with rollback, append-only history (E2E) |
| E4-S6 Quotes | Pass | Rial stored, display currency entered and shown, latest per supplier cheapest first, history; units never converted |
| E4-S7 Ratings | Pass | Five criteria, one per person, average with count |
| E4-S8 List | Pass | URL filters, sort, pages, typo-tolerant search, saved views; performance below |
| E4-S9 Duplicates and merge | Pass | Warning on create; merge in one transaction with snapshot |
| E4-S10 Do-not-contact | Pass | Reason required; shown on list, record and board. Export does not exist yet (Phase 5) |

MVP path (create supplier → move stage → log call → add quote → compare) is covered by `tests/e2e/crm.spec.ts`.

## 2. What was built

- Modules `suppliers`, `interactions`, `pipeline`, `quotes`; `platform/contact` (phone, website, handle, email keys).
- Pages `/suppliers`, `/suppliers/new`, `/suppliers/[id]`, `/suppliers/[id]/edit`; project tabs "suppliers" and "quotes".
- Migrations `0006`–`0009`, all tenant tables with forced RLS and composite foreign keys.
- `WF_APP_PORT` in Compose (Windows had reserved port 3000 on the development machine).

## 3. Decisions and dependencies

ADR 025–027. New: `libphonenumber-js` 1.13.19 (phone keys), `@dnd-kit/core` 6.3.1 (board). Both were already in the `TECH-STACK.md` budget; `@dnd-kit/sortable` was not needed.

## 4. Tests

- `pnpm verify`: unit 11 files / 98 tests passed.
- `pnpm test:int`: 8 files / 115 tests passed.
- `pnpm e2e`: 5 passed locally; 5 passed four times in a row against a fresh Docker stack.
- `pnpm perf:suppliers` (100,000 suppliers, one user, local `db-test` in memory), p95 per list request: list and sort 46–90 ms, exact search 57–81 ms, phone 3 ms, partial number 82 ms, typo search 341 ms. Budget 500 ms.

Found and fixed by these checks: search over 500 ms; a mouse drop could land in the neighbouring column; English screen-reader announcements on the board; a script that broke the Docker build.

## 5. Not done / limits

- One container E2E run failed once in the workspace switcher (the old workspace stayed selected). It did not recur in eight later runs and the cause is unknown.
- Performance was measured with one user; no concurrent load.
- Pipeline stages cannot be edited yet (FR-CRM-7 asks for customizable stages); cards are not reordered inside a column.
- No supplier provenance (`supplier_sources`) yet: nothing writes it before import and discovery.
- Contact "last verified" date, address coordinates and quote attachments are not implemented.
- The supplier timeline has notes and interactions only, not quotes or stage moves (FR-CRM-14, P1).
- Forms are plain and long; narrow layouts untested.

## 6. Next phase

**Phase 5 — Import / export** (`ROADMAP.md`).
