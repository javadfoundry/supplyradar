# Phase 7 report (partial): company-website reader

Date: 2026-12-23. Covers E7-S2, E7-S3, E7-S8 (kill switch) and part of E7-S7. Phase 7 is **not** closed.

## What works
- On the discovery page a person gives a website address; the worker reads up to 5 pages of that site and the result becomes a lead with evidence, to be reviewed like any other.
- Safe outbound client (`src/platform/http.ts`): public addresses only, checked at connect time and on every redirect; ports 80/443; 5 redirects; size, type and time limits, also after decompression.
- robots.txt per site, at most one request a second per host, platforms never fetched, deny lists (server and workspace), kill switch, per-workspace off switch (Owner/Admin, audited).

## Changes
- New: `platform/http.ts`, `modules/discovery/{company-site,site}.ts`, migration `0012_site_reader.sql` (`connector_configs`, `site_fetches`, RLS forced), queue `discovery.site`.
- Decisions: ADR 034, 035. Also updated: `INTEGRATIONS`, `DATABASE`, `JOB-QUEUE`, `TECH-STACK`, `BACKLOG`.
- Dependency: `robots-parser` 3.1.2 (MIT), already in the TECH-STACK budget.
- Extraction now keeps Instagram, Telegram, Bale and Eitaa links from HTML.

## Tests run (final code)
- `pnpm verify`: pass, 168 unit tests.
- `pnpm test:int`: pass, 131 tests (real Postgres).
- `pnpm e2e`: 8 passed against freshly built containers.
- One real HTTPS read of `https://example.com` and one refused private address, on the host and in the Node 22 worker container.

## Limits
- Site contract tests use hand-written fixture pages, not recordings of real sites.
- Sitemap pages, `Crawl-delay`, robots caching across reads and an outbound proxy are not implemented.
- Pages built in the browser are reported as needing manual capture.
- A read starts only when a person enters an address; imported or captured website addresses are not read automatically.
- The status list refreshes by reloading; the new screen section was not reviewed visually.

## Trial on real sites (2026-12-23)
11 supplier sites from the owner's market research were read once, without writing to any database; all 11 returned pages. Extraction errors found (name, address, postal code as phone, province or common word as city, `instagram:https`) were fixed with unit tests and re-checked on the saved pages. Still wrong or weak: one site's city came from a blog article, one address misses its first part, two names carry the site's slogan. The fixes are tuned to these 11 sites.

## Remaining in Phase 7
E7-S1/S4 Apify search and maps connectors (need the owner's account and cost approval), E7-S5, S6, S8 (Divar Kenar), S9 spikes, and the rest of E7-S7 (credentials, health check, terms acknowledgement).
