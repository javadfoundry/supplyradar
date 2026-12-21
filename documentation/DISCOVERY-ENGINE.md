# SupplyRadar — Discovery Engine

Status: Decided v0.1 · 2026-12-21

The Discovery Engine converts a sourcing need into reviewed, evidence-backed supplier **leads**. It never writes to `suppliers` except through the explicit promotion step.

## 1. Pipeline stages

| # | Stage | Input → Output | Job queue | Deterministic? |
|---|---|---|---|---|
| 1 | **Plan** | Campaign config → approved keyword set → `search_tasks` | `discovery.plan` | rules + optional AI (human approves) |
| 2 | **Search/Fetch** | task → `raw_results` | `discovery.search`, `discovery.fetch-page` | connector-specific |
| 3 | **Extract** | raw result → candidate fields with evidence | `extract.lead` | parsers first, AI second |
| 4 | **Normalize** | candidate → normalized keys | (inline in 3) | yes |
| 5 | **Resolve (dedupe)** | candidate vs leads/suppliers → create / attach / possible-duplicate | `dedupe.resolve` | yes (+ optional AI adjudication) |
| 6 | **Score** | lead → quality signals + breakdown | `score.lead` | yes (+ optional AI relevance) |
| 7 | **Review** | human approve/reject/merge/defer | UI | human |
| 8 | **Promote** | approved lead → supplier + provenance | service (transaction) | yes |

Every stage is idempotent and re-runnable from stored data; raw results are immutable, everything downstream is derived.

## 2. Campaign model

```ts
type CampaignConfig = {
  products: Array<{ name: string; projectProductId?: string; synonyms?: string[] }>;
  supplierTypes: Array<"wholesaler"|"manufacturer"|"distributor"|"importer"|"retailer_wholesale">;
  geo: Array<{ cityCode: string; includeNearbyKm?: number }>;   // provinces/cities
  connectors: Array<{ connectorId: string; settings?: Record<string, unknown> }>;
  limits: { maxTasks: number; maxResultsPerTask: number; maxLeads: number; maxAiBudgetMicroUsd?: number };
  schedule?: { cron: string; timezone: "Asia/Tehran" };
  language: "fa" | "en" | "both";
};
```
Validated by Zod on every write; the stored JSON is versioned (`configVersion`).

## 3. Keyword expansion and query planning

### 3.1 Rule-based expansion (always available, no AI)
Inputs: product phrase, supplier types, cities. Steps:
1. Normalize the product phrase (`platform/text`).
2. Generate variants: singular/plural-ish forms handled by a **curated suffix list** (ها، ان), spacing/ZWNJ variants (`می‌خواهم` style splits), Arabic/Persian letter variants.
3. Apply **intent templates** per supplier type, e.g.
   - wholesaler: `{product} عمده`, `عمده فروشی {product}`, `فروش عمده {product}`, `پخش {product}`
   - manufacturer: `تولیدی {product}`, `کارخانه {product}`, `تولید کننده {product}`
   - distributor/importer: `پخش {product}`, `واردکننده {product}`, `نمایندگی {product}`
4. Cross with geography: `… {city}`, `… در {city}`; nearby cities optional.
5. Add domain-lexicon synonyms from a workspace-editable dictionary (e.g. `پارچه` ↔ `منسوجات`).
6. Rank by template weight, dedupe on `term_norm`, cap by `limits.maxTasks`.

### 3.2 AI-assisted expansion (optional, P1)
`keyword.expand` use case proposes extra terms (technical synonyms, trade jargon, adjacent products, Latin-script names). Output schema: `{ terms: { text, rationale }[] }`. Terms enter `keyword_sets` as `origin='ai', approved=false`; **the user must approve** them. AI never runs queries by itself.

### 3.3 Planner
For each `(approved term × selected connector × geo)` the planner creates a `search_task` with `idem_key = hash(connector, term_norm, geo, params)`. Re-planning the same campaign is a no-op for existing keys, so recurring runs only add new work (plus optional "refresh after N days" for previously run keys). The planner enforces budgets (`maxTasks`) and skips connectors whose policy blocks automation (creating `blocked` tasks visible in the run report).

## 4. Connector contract

