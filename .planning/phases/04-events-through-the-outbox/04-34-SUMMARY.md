---
phase: 04-events-through-the-outbox
plan: 34
subsystem: chassis-events
tags: [consumer, retries, parking, gauge, d-26, p-11]
requires: ["04-18"]
provides:
  - "retry timer for parked keys (1 s, 5 s, 30 s, 2 min, jitter, five attempts)"
  - "chassis.events.parked_exhausted code and the second report"
  - "observable gauge chassis.events.parked"
  - "start-up retry of keys parked as an unknown command type"
affects: [04-19, 04-33, 04-20, 04-28]
key-files:
  created:
    - "chassis:packages/chassis-events/src/consumer/retry.ts"
    - "chassis:packages/chassis-events/src/consumer/metrics.ts"
    - "chassis:packages/chassis-events/test/retry.test.ts"
    - "chassis:packages/chassis-events/test/helpers/clock.ts"
    - "chassis:.changeset/04-34-retries.md"
  modified:
    - "chassis:packages/chassis-events/src/consumer/subscribe.ts"
    - "chassis:packages/chassis-events/src/consumer/loop.ts"
    - "chassis:packages/chassis-events/src/consumer/park.ts"
    - "chassis:packages/chassis-events/src/consumer/codes.ts"
    - "chassis:packages/chassis-events/src/index.ts"
    - "chassis:packages/chassis-events/etc/chassis-events.api.md"
    - "chassis:packages/chassis-events/etc/event-codes.md"
    - "chassis:packages/chassis-events/test/{checks,consumer,parking}.test.ts"
decisions:
  - "The attempt count is chassis_parked.attempts; the timer state is in memory and resumes from the stored count after a restart"
  - "A database failure before the handler starts is not an attempt; the key is looked at again after about 5 s"
  - "Gauge name chassis.events.parked stays reversible (OQ-10)"
status: complete
commits: 1
plan_head_before: acccedd3e3308c0cba5f6626f162dad382abedc3
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 14000
  tasks: 2
  commits: 1
requirements-completed: [EVT-03]
---

# Phase 4 Plan 34: Consumer, part 3b Summary

Parked keys are now retried on a timer outside the Kafka loop, with a second report at exhaustion, a gauge of parked keys, and a start-up retry of keys parked as an unknown command type. All code is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 1` counts Setpiece commits).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/45 (Linear OUT-287), squash-merged
- Merge SHA on chassis main: c04f4c4fe292ebf8f7d9c84ee27339335aceb336 (branch head 0a86ea3)
- CI run: 46613836068 (job `check` 142525622123), success on the first run. Log lines read through REST: `test/retry.test.ts (6 tests)`, `test/parking.test.ts (8 tests)`, `test/consumer.test.ts (9 tests)`, `test/checks.test.ts (17 tests)`; chassis-events 73 passed.
- Local: `pnpm build`, both `tsc` projects, `pnpm check` (publint, attw, API Extractor with the report refreshed) green. Container suites ran in CI only.
- JiT: skipped through `jit.js skip` (executor has no subagent tool), stated in the PR body. Phase-level JiT runs in the ship plan.
- Worktree `/home/user/chassis-p4-34` and the local branch removed.

## The schedule as built

- `RETRY_SCHEDULE_MS = [1000, 5000, 30000, 120000]`, `MAX_ATTEMPTS = 5`, `RETRY_JITTER = 0.2` (wait x (1 + (2r - 1) x 0.2), r from the injectable random). Exported with `RetryClock` and `RetryOptions`; `SubscribeOptions.retries` takes `{ clock, random }`.
- The park itself is attempt 1 (`attempts` = delivery count, normally 1). The wait after attempt n is `RETRY_SCHEDULE_MS[n-1]`. A record parked on its third delivery starts at attempts 3, so it gets two retries (30 s, 2 min).
- One attempt = one `db.tx` in the head record's tenant with the message context: key lock, re-read head (a changed head restarts), inbox first (handled already: row cleared, no handler), handler lookup by (topic, type), schema check, handler, inbox row, parked row deleted; then the next parked record of the key is tried. Order is `parked_at, kafka_partition, kafka_offset`.
- A failure is counted in its own transaction under the lock (`attempts + 1`, `last_error`). The fifth count writes one `chassis.events.parked_exhausted` log line and one exception report through `reportLogger`; the key stays parked and gets no timer. Retries make no report. Test `retries on the schedule, then exhausted` counts exactly two reports (first park and exhaustion) and none from the retries between.
- The first park and every record appended behind call `onParked(key)` (new optional `LoopDeps` field), which schedules the key if no timer, running attempt or scheduling is open for it.
- Start-up (`subscription.start()`, after the stream opens and before the loop reads): every parked key of the subscriber is scanned. A head whose `last_error` starts `no handler for command type` (new const `UNKNOWN_COMMAND_ERROR` in park.ts, also used by the loop) is retried at once, even if it had run out of attempts; other keys are scheduled from their stored attempts, and a key at five attempts is not.
- Gauge `chassis.events.parked` (unit `{key}`, attribute `subscriber`): count of distinct parked keys, read from the pool on each collection, removed on `stop()`.

## Deviations from Plan

**1. [Rule 3 - Blocking] `loop.ts` and `park.ts` changed, not in the plan's file list.** The loop needs to tell the retrier a key was parked (`onParked`), and the unknown-command text became one shared constant. No behaviour of the Kafka loop changed otherwise; D-24 holds (no offset moves past an unresolved record; retries run outside the loop and never touch offsets).

**2. [Rule 3] Existing consumer tests now pass `retries: { clock: manualClock() }`.** Without it the 1 s real timer would re-run poison handlers inside tests that assert on `ran` and attempt counts. New helper `test/helpers/clock.ts`. Assertions are unchanged.

**3. No `seq` column.** The plan says "seq order"; `chassis_parked` has none. Order is `parked_at, kafka_partition, kafka_offset`, which for one key is the order parked.

**4. Reads use `db.pool.query`.** The chassis tables hold no tenant rows, so discovery (head row, key scan, gauge) needs no tenant; handler transactions use the record's own tenant.

**5. Not an attempt: database failures.** An error before the handler starts (database down, lock timeout) reschedules after about 5 s without counting, mirroring the loop's rule; only a handler failure, an unknown command or a schema failure counts. This narrows the 04-18 limit (a database outage parking a record) at the retry stage, as 04-18 hoped.

**6. Gauge test uses a hand-made meter provider** (no `@opentelemetry/sdk-metrics` in the catalog, and none added). It runs the registered callbacks by hand.

**7. Verify commands use REST** (`gh api` runs, jobs and job logs) in place of `gh run list` and `gh run view`; CI runs on pull requests, so the PR was opened before the CI wait. Tasks 1 and 2 shared one commit and one PR; the tracer gate was met by the green run carrying the full file (`retried after 1 s and handled` passed).

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing for Harry. Linear OUT-287 is for the orchestrator to close. No tags needed. Known limits: the schedule is in memory, so after a restart a key resumes at the wait following its stored attempts (not the remaining time of the old wait); `message.key` for a retried record is the partition key, which equals the Kafka key whenever the producer set one (the outbox always does).

## Known Stubs

None.

## Threat Flags

None beyond the plan's register. T-04-94: exact report count asserted in `retries on the schedule, then exhausted`. T-04-95: every attempt takes `keyLock` and reads the inbox first (`in order on retry`, `retried after 1 s and handled`).

## Self-Check: PASSED

- chassis PR 45 merged at c04f4c4; CI run 46613836068 success; `retry.test.ts` passed with 6 tests.
