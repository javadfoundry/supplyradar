# SupplyRadar — Phase 2 (Members and audit) report

Date: 2026-12-23 · Status: **backlog acceptance criteria met**

## 1. Acceptance criteria

| Story | Result | Evidence (integration tests unless noted) |
|---|---|---|
| E2-S1 Invitations | Pass | Single use (also under concurrent accept), expired, revoked and unknown links rejected; E2E invite → register → accept |
| E2-S2 Member management | Pass | Role change, removal, ownership transfer; last Owner protected; only an Owner can touch Admin/Owner |
| E2-S3 Audit log | Pass | `wf_app` cannot UPDATE, DELETE or TRUNCATE; every P1–P2 workspace mutation is recorded; filters; no row on failure or no-op |
| E2-S4 Settings page | Pass | Name, Rial/Toman, retention; AI toggle disabled and labelled not implemented; E2E |
| E2-S5 Permission matrix | Pass | Role × action against the real services |

## 2. What was built

- `src/modules/audit` (record, list, redact); `src/modules/workspace` members and settings services.
- `platform/auth`: invitations, member operations, auth events, invitation-accept rate limit.
- Pages `/settings`, `/audit`, `/invite/[token]`; `?next=` after login limited to invite paths.
- Migration `0003_audit_and_invitations`: `audit_events` (forced RLS, INSERT/SELECT only), `auth_events` (global), `invitation.token_hash`.

## 3. Decisions and dependencies

ADR 020–022. No new dependencies.

## 4. Tests

- `pnpm verify`: unit 9 files / 60 tests passed.
- `pnpm test:int`: 4 files / 56 tests passed.
- `pnpm e2e`: 2 passed, locally and against a fresh Docker stack. The only warning in container logs was the deliberate wrong-password step.
- Settings and audit pages checked by screenshot at 1200 px.

## 5. Not done / limits

- Retention is stored only; nothing purges data yet.
- No email delivery: the inviter copies the link. The optional email is a note and does not restrict who may accept.
- Invitation tokens are in the URL path, so a reverse proxy with access logging would record them.
- `auth_events` has no viewer and no retention job.
- `audit_events` is not partitioned; the audit date filter takes Gregorian dates and the diff is shown as raw JSON.
- Still no password reset, two-factor login or "sign out everywhere"; narrow layouts untested.

## 6. Next phase

**Phase 3 — Projects and products** (`ROADMAP.md`).
