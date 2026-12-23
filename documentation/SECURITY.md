# SupplyRadar — Security Design

Status: Decided v0.1 · 2026-12-21

## 1. Assets and threats

**Assets**: supplier database and relationship history (commercially valuable), contact data (personal data), pricing/quotes, connector credentials, LLM/API keys, user accounts, audit trail.

| Threat | Example | Primary controls |
|---|---|---|
| Cross-tenant data leakage | Query forgets `workspace_id` | RLS forced on all tenant tables; app DB role without BYPASSRLS; composite FKs; cross-tenant test suite |
| Broken access control | Viewer calls an edit action directly | Server-side `can()` in every service; Server Actions never trust UI state |
| Account takeover | Credential stuffing | Rate limiting, strong hashing, secure cookies, optional TOTP (P2) |
| SSRF via fetchers | Scraped page or user URL pointing to `169.254.169.254`/internal hosts | SSRF-safe HTTP client (§5) |
| Malicious content from sources | XSS in scraped text, prompt injection in pages | Text-only rendering, CSP, LLM isolation (§6) |
| Malicious uploads | Zip bomb xlsx, macro/formula payloads | Size/ratio limits, type sniffing, parse in worker, formula-injection escaping |
| Secrets leakage | API keys in logs/DB dumps | Encryption at rest, redaction, env-only keys |
| Supply chain | Vulnerable/compromised dependency | Small dependency budget, lockfile, `pnpm audit` in CI, Dependabot-style updates |
| Insider misuse | Exporting all suppliers | Role-limited export permission, audit log, export events logged |
| Compliance / ToS | Automated access to a platform whose terms forbid it | Connector policy gating, honest statuses; third-party-Actor connectors carry an explicit risk note; owner decision recorded (PRD Q4) |
| Data loss | Disk failure, bad migration | Nightly backups, restore drills, forward-only reviewed migrations |

## 2. Authentication & sessions

- Better Auth with email+password; passwords hashed with its default memory-hard algorithm (scrypt); minimum length 10; breached-password check optional (offline list, P2).
- Sessions: httpOnly, `Secure`, `SameSite=Lax` cookies; rotation on privilege change; idle and absolute timeouts configurable; "sign out everywhere".
- Login, registration, invitation-accept and password-reset endpoints are rate limited per IP and per account (Postgres token buckets); generic error messages (no account enumeration).
- Invitation tokens: random 256-bit, stored hashed, single use, expire (default 7 days).
- Optional TOTP 2FA for Owner/Admin (P2). Phone-OTP (P2) will include SMS pumping protection.
- CSRF: Server Actions' built-in origin checks; Route Handlers that mutate require same-origin + custom header/token.

## 3. Authorization

### 3.1 Roles

| Role | Intent |
|---|---|
| **Owner** | Everything; transfer/delete workspace; manage Admins |
| **Admin** | Manage members, connectors, all data (workspace settings are Owner-only, see matrix) |
| **Researcher** | Discovery & data quality: campaigns, leads review/promotion, supplier editing |
| **Sales** | Relationship work: interactions, follow-ups, pipeline, quotes, supplier notes |
| **Analyst** | Read everything, build/export reports, edit nothing except saved views/reports |
| **Viewer** | Read-only (no export of contact data) |

### 3.2 Permission matrix (v1)

`●` allowed · `○` allowed on own records only · `—` denied

| Permission | Owner | Admin | Researcher | Sales | Analyst | Viewer |
|---|---|---|---|---|---|---|
| workspace:manage (settings, delete) | ● | — | — | — | — | — |
| member:invite / role:change / member:remove | ● | ● | — | — | — | — |
| connector:configure | ● | ● | — | — | — | — |
| project:create/update/archive | ● | ● | ● | — | — | — |
| project:read | ● | ● | ● | ● | ● | ● |
| campaign:create/run/cancel | ● | ● | ● | — | — | — |
| campaign:read | ● | ● | ● | ● | ● | ● |
| lead:review (approve/reject/merge) | ● | ● | ● | — | — | — |
| lead:read | ● | ● | ● | ● | ● | ● |
| supplier:create/update | ● | ● | ● | ● | — | — |
| supplier:delete/archive/merge | ● | ● | ● | — | — | — |
| supplier:read | ● | ● | ● | ● | ● | ● |
| contact:read (phones/emails visible) | ● | ● | ● | ● | ● | — |
| interaction/follow_up:create | ● | ● | ● | ● | — | — |
| follow_up:update | ● | ● | ● | ○ (own/assigned) | — | — |
| pipeline:move | ● | ● | ● | ● | — | — |
| quote:create/update | ● | ● | ● | ● | — | — |
| rating:create | ● | ● | ● | ● | ● | — |
| import:run | ● | ● | ● | — | — | — |
| export:run (with contact data) | ● | ● | ● | ● | ● | — |
| report:read/export | ● | ● | ● | ● | ● | ● (no contact data) |
| audit:read | ● | ● | — | — | ● | — |
| ai:use / ai:configure | ● / ● | ● / ● | ● / — | ● / — | ● / — | — / — |
| backup:run / workspace-export | ● | ● | — | — | — | — |

The matrix is a single TypeScript constant; a test snapshot fails the build when it changes without updating this document.

### 3.3 Enforcement points
1. **UI** hides unavailable actions (convenience only).
2. **Service layer**: first line of every use case: `assertCan(ctx, permission)`.
3. **Database**: RLS tenant isolation (§4).
4. **Worker**: jobs run with `ctx.source = "worker"` and the workspace/user that triggered them; handlers re-check that the workspace is active and the job's target belongs to it.

