# SupplyRadar — Integrations & Connectors

Status: Research v0.1 · 2026-12-21

**Rule:** no connector is built before its official documentation and terms are read and recorded in its policy record. The table below separates **what was verified on 2026-12-21** from **what is still unverified**. Unverified ≠ allowed.

Status vocabulary shown in the UI: **Implemented** · **Manual only** · **Not Implemented** · **Restricted**.

## 1. Summary matrix

| Source | Planned status | Access mode | Priority | Verified facts / open questions |
|---|---|---|---|---|
| Excel / CSV import | **Implemented** (Phase 5) | user-provided | P0 | none needed |
| Company/distributor websites | **Implemented** (Phase 7) | public web (robots.txt-respecting) | P0 | design-level only; per-site terms vary |
| Assisted manual capture (paste URL/text) | **Implemented** (Phase 6; nothing is fetched from the link) | user-provided | P0 | none needed |
| Google Search via **Apify** (SERP Actor) | **Implemented** in Phase 7 (after spike E7-S1) | third-party Actor via Apify API | P0 | Owner decision 2026-12-21; Actor choice/pricing and account feasibility to verify (§3, §10) |
| Iranian map / POI search APIs (e.g. Neshan) | **Not Implemented** until spike | official API | P1 spike | An API with search/geocode exists per third-party tooling; official docs and terms **not yet read** |
| Google Maps via **Apify** (Maps Actor) | **Implemented** in Phase 7 (after spike E7-S1) | third-party Actor via Apify API | P0 | Owner decision 2026-12-21; the **official** Places API stays Restricted (§2) |
| Basalam / Baskol (B2B/marketplaces) | **Not Implemented** until spike | public web or official API | P1 spike | **not yet researched** |
| Divar (classifieds) via **Kenar** developer platform | **Not Implemented** until spike E7-S8 | official API (registration in Kenar panel) | P1 spike | Official platform exists; what third-party apps may read (search, listing detail, phone) and under which consent/terms is **not yet confirmed** (§4). Manual capture works meanwhile |
| Telegram public channels | **Manual only** | manual capture | — | Bot API ToS prohibits scraping public groups/channels for datasets (§5) |
| Bale / Eitaa channels | **Manual only** (read); bot **outbound** notifications possible | manual capture | — | bot APIs exist for sending; reading arbitrary channels not established (§5) |
| WhatsApp | **Manual only** | manual capture | — | no discovery API; automated scraping not planned (to be verified in terms review) |
| Notification channels (Telegram/Bale/Eitaa bots, outbound to own team) | **Implemented** (Phase 8, P1) | official bot APIs | P1 | send-only to the team's own chats |

## 2. Google Maps Platform / Places API

Verified (2026-12-21, Google documentation and terms):
- Places API (New) offers Text Search, Nearby Search, Place Details; billing per field mask.
- **Caching/storage**: Google Maps content may not be pre-fetched, cached or stored beyond allowed exceptions; **`place_id` is exempt** and may be stored indefinitely. Content shown without a Google Map requires Google attribution/logo.
- Google Maps Platform's **Prohibited Territories** page lists **Iran** (among others).

Consequences:
1. Storing Places names/phones/addresses in the supplier database is not permitted by those terms even where use is otherwise possible.
2. For an Iran-based team/account, use appears prohibited. **Decision: connector stays `restricted`, disabled, not in MVP.** If a deployment outside the prohibited territory has legal clearance, the connector may be implemented to *store only `place_id` and fetch details on demand for display*, never into the CRM.
3. This applies to the **official Places API** only. Maps data obtained through an Apify Actor is a separate path (§10); the owner has accepted the legal position for it (PRD Q4).

## 3. Web search provider (pluggable; first adapter = Apify)