```ts
interface Connector {
  id: string;                                   // "excel-import", "company-site", "web-search:<provider>", …
  displayName: { fa: string; en: string };
  policy: ConnectorPolicy;                      // MANDATORY; see below
  capabilities: {
    search: boolean;            // can answer free-text queries
    fetchPage: boolean;         // can fetch/parse a given URL
    ingestFile: boolean;        // consumes user-supplied files
    manualCapture: boolean;     // accepts user-pasted text/URL
  };
  configSchema: ZodSchema;                       // settings + credentials shape
  rateLimit: { perHostPerSecond?: number; perMinute?: number; concurrency: number };
  search?(task: SearchTask, ctx: ConnectorCtx): AsyncIterable<RawItem>;
  fetchPage?(url: string, ctx: ConnectorCtx): Promise<RawItem>;
  parseFile?(file: StoredFile, ctx: ConnectorCtx): AsyncIterable<RawItem>;
  health?(ctx: ConnectorCtx): Promise<{ ok: boolean; message?: string }>;
}

type ConnectorPolicy = {
  status: "implemented" | "manual_only" | "not_implemented" | "restricted";
  accessMode: "official_api" | "public_web" | "user_provided" | "none";
  automationAllowed: boolean;
  termsUrl?: string;
  termsReviewedAt?: string;       // ISO date; required when automationAllowed
  notes: string;
};

type RawItem = {
  sourceUrl?: string; fetchedAt: string; contentType: string;
  payload: unknown | string;      // stored immutably
  providerIds?: Record<string, string>;
};
```
Rules: connectors only *produce RawItems*; they never write leads or suppliers. The engine wraps every call with policy check → rate limiter → timeout → raw-result persistence → next-stage enqueue. A connector registry file lists all connectors, including **stubs with `status: "not_implemented"`** so the UI is honest.

## 5. Extraction

### 5.1 Deterministic first
Per source type, parsers extract high-precision fields:
- **Phones**: regex over normalized text (Persian digits, separators, `+98`, `0098`, area codes) → libphonenumber validation.
- **Emails, URLs, social handles** (telegram/instagram/bale/eitaa/wa.me links).
- **Structured data**: JSON-LD `Organization`/`LocalBusiness`/`Store`, `tel:`/`mailto:` links, `og:` meta, contact/about page heuristics (`تماس با ما`, `درباره ما`, `آدرس`, `تلفن`).
- **Spreadsheet rows**: mapped columns.
Each extracted value stores `{ field, value, raw span, offsets, extractor, extractorVersion }` in `lead_evidence`.

### 5.2 AI structured extraction (optional, P1)
Used when deterministic parsing leaves gaps (business name, product lines, supplier type, city, wholesale indications in free text).
- Input: cleaned text excerpt (≤ N tokens) + extraction instructions. Output: Zod schema with **required evidence quote per field**.
- **Verification step (deterministic)**: each evidence quote must occur in the source text (after normalization). Fields whose quote isn't found are discarded. This is the guard against hallucination.
- Results carry `extractor='ai'`, model and prompt version; UI marks them "AI-extracted".

### 5.3 What is *never* extracted/asserted
No credit rating, "trusted"/"verified" labels, years in business, or company size unless an explicit source statement is quoted as evidence and shown as "claimed by the supplier's own site".

## 6. Normalization & entity resolution

### 6.1 Keys
See `DATABASE.md` §6 (`name_norm`, `phone_norm`, `domain_norm`, `handle_norm`).

### 6.2 Blocking (candidate generation)
For a new candidate, fetch possibly-matching leads/suppliers by any of:
1. identical `phone_norm` (mobile or landline),
2. identical `domain_norm`,
3. identical `handle_norm` (+kind),
4. identical `email_norm`,
5. trigram similarity on `name_norm` ≥ 0.5 **and** same city/province.

### 6.3 Scoring
Weighted evidence of identity (transparent, stored in `reasons`):

| Signal | Weight (initial) |
|---|---|
| shared phone/mobile | +0.55 each (cap 0.8) |
| shared domain | +0.6 |
| shared social handle | +0.5 |
| shared email | +0.5 |
| name similarity (trigram, after stripping legal words) | up to +0.35 |
| same city | +0.1 |
| conflicting city/province | −0.15 |
| same phone but very different names | flagged "shared switchboard?" (cap and queue for review) |

Decision thresholds (tuned on golden dataset): `≥ 0.85` auto-attach evidence to the existing entity (never auto-merge two suppliers); `0.55–0.85` → `duplicate_candidates` for human decision; `< 0.55` new lead.
Optional AI adjudication (`duplicate.adjudicate`) provides a *suggestion with reasons* for the middle band; humans still decide.

### 6.4 Merge semantics
Merging leads or suppliers: union contact points (dedupe by `value_norm`), keep all provenance rows, record `supplier_merges` snapshot, re-point interactions/quotes/pipeline rows in one transaction, keep the winner's human-entered fields on conflicts.

## 7. Quality signals (not "credibility")