## 4. Tenant isolation at the database

See `DATABASE.md` §7. Summary: every tenant table has forced RLS keyed by `app.workspace_id`; runtime role `wf_app` cannot bypass or alter; `withWorkspace()` sets the variable transaction-locally; unset → no rows. Cross-tenant maintenance uses a separate narrow role/functions. Automated tests attempt cross-tenant SELECT/UPDATE/INSERT as `wf_app` and assert failure.

## 5. SSRF-safe outbound HTTP (`platform/http`)

All connector, website and webhook fetches go through one client that:
- allows only `http`/`https`, ports 80/443 (configurable allow-list);
- resolves DNS itself, rejects private/loopback/link-local/CGNAT/multicast/metadata ranges (v4+v6), and **connects to the validated IP** (prevents DNS rebinding);
- limits redirects (≤ 5) and re-validates each hop;
- enforces connect/read timeouts, max response size (default 2 MB HTML), content-type allow-list;
- sends a descriptive `User-Agent` with contact URL for public-web connectors;
- honors robots.txt (cached per host) and per-host rate limits;
- supports a configured outbound proxy (see PRD Q1) without weakening the checks.

## 6. Untrusted content handling

- **Rendering**: scraped/extracted strings are rendered as plain text only; never `dangerouslySetInnerHTML`. Strict CSP (no inline script, `default-src 'self'`, nonce for required scripts).
- **Prompt injection**: page text is passed to LLMs as *data* in a delimited block; the model has **no tools/actions**, output must conform to a Zod schema, and extracted claims need evidence spans found verbatim in the source text; free-text AI output is treated as untrusted and escaped. AI cannot trigger fetches, writes or messages.
- **Links**: external URLs displayed with `rel="noopener noreferrer nofollow"`; scheme allow-list.
- **Files**: size caps, extension + magic-byte checks, decompression ratio limits for xlsx (zip), parsed in the worker with timeouts; stored outside web root; served via authenticated handler with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.
- **Spreadsheet injection**: on export, cells starting with `= + - @ \t \r` are prefixed with `'`.

## 7. Secrets and cryptography

- Connector/API credentials and bot tokens: AES-256-GCM, random 96-bit nonce, key from `APP_ENCRYPTION_KEY` (32 bytes, base64), ciphertext format `v1:<keyId>:<nonce>:<ct>:<tag>` enabling key rotation by re-encrypt job.
- Secrets never logged; pino redaction paths for `authorization`, `cookie`, `password`, `token`, `apiKey`, credential fields.
- `.env` never committed; `.env.example` has placeholders; production secrets provided to Compose via env file with `0600` permissions.
- TLS terminated by Caddy; HSTS; security headers (CSP, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`).
- DB connections: TLS if DB is not on the same Docker network.

## 8. Audit logging

Audited actions (non-exhaustive): login/logout/failed-login summaries, member invite/role change/remove, connector configure/enable, project/campaign create/run/cancel, lead approve/reject/merge, supplier create/update/archive/merge/promote, import commit, export run (with filters + row count), pipeline stage changes, quote changes, settings changes, AI configuration changes, backup/restore events.
`audit_events` is append-only for the runtime role, written in the **same transaction** as the change, includes actor, request id, IP, and a before/after diff (sensitive fields redacted). Entity-level history views read from it.

## 9. Privacy and data protection

- Contact details of businesses (often individuals' mobile numbers) are treated as personal data. Controls: provenance for every contact point, **do-not-contact** flag that blocks outreach features and is respected on re-import, retention settings, deletion workflow ("erase supplier" removes contact data, keeps an anonymized audit stub).
- Collect only what is needed for sourcing; no scraping of private or login-gated content; no collection from private groups.
- LLM calls minimize data: send the extracted text excerpt, not whole workspace data; provider selection per workspace; AI can be disabled entirely.
- Legal posture: the owner confirmed on 2026-12-21 that the legal position for collecting business contact data is acceptable. A data-processing/legal review before any **public/SaaS** launch remains a roadmap item (not a code task).
- Local deployment: the database and uploads live on the owner's disk — use full-disk encryption and OS account protection; backups must be encrypted when copied off-machine.

## 10. Compliance posture for sources

Each connector must have a **policy record** (`access_mode`, `terms_url`, `terms_reviewed_at`, `automation_allowed`, `notes`). The engine refuses to run a connector whose policy does not permit automated access (`blocked` task, visible in UI). Connectors are never enabled by default. Details and current statuses: `INTEGRATIONS.md`.

## 11. Operational security

- Least-privilege DB roles; separate migration role.
- Dependency hygiene: lockfile, `pnpm audit` in CI, pinned majors, review of new dependencies.
- Container: non-root user, read-only root filesystem where possible, no secrets in image layers, minimal base image.
- Backups encrypted when leaving the host; restore drill each quarter (documented checklist).
- Incident basics: how to revoke sessions, rotate `APP_ENCRYPTION_KEY`, rotate DB passwords, disable a connector globally (`CONNECTORS_DISABLED` env) — runbook in Phase 11.

## 12. Security test plan (automated)

1. Cross-tenant matrix test through `wf_app` for every tenant table (read/insert/update/delete).
2. Permission matrix test: for each role × permission, service call allowed/denied as specified.
3. SSRF guard tests (private IPs, redirects to private IPs, DNS rebinding simulation, IPv6 forms).
4. Upload tests (oversize, wrong magic bytes, zip bomb ratio, formula strings).
5. Auth rate-limit and enumeration tests.
6. Audit completeness tests for the audited actions list.
7. Log redaction test.
