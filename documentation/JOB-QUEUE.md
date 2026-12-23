# SupplyRadar — Job Queue & Worker

Status: Decided v0.1 · 2026-12-21 · Technology: pg-boss 12.x on PostgreSQL 16 (Node ≥ 22.12)

## 1. Goals

Long-running work runs in a separate **worker process**, survives restarts, never depends on an open browser tab or HTTP request, is retried safely, is rate limited, and is visible to users.

## 2. Components

| Component | Responsibility |
|---|---|
| `jobs/queue.ts` (facade) | `enqueue(name, payload, opts)` — the only API modules use. Wraps pg-boss, adds `job_runs` row, validates payload with the queue's Zod schema. |
| pg-boss schema `pgboss` | Durable queue storage (managed by pg-boss; installed by `migrate`). |
| `worker/index.ts` | Starts pg-boss, registers handlers, schedules, graceful shutdown, health. |
| `jobs/handler.ts` (wrapper) | For every job: parse payload → `withWorkspace` context → create/update `job_runs` → run handler → map errors (`RetryableError`, `PermanentError`) → record result. |
| `jobs/rate-limiter.ts` | DB token buckets (`rate_limit_buckets`) for per-connector/per-host limits shared across worker instances. |
| `job_runs` (tenant-scoped) | User-visible history: status, attempts, timings, progress, error. |

**Verified (Phase 1b, pg-boss 12.43.0):** enqueue runs inside the business transaction (`fromDrizzle(tx, sql)`), so the job, its `job_runs` row and the change commit or roll back together. Dedupe uses queue policy `exclusive` with a workspace-prefixed `singletonKey`. `PermanentError` dead-letters immediately; other errors retry. The runtime role runs no DDL: `migrate` installs the `pgboss` schema, creates queues and grants `wf_app`.

## 3. Queues

| Queue | Purpose | Concurrency | Retries / backoff | Timeout | Dedupe key |
|---|---|---|---|---|---|
| `campaign.plan` | build tasks from campaign config | 2 | 3, exp. 30 s | 5 min | `plan:{runId}` |
| `discovery.search` | run one search task on a connector | per connector (default 2) + rate limit | 4, exp. 1 min (cap 30 min); `Retry-After` honoured | 2 min | `task:{taskId}` |
| `discovery.fetch-page` | fetch + store one page | per host 1 | 3, exp. 1 min | 60 s | `page:{urlHash}:{hourBucket}` |
| `extract.lead` | extract from raw result | 4 | 3, exp. 30 s | 90 s (AI: 120 s) | `extract:{rawResultId}:{extractorVersion}` |
| `dedupe.resolve` | entity resolution for a candidate | 2 (serialized per workspace key) | 5, exp. 10 s (lock conflicts) | 60 s | `dedupe:{candidateId}` |
| `score.lead` | compute quality signals | 4 | 3 | 60 s | `score:{leadId}:{evidenceHash}` |
| `import.process` | parse/validate/commit import batch | 1 per workspace | 2 | 30 min (streaming, checkpointed) | `import:{batchId}` |
| `export.generate` | generate export/report file | 2 | 2 | 15 min | `export:{exportId}` |
| `schedule.tick` | find due scheduled campaigns/follow-ups | 1 | 1 | 60 s | cron singleton |
| `followup.remind` | notify about due/overdue follow-ups | 2 | 3 | 30 s | `remind:{followUpId}:{day}` |
| `notify.send` | deliver notification to channel | 4 | 5, exp. 30 s | 30 s | `notify:{notificationId}` |
| `maintenance.*` | retention cleanup, pg-boss maintenance, rate bucket refill, orphan job reaper | 1 | 1 | 10 min | cron singleton |
| `ai.*` (inside extract/score use cases) | budgeted LLM calls | global cap (env) | 2 on 429/5xx with backoff | 120 s | per item |

Numbers are initial defaults, configurable in one `queues.config.ts`; changes are recorded in this table.

## 4. Job lifecycle and `job_runs`