`score` (0–100) is an **estimated lead quality** for prioritizing review, computed from transparent features, each with evidence references:

| Feature | Example evidence | Notes |
|---|---|---|
| Contact completeness | valid phone(s), address, website | from structured fields |
| Product relevance | quoted snippet mentioning the product or close synonym | deterministic keyword match; optional AI judgement with quote |
| Supplier-type signal | quoted phrase `عمده`, `تولیدی`, `کارخانه` | |
| Geographic match | address/city text matches campaign geo | |
| Corroboration | number of independent sources/raw results | |
| Freshness | `last_seen_at`, page modified date if present | |
| Penalties | retail-only wording, no contact, aggregator listing, conflicting data | |

The UI always shows the breakdown ("why this score") and the underlying evidence. The label is *"Estimated lead quality (automated)"*. Suppliers get **human ratings**; the system never fabricates a trust score.

## 8. Review workflow

Queue sorted by score and recency with filters (campaign, source, city, has-phone, duplicates).
Actions: **Approve** (choose project/pipeline stage/assignee/categories) · **Reject** (reason code + note) · **Merge into…** · **Defer** · **Edit before approve**. Bulk approve/reject with confirmation. Every action audited. Rejected leads keep a `rejection_fingerprint` (phones/domain) so recurring campaigns don't resurface them unless new evidence appears.

## 9. Promotion

Single transaction:
1. Lock lead; verify `status in (needs_review)` and permission `lead:review`.
2. Re-run dedupe against suppliers (race protection); if match → return conflict to UI.
3. Insert supplier, contact points (normalized), addresses, offerings from evidence-backed fields.
4. Insert `supplier_sources` rows (one per field/evidence) — provenance.
5. Add `project_suppliers` row at the initial pipeline stage (if project chosen).
6. Mark lead `approved`, set `promoted_supplier_id`; write audit event.

## 10. AI layer

### 10.1 Port
```ts
interface LLMProvider {
  id: string;
  generateStructured<T>(req: {
    useCase: string; promptVersion: string;
    system: string; user: string;                 // user content wrapped as DATA
    schema: ZodType<T>; model: string;
    maxOutputTokens: number; timeoutMs: number; temperature?: number;
  }): Promise<{ data: T; usage: Usage; raw: string }>;
}
```
Adapters: OpenAI-compatible, Anthropic. Selected per workspace via settings; global fallback by env. Provider base URL is configurable (supports local/regional endpoints and proxies).

### 10.2 Use cases (each = prompt file + schema + eval cases)
`keyword.expand` · `lead.extract` · `lead.relevance` · `supplier.categorize` · `duplicate.adjudicate` · `supplier.summarize` · `quotes.compare`.

### 10.3 Rules
1. Validated output only (retry once on schema failure, then fail the item, never guess).
2. Evidence required for factual claims; verified deterministically against source text.
3. Prompt-injection posture: source text is data; system prompt states it must be ignored as instructions; no tools; output constrained.
4. Budgets: per-run and per-workspace monthly cap; stop + report when exceeded.
5. Every call → `ai_runs` row (prompt version, model, tokens, cost, hash, status).
6. AI never overwrites human-edited fields; AI fields are marked and removable.
7. AI disabled ⇒ pipeline still works with deterministic stages.

### 10.4 Evaluation
Golden dataset in `tests/fixtures/ai/` (Persian pages/snippets with expected extraction and duplicate pairs). CI computes precision/recall; prompt or model changes must not regress thresholds. Real provider calls are run only in a manual/nightly eval job; unit/integration tests use recorded responses.

## 11. Assisted manual capture (works for any platform)

For platforms without a compliant automated path (e.g. Telegram posts, WhatsApp, Bale/Eitaa channels, classified ads): the user pastes a URL and/or text (or uploads a screenshot-derived text later) into **Capture**; the engine runs stages 3–8 on it with `connector_id = "manual-capture"`, `source_url` = the pasted link. This gives the team the benefit of extraction/dedupe/provenance without any automated access to the platform.

## 12. Performance & limits

- Task and result limits per campaign; per-host and per-connector rate limits (DB token bucket).
- HTML size cap 2 MB; extraction timeouts; AI excerpt cap.
- Typical campaign: 50–500 tasks → 1–5k raw results → 100–800 leads. Postgres comfortably handles this; recurring runs are incremental.

## 13. Observability

`campaign_runs.stats`: tasks by status, results per connector, new leads, attached evidence, duplicates, blocked tasks, AI calls/cost, durations, error counts by code. Shown in the campaign report and the dashboard.
