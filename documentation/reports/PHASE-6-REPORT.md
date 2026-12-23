# Phase 6 — Discovery engine

## Exit criteria

| Criterion | Result |
|---|---|
| Acceptance steps 3–7 with the connectors available | Met with limits. Campaign, keyword approval, run history, leads with evidence, duplicate queue, approve/reject, then the Phase 4 pipeline all work. No web source exists yet, so a real campaign run reports its queries as **blocked**; leads come from manual capture and file import. Search execution is proven with a test-only connector. |
| Promotion transactional test | Yes: one transaction, contact conflict refused inside it, provenance written. |
| Re-run produces only new leads | Yes, and an interrupted run resumes without duplicates (integration tests). |

## What was built

- Campaigns (create, edit), rule-based Persian keyword expansion with approval, runs with cancel and report.
- Manual capture of pasted text or a link. Nothing is fetched from the internet.
- File import of rows as leads (`file-import`).
- Deterministic extraction (phones, email, website, social handles, JSON-LD, address, city, type, product terms) with evidence spans.
- Entity resolution against leads and suppliers, duplicate candidates, rejection memory, estimated lead quality with its breakdown.
- Review queue: approve, reject (also in bulk), defer, edit, merge, "different".
- Promotion with `supplier_sources`; sources shown on the supplier page.
- Connector registry with honest statuses. Migration 0011 (10 tables, forced RLS; `raw_results` and `supplier_sources` append-only).

ADR 031–033.

## Tests

On the final code: `pnpm verify` (122 unit, including a 12-pair duplicate set with no false positive or negative at the review threshold — a small hand-made set, not evidence of accuracy on real data), `pnpm test:int` (127, real Postgres), `pnpm e2e` (7, against freshly built containers).

## Fixed during the phase

- The email pattern kept only the domain suffix (found by a unit test).
- The source URL was read as the business's website, merging unrelated posts from one site (found by an integration test).

## Remaining

- No automated web search or page fetching (Phase 7).
- Extraction is rule-based and was tried only on hand-written Persian examples; names in particular need review ("Edit before approve").
- Products are recognized only if a campaign or project names them.
- No bulk approve; no source or city filter in the queue.
- No raw-result retention job (Phase 8).
- Telegram/Bale capture bots (E6-S13, P1) not started.
- No editable synonym dictionary; synonyms are per campaign.
- The new screens were exercised by browser tests but not reviewed by eye.

## Next

Phase 7 — Connectors. It needs decisions and accounts from the owner (Apify account and payment, E7-S1).
