# SupplyRadar — Phase 3 (Projects and products) report

Date: 2026-12-23 · Status: **exit criteria met**

## 1. Acceptance criteria

| Story | Result | Evidence (integration tests unless noted) |
|---|---|---|
| E3-S1 Cities | Pass | 31 provinces, 1354 cities, normalized names; read-only for `wf_app`; license recorded |
| E3-S2 Categories | Pass | Create, rename, move with subtree, delete when empty; unique sibling names; cycles and depth over 8 refused |
| E3-S3 Products | Pass | CRUD, unique normalized names, category link |
| E3-S4 Projects | Pass | CRUD, archive/restore, status, owner, target, criteria, cities, products; E2E create project |
| E3-S5 Detail shell | Pass | Overview works; the other six tabs say they are not implemented; E2E |

Permissions (role × write) and cross-workspace access are tested.

## 2. What was built

- `src/modules/catalog` (categories, products, cities) and `src/modules/projects`.
- `platform/text` (Persian name normalization), `platform/db-errors`.
- Pages `/catalog`, `/projects`, `/projects/new`, `/projects/[id]`, `/projects/[id]/edit`.
- Migrations `0004_catalog_and_projects` (forced RLS, composite FKs) and `0005_seed_cities`.
- Ten new audit actions; adding or removing a project's products and cities is recorded as `project.update`.

## 3. Decisions and dependencies

ADR 023–024. No new packages. New data: `SaliBhdr/typhoon-iran-cities` (MIT) in `src/db/data`.

## 4. Tests

- `pnpm verify`: unit 73 passed.
- `pnpm test:int`: 5 files / 75 tests passed.
- `pnpm e2e`: 3 passed, locally and against a fresh Docker stack.
- Catalog and project pages checked by screenshot at 1200 px.

## 5. Not done / limits

- The city list and coordinates come from a community dataset; they were checked for consistency, not against an official source.
- Due date is entered as a Gregorian date (shown in Jalali).
- Selection criteria are stored but nothing filters by them yet.
- Catalog and project lists are not paginated; inline forms are plain and uneven in layout.
- TanStack Table is still not used; narrow layouts untested.

## 6. Next phase

**Phase 4 — Supplier CRM** (`ROADMAP.md`).
