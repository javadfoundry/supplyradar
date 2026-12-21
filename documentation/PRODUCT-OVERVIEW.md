# SupplyRadar — Product Overview

Status: Draft v0.1 · 2026-12-21 · Owner: product/engineering

## 1. One-line definition

SupplyRadar turns scattered, raw information about Iranian wholesalers, manufacturers and suppliers into a **verified, structured supplier database** and a **specialised sourcing CRM** for small teams.

## 2. The problem

Teams that buy goods in bulk in Iran (traders, retailers, workshops, online shops) source suppliers through many channels at once: Google, maps, B2B marketplaces, classifieds, Telegram/Bale/Eitaa channels, WhatsApp groups, company websites, word of mouth, and spreadsheets passed around. The result:

- Information is scattered and not comparable (different names for the same business, many phone numbers, no source).
- The same supplier is found again and again by different people.
- Nobody knows who contacted whom, what price was quoted, and when.
- Price comparison lives in chat messages and personal notes.
- Raw search results are mistaken for trusted suppliers.

## 3. The product idea

```
Define need → Automated search → Discover lead → Extract data → Review & approve
   → Record in CRM → Contact & follow up → Request price → Compare & report
```

SupplyRadar owns the whole loop, not only the "search" step. The valuable asset is not a list of search results; it is a **workspace-owned supplier database with provenance** (where every fact came from, and when) plus the **relationship history** around it.

## 4. Who uses it

| Persona | Needs | Primary roles in app |
|---|---|---|
| Sourcing owner / manager | Defines projects, decides which suppliers are approved, sees team performance and price comparisons | Owner, Admin |
| Researcher | Runs campaigns, reviews raw leads, cleans data | Researcher |
| Sales / procurement agent | Calls and messages suppliers, logs outcomes, requests quotes, follows up | Sales |
| Analyst | Compares prices, builds reports, exports data | Analyst |
| Stakeholder | Read-only visibility | Viewer |

Team size target: 1 – 15 people per workspace. A deployment may host many workspaces (multi-tenant), but each is small.

## 5. Core concepts (glossary)

| Term | Meaning |
|---|---|
| **Workspace** | A team's isolated data space. All business data belongs to exactly one workspace. |
| **Project** | One sourcing need, e.g. "20 bulk fabric suppliers in Tehran able to ship to other cities". |
| **Campaign** | A configured automated search inside a project (keywords × cities × sources). Can be one-off or recurring. |
| **Campaign run** | One execution of a campaign. |
| **Source / Connector** | A discovery channel (Excel import, company website, web search provider, …). Each connector declares what it is allowed and able to do. |
| **Raw result** | Immutable record of what a connector returned, with source URL and fetch time. Never edited. |
| **Lead** | A *candidate* business extracted from one or more raw results. **Unverified.** Lives in the review queue. |
| **Supplier** | A business that a human has **approved** into the workspace's supplier database. |
| **Evidence** | A concrete, quotable piece of source data supporting a claim (e.g. the text span that mentions "wholesale" and a phone number). |
| **Provenance** | For every supplier field: which source(s) provided it and when. |
| **Pipeline** | The per-project stages a supplier moves through (Candidate → Contacted → Quote received → Approved…). |
| **Quote** | A price received from a supplier for a product at a date, with unit, minimum order, validity. |

### Lead ≠ Supplier (hard rule)

Discovered data **never** enters the supplier database automatically. A lead becomes a supplier only through an explicit, audited *promotion* by a user with permission. Rejected and duplicate leads are retained (to avoid re-reviewing them) but excluded from the CRM.

## 6. Product principles

1. **Evidence over assertion.** No score, label or "trust" claim is shown without the evidence behind it. We do not publish a "credibility score". We show *quality signals* with their evidence, and humans rate suppliers.
2. **Human in the loop.** Automation proposes; people decide.
3. **Compliance by design.** Each connector declares its access mode and terms status. We do not assume any platform allows automated access. Unverified or prohibited sources are marked **Not Implemented / Restricted** in the UI.
4. **Honest status.** A feature whose UI exists but whose backend does not is labelled as such. Never fake success.
5. **Own your data.** Excel/CSV in and out, backups, no lock-in.
6. **Small and operable.** One deployable codebase, one database, one worker, runnable on a single VPS by a single developer.
7. **Persian first.** Persian RTL UI, Jalali dates, Persian-aware text normalization and search; English code and docs.

## 7. What the product is NOT (v1)

- Not a marketplace or an ordering/payment system.
- Not an automated outreach / bulk messaging tool. v1 *records* communication; it does not send messages to suppliers.
- Not a company-credit-rating service.
- Not a general web scraper. Connectors are purpose-built, rate-limited and policy-gated.

## 8. Success looks like

- A team defines a sourcing need and, within one working session, has a reviewed shortlist with sources and contacts.
- The same supplier is never entered twice by accident.
- Every supplier shows who spoke to them last, what they said, and the latest quoted prices.
- A price-comparison report for a product can be produced in under a minute.

See `PRD.md` for functional requirements and acceptance criteria.
