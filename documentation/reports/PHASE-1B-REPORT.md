# SupplyRadar — Phase 1b (Queue runtime) report

Date: 2026-12-23 · Status: **exit criteria met**

## 1. Exit criteria

| Criterion | Result | Evidence |
|---|---|---|
| Kill-and-resume integration test | **Pass** | A separate worker process takes a job, writes its effect and is killed (SIGKILL). A second worker re-runs it: `job_runs` attempt 2 `succeeded`, effect exists once |
| Worker heartbeat shown | **Pass** | Dashboard card (active/inactive, last heartbeat, last processed job); E2E asserts "active" against the Docker stack |

## 2. What was built

- `src/modules/jobs`: queue definitions, `enqueue` (transactional, deduplicated), handler wrapper (envelope and payload validation, `job_runs` status, retry / dead-letter, time-limit signal), heartbeat, owner-only queue setup.
- Tables `job_runs` (forced RLS) and `worker_heartbeats` (global); migration `0002_jobs`.
- `src/worker/index.ts`: real worker (replaces the placeholder), `maintenance.heartbeat` every minute, graceful shutdown.
- `pnpm db:migrate` now also installs pg-boss, creates queues and grants `wf_app`. `/api/ready` checks the queue schema.

## 3. Decisions and dependencies

ADR 019. Spike result recorded in `JOB-QUEUE.md`. New dependency: `pg-boss` 12.43.0 (already in the `TECH-STACK.md` budget).

## 4. Tests

- `pnpm verify`: unit 8 files / 52 tests passed.
- `pnpm test:int`: 3 files / 32 tests passed (rollback removes job and `job_runs`, validation, dedupe per workspace, success, retry, exhausted retries, permanent failure, kill-and-resume, heartbeat staleness, RLS on `job_runs`).
- `pnpm e2e` against the Docker stack: 1 passed. Over ~3 minutes the worker processed the cron heartbeat three times as `wf_app`, with no errors in worker or database logs; SIGTERM stop 0.3 s.

## 5. Not done / limits

- **No product job uses the queue yet**: the tenant path (`enqueue` + `job_runs`) is exercised by tests only; `maintenance.heartbeat` is the one real job.
- If a worker dies on a job's last allowed attempt, its `job_runs` row can stay `running`: the orphan reaper is Phase 8.
- Dead-letter queues have no viewer or redrive yet (Phase 8).
- The time limit is cooperative: a handler must honour `job.signal`.
- `WORKER_ENABLED_QUEUES`, job progress reporting and cancellation are not implemented.
- Jobs write no audit events (audit arrives in Phase 2).

## 6. Next phase

**Phase 2 — Members & audit** (invitations, roles, member management, `audit_events`, settings).