```
enqueue → job_runs(status=queued)
worker picks → status=running, attempt n, started_at
success → status=succeeded
RetryableError → status=retrying (pg-boss re-schedules with backoff)
PermanentError or retries exhausted → status=failed → dead-letter queue (`<queue>.dlq`)
cancel (campaign cancelled) → status=cancelled; running handlers check a cancellation flag between steps
```
Progress for long jobs (imports, campaign runs) is written to `job_runs.progress` (`{ done, total, phase }`) at coarse intervals; the UI polls a Route Handler every few seconds.

## 5. Reliability rules

1. **At-least-once, effect-idempotent.** Handlers must be safe to run twice: unique constraints + `ON CONFLICT DO NOTHING/UPDATE`; deterministic dedupe keys; no "increment" side effects without keys.
2. **No transaction across network calls.** Fetch first, then write in a short transaction.
3. **Timeouts everywhere** (pg-boss `expireInSeconds` + `AbortSignal` inside handlers).
4. **Concurrency limits** at three levels: queue `localConcurrency`, per-connector semaphore, per-host token bucket.
5. **Backoff & politeness**: HTTP 429/503 → respect `Retry-After`; repeated failures open a per-connector **circuit breaker** (task becomes `failed` with `connector_unhealthy` and the run continues).
6. **Dedup of duplicate work**: singleton keys for identical tasks; a re-planned campaign cannot create the same task twice (`unique (run_id, idem_key)`).
7. **Graceful shutdown**: on SIGTERM stop fetching new jobs, let active jobs finish (up to 30 s), then exit; pg-boss expiry returns unfinished jobs to the queue.
8. **Orphan reaper**: maintenance job marks `job_runs` stuck in `running` beyond timeout as failed/retrying consistently with pg-boss state.
9. **Backpressure**: planner enqueues in batches; per-campaign `maxTasks`; global queue-depth alarms visible in System health.
10. **Poison messages**: invalid payloads fail permanently (no retry) and appear in the DLQ view.

## 6. Scheduling

- pg-boss cron schedules for `schedule.tick` (every minute), `maintenance.*`, `followup.remind` (hourly).
- Campaign schedules: `campaigns.schedule_cron` + `next_run_at`; `schedule.tick` (running as `wf_system`) finds due campaigns, creates a `campaign_run` per workspace context and enqueues planning — guarded by a unique `(campaign_id, scheduled_for)` so multiple workers can't double-start.
- Timezone `Asia/Tehran`; cron evaluated in that zone.
- **Local deployment:** the machine may be off or asleep. `schedule.tick` therefore compares `next_run_at` with *now*, runs a **missed schedule once** (not once per missed slot) and then computes the next slot; the UI shows "last ran / next due".

## 7. Worker topology

- v1: one `worker` container (concurrency ≈ CPU×2 for IO-bound work). More instances can be started later; pg-boss and DB token buckets make this safe.
- CPU-heavy tasks (large xlsx parse) run in the same process but stream and yield; if needed later move to `worker_threads`.
- Environment: `WORKER_ENABLED_QUEUES` allows dedicating a worker to certain queues.

## 8. Observability

- Structured log per job: `jobId, queue, workspaceId, attempt, durationMs, outcome`.
- System health page (Owner/Admin): queue depth, oldest waiting job, failures last 24 h, DLQ count, worker heartbeat (`worker_heartbeats` table updated every 15 s).
- Alerts (v1: visible in UI + optional bot notification): DLQ > 0, heartbeat older than 2 min, queue age > threshold.

## 9. Failure modes

| Failure | Behaviour |
|---|---|
| Worker crashes mid-job | pg-boss expiry re-queues; handler idempotent |
| App deploy during run | worker restarts; jobs resume; no user action |
| DB temporarily down | pg-boss errors logged, workers reconnect; no job loss |
| Connector down/blocked | task `failed`/`blocked`, run continues, report shows reason |
| LLM budget exceeded | AI stages skip with `budget_exceeded`; deterministic pipeline continues |
| Duplicate trigger (double click, two workers) | dedupe key / unique constraint prevents duplicate effect |
| Cancel campaign | pending tasks cancelled; running tasks stop at next checkpoint |

## 10. Testing

Integration tests with real Postgres: enqueue → handle → assert `job_runs`; kill-and-resume test (simulate crash by aborting handler, assert re-run without duplicates); retry/backoff using fake timers; rate-limit bucket concurrency test; cancellation test; schedule double-fire test.