```ts
interface SearchProvider {
  id: string;
  search(q: { text: string; region?: "ir"; language: "fa"|"en"; page: number }): Promise<SearchHit[]>;
  quota(): Promise<{ remaining?: number }>;
}
type SearchHit = { title: string; url: string; snippet: string; rank: number };
```
- The engine treats hits as **leads of pages**, then runs `fetchPage` (company-site connector) subject to robots.txt.
- **Decision (2026-12-21): first adapter is Apify** running a Google Search Results Actor (§10). Other providers stay possible behind the same port.
- Until the Apify connector is implemented and tested, the UI shows search as **Not Implemented**; campaigns still work with imports, company sites and capture.
- **Search-operator queries** (`site:divar.ir عمده پارچه تهران`, `site:t.me …`) let Google act as the *index* of platforms we do not access directly: we store only the returned URL/title/snippet as a raw result and the user opens the link; the page itself is fetched automatically only if it is a company website (§6).

## 4. Divar (Kenar)

**Update 2026-12-21:** Divar runs a developer platform called *Kenar* (register an app in the Kenar panel to get an API key; docs at kenar.divar.dev; the `divar-ir/kenar-docs` repo is archived). A Python SDK README mentions listing search with filters, listing details and user phone retrieval, but not which permissions/consents allow them. **Spike E7-S8:** read the Kenar docs and terms, register an app, test what a third-party app can actually read; implement a `divar-kenar` connector only for what is permitted.

Earlier findings (kept for context):

- A search for an official developer API found third-party scrapers and one listing stating Divar publishes no general-purpose public developer API for listing data; a `divar-ir/kenar-docs` GitHub repository exists (partner/integration documentation whose scope was **not reviewed**).
- **Decision:** no automated collection from Divar. Supported via manual capture (paste ad URL/text), CSV import, and — if Divar's partner program allows a compliant use — a future connector after documentation and terms review.

## 5. Messengers

