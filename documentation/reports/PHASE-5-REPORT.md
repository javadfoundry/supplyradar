# Phase 5 — Import / export

## Exit criteria

| Criterion | Result |
|---|---|
| 100k-row import without memory growth beyond budget | Full CSV import: parse 7 s, validate 32 s, commit 82 s (1,218 rows/s), peak RSS 465 MB. Parsing alone: CSV 438 MB, xlsx 662 MB. An integration test bounds parse heap growth at 200 MB. No memory budget was written down before this; these figures are from a 20-CPU development machine, not the 2-vCPU VPS of the PRD. |
| Error report downloadable | Yes (CSV with every row, its result and problems). Covered by integration and end-to-end tests. |
| Export round-trip test | Yes: CSV and xlsx exported, imported into a second workspace, compared. |

## What was built

- Upload with size (20 MB), extension/content and zip-bomb checks; `StoragePort` with a local-disk adapter.
- Worker job `import.process`: parse, validate, commit. Chunked and safe to re-run; a failed commit can be resumed.
- Column mapping (automatic by header; the mapping of an earlier import with the same columns is reused), row errors, duplicate decisions, summary before commit.
- Suppliers and products import; template files. Contacts are columns of the supplier file.
- Export of the filtered supplier list and project quotes (xlsx/csv) with formula escaping, permission check and audit.
- Workspace export: a zip of one CSV per table (Owner/Admin).
- Migration 0010: `files`, `import_batches`, `import_rows` (forced RLS), index on `suppliers(workspace_id, name_match)`.

## Fixed from Phase 4

- The city column of the supplier list was always empty (an unqualified `id` in a subquery). The new round-trip and end-to-end tests cover it.
- Do-not-contact now appears in the supplier export (E4-S10 was marked done before an export existed).

## Dependencies

`exceljs` 4.4.0, `csv-parse` 7.0.3, `csv-stringify` 6.9.0, `archiver` 7.0.1 (+ `@types/archiver`). ADR 028–030.

## Tests

On the final code: `pnpm verify` (109 unit), `pnpm test:int` (120, real Postgres), `pnpm e2e` (6, against freshly built containers), all passing. Timings: `pnpm perf:import` (`PERF_FORMAT=xlsx`, `PERF_PARSE_ONLY=1`).

## Remaining

- Uploaded files get an expiry date of 30 days, but nothing deletes them yet (Phase 8).
- The screen lists the first 50 duplicate and 50 error rows; bulk choices apply to all, and the report has all.
- Imports match names exactly after normalization; similar names are not flagged.
- No named mapping templates.
- xlsx shared strings are held in memory, so memory grows with the amount of text in a workbook.
- The workspace export does not include the uploaded files or import history.
- The new screens were exercised by the browser test but not reviewed by eye.

## Next

Phase 6 — Discovery engine.