### Telegram
- Bot API: a bot reads messages only where it is a member/admin; Telegram's **Bot Developer Terms §4.3 prohibit data collection aimed at large datasets, e.g. scraping public group/channel contents**.
- MTProto user-account automation (Telethon-style) carries account-ban risk and is subject to Telegram's content licensing terms.
- Unofficial public web-preview scraping (`t.me/s/…`) exists but is not an API and conflicts with the intent of the above.
- **Decision:** read side = **manual capture only**. Write side (notifications to the team's own chat via a bot token the team owns) is allowed and planned.

### Bale / Eitaa
- Both provide bot HTTP APIs (Bale: Telegram-like Bot API; Eitaa: token API via eitaayar for sending messages) — verified through client libraries and listings; **official terms not reviewed**.
- **Decision:** read side manual-only; outbound notifications to the team's own channel/group are a P1 adapter after terms review.

### WhatsApp
- No supplier-discovery API. Unofficial automation violates its terms in practice. **Decision:** manual capture only. (Terms review is a to-do before any outbound feature; v1 sends nothing.)

## 6. Company websites connector (`company-site`)

Capabilities: `fetchPage`. Inputs: URL (from import, search hit or capture).
Behaviour: robots.txt check → SSRF-safe fetch → extract (JSON-LD, `tel:`/`mailto:`, contact/about pages, products/categories text) → `RawItem`s for `/`, `/contact*`, `/about*`, sitemap-listed pages up to a page cap (default 5/site) → rate limit ≤ 1 req/s/host, concurrency per host 1.
Out of scope: login-gated pages, forms, CAPTCHAs, JS-only rendering (reported as `needs_manual_capture`).
Policy record: `accessMode: public_web`, `automationAllowed: true`, `termsReviewedAt: n/a (per-site robots.txt evaluated at runtime)`; domains can be added to a workspace/global **deny list**.

Status (Phase 7): **Implemented** for a URL a person enters; robots.txt is read per request (not cached across reads). Not yet: sitemap pages, `Crawl-delay`, outbound proxy, automatic reads of URLs found by import or capture. Platforms with their own terms (Divar, Instagram, Telegram and the like) are never fetched.

## 7. Excel/CSV connector (`file-import`)
See PRD FR-IO. Produces `RawItem` per row with `source = file name + row no`, so imported rows get the same evidence/dedupe/review path as discovered ones **or** go directly to CRM import (workspace chooses "import as leads" vs "import as suppliers").

## 8. Notification channel adapters (outbound only)
`NotificationChannel` port: `send(channelConfig, message)`. Adapters: in-app (Implemented, P0), Telegram bot, Bale bot, Eitaa (P1). Tokens stored encrypted; only the workspace's own chat IDs; messages contain no supplier contact data by default.

## 9. Connector onboarding checklist (required before enabling any new connector)

1. Read official docs; record URL + date in the policy record.
2. Read terms of service / developer terms; record automation, caching, storage and redistribution rules.
3. Confirm availability and billing from the deployment location.
4. Define rate limits, retention, attribution requirements.
5. Capture real responses as test fixtures (contract tests).
6. Decide `status` honestly; implement `policy`; add UI badge text (fa/en).
7. Add to `INTEGRATIONS.md` summary matrix with verification date.

## 10. Apify connectors (`apify-google-maps`, `apify-google-search`)

Decision: owner chose Apify for map data (2026-12-21); the same account is reused for Google Search.

Design:
- Auth: workspace-level Apify API token, stored encrypted (`connector_configs`). Calls via Apify REST (`POST /v2/acts/{actorId}/runs` + dataset fetch); no SDK required (may use `apify-client` if it removes real code).
- **Actor ID is configuration** (default chosen in spike E7-S1), never hard-coded, because the Store contains many community Actors with differing prices, schemas and maintenance. Output is mapped by a per-Actor mapper with a contract test using a recorded dataset sample.
- Cost control: every task sets `maxItems` and a maximum charge per run (Apify supports spending limits); run and campaign budgets in USD are enforced by the planner; costs recorded in `search_tasks`/`campaign_runs.stats`.
- Execution: async run → poll or webhook (local deployment ⇒ **polling**) with timeout; idempotency key per task; results stored as immutable `raw_results` (payload = Actor item) with `actorId`, `runId`, `datasetId`.
- Maps items map to leads: name, address, phones, website, categories, coordinates, `placeId` (+ source URL). Search items map to *page leads* (URL, title, snippet) which feed `company-site` fetch for company domains.
- Policy record: `accessMode: third_party_actor`, `automationAllowed: true`, `termsReviewedAt` required before enabling; notes: Google's own terms restrict scraping and caching of Maps content and Apify's Master Service Agreement contains a sanctions-compliance clause; the owner accepted the legal position (PRD Q4). The UI shows the badge **Implemented (third-party)** with a one-line risk note.
- Spike E7-S1 must verify: (1) a funded Apify account can be created and used from the owner's location, (2) Actor handles Persian queries and Iranian locations (e.g. `عمده فروشی پارچه تهران`) with usable phone/address coverage, (3) price per 1,000 results for the chosen Actors, (4) result-field stability.

## 11. Tools reviewed on 2026-12-21 (owner-suggested)

| Tool | What it is (as read) | Verdict for discovery |
|---|---|---|
| `divar-ir/kenar-api`, `kenar-docs` | Divar's official developer platform / SDK | **Candidate** — spike E7-S8 |
| `tdlib/telegram-bot-api` | Self-hostable Telegram *Bot API server* (bots, webhooks, file handling); README says nothing about reading/searching public channels | **Not a discovery source.** Does not change Telegram's Bot Developer Terms §4.3 |
| `evolution-foundation/evolution-api` | Self-hosted REST API for WhatsApp via Baileys (WhatsApp Web, unofficial, "limitations") or the official Cloud API | **Restricted.** Connects a number you own; no business search; unofficial mode carries restriction risk |
| `waapi.app` | Hosted REST API linking a WhatsApp number by QR/pairing without a Meta Business account; states it is not affiliated with WhatsApp and that automation risks restriction | **Restricted.** Same reasoning; not a discovery source |
| `api.ir`, `uniom.ir` (Telegram feature) | **Could not be read** (robots.txt unreachable) | **Unverified** — need the owner to paste the docs/feature description |

**New option — forward-to-capture bots (compliant, works locally):** the team's *own* Telegram (and Bale) bot receives messages that users **forward or send to it**; the bot uses long polling (no public webhook needed locally) and passes the text/links to the Capture pipeline. This is user-initiated input to our own bot, not scraping of channels. Backlog E6-S13.

## 12. Second review (2026-12-21, read in the owner's browser)

| Source | What it is (as read) | Verdict |
|---|---|---|
| **api.ir** (Swagger at `s.api.ir`, Postman docs "identity, banking, inquiry web services") | Paid-style inquiry gateway (POST `/api/sw1/*`). Relevant endpoints seen: `CompanyInfo` (legal-entity inquiry), `CompanyMembers`, `CompanySignatories`, `CompanyNewspapers` (official gazette ads), `Enamad` (e-trust holder inquiry), `License` (business license validity), `PostalCodeInfo/Pro`, `PostalCodeLocation`, `GeoToAddress`. Also many personal/identity/banking/cheque/tax/loan endpoints | **Not a discovery source** (no supplier search). **Useful later as a *verification/enrichment* step** on an already-approved supplier: company registry, Enamad, license validity, postal-code→address. Request/response schemas, pricing, per-call cost, and terms **not yet read** → spike E12-S1. **Out of scope on purpose:** personal identity, bank-card, cheque, tax, loan, bill, vehicle endpoints (sensitive personal data, no product need). |
| **Uniom** (`docs.uniom.ir`) | A Telegram-Bot-API-compatible gateway: same method shapes (`/bot<token>/sendMessage`, `getUpdates`, webhooks) across Telegram, Bale, Eitaa, SoroushPlus and Rubika, with API keys, logs and an MCP endpoint | **Not a discovery source.** **Good fit for the messenger adapters:** one `NotificationChannel`/capture-bot implementation (Telegram-API-shaped) can serve several Iranian messengers. Terms, limits and pricing **not yet read**. Capture via bot keeps the rule: only messages users send to *our* bot. |
| **apieco.ir** | Marketplace of third-party Iranian APIs (31 listing pages; categories include business, search, map, messaging). Page 1 shows municipal/geo-lookup services (address from lat/long, transit, parking …) | **Not a discovery source on the pages seen.** The *business*, *search* and *map* categories were not browsed; check them in spike E7-S5 (Iranian POI/map APIs) |
| `github.com/api-ir/typescript-sdk` | **Could not be read** (fetch service rate-limited). Presumably a client for api.ir | Unverified |

Spikes: **E12-S1** (api.ir enrichment), **E7-S9** (Uniom as messenger gateway), **E7-S5** extended to apieco.ir *business/search/map* categories.

### 12.1 Follow-up reading (2026-12-21)

- **api.ir SDK** (`api-ir/typescript-sdk`, MIT, 2 commits, 1 star): official, server-side only, Node 20+, **one dependency**, Bearer token (`APIIR_TOKEN`). **Pay-as-you-go**, 5 free keys per account, per-key IP restriction, call logs in the panel. Free `Sandbox/Echo` for integration tests. 67 methods; OpenAPI at `https://s.api.ir/json`. Every call returns `{success, code, message, data}` and never throws. Candidate methods for E12: `CompanyInfo` (by national company ID), `Enamad` (by website), `License`, `PostalCodeInfo`, `PostalCodeLocation`. Decision: **generate our own thin typed client from the OpenAPI** (or call with the SSRF-safe client) instead of adding the SDK dependency; token stored encrypted per workspace; calls only on user action; cost shown. Pricing per method still unread.
- **apieco.ir**: *business* category (9 APIs: bills, Digikala, Didar CRM, SMS, Badpa shipping, barcode, goods marking) and *map* category (page 1: transit, parking, municipal) contain **no supplier or POI search**. Conclusion: not a discovery source; drop E7-S5's apieco item.
