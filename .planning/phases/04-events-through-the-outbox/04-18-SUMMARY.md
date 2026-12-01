---
phase: 04-events-through-the-outbox
plan: 18
subsystem: chassis-events
tags: [consumer, parking, kafka, heartbeat, d-24]
requires: ["04-15", "04-13", "04-01"]
provides:
  - "parking per key, third-delivery rule and parking-failure hold in chassis-events"
  - "parking event codes"
affects: [04-34, 04-19, 04-33, 04-20, 04-28]
key-files:
  created:
    - "chassis:packages/chassis-events/src/consumer/park.ts"
    - "chassis:packages/chassis-events/src/consumer/lock.ts"
    - "chassis:packages/chassis-events/test/parking.test.ts"
    - "chassis:.changeset/04-18-parking.md"
  modified:
    - "chassis:packages/chassis-events/src/consumer/loop.ts"
    - "chassis:packages/chassis-events/src/consumer/subscribe.ts"
    - "chassis:packages/chassis-events/src/consumer/codes.ts"
    - "chassis:packages/chassis-events/etc/event-codes.md"
    - "chassis:packages/chassis-events/etc/chassis-events.api.md"
    - "chassis:packages/chassis-events/test/checks.test.ts"
    - "chassis:packages/chassis-events/test/consumer.test.ts"
decisions:
  - "A handler failure parks at the first failure; retries before parking are plan 04-34"
  - "The delivery count is taken once per delivery from Kafka, not once per in-place retry"
  - "Inbox read comes before the parked-key check, so an already handled record is a duplicate even when its key is parked"
  - "Parking reason is stored in chassis_parked.last_error (the table has no reason column); `behind` rows start with 'behind'"
status: complete
commits: 1
plan_head_before: b9b116e2f035fb5985bbfc8f69be0c57110b91aa
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 17000
  tasks: 3
  commits: 1
requirements-completed: [EVT-03]
---

# Phase 4 Plan 18: Consumer, part 3 Summary

`subscribe(...)` now parks instead of holding. A failing handler, an unknown command, a payload that fails its schema and a record on its third delivery are parked per key; later records of a parked key are appended behind it in order; other keys keep flowing. If parking itself fails, the loop holds that record, commits no offset and retries with backoff. All code is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 1` counts Setpiece commits).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/44 (Linear OUT-271), squash-merged
- Merge SHA on chassis main: 8e7e6493d764e15b5b41317803fbae29efd0a315 (branch head 0e66482)
- CI run: 46612189747, success on the first run. Log lines (read through REST): `test/parking.test.ts (8 tests)`, `test/checks.test.ts (17 tests)`, `test/consumer.test.ts (9 tests)`.
- Local: `pnpm build`, `tsc -p tsconfig.test.json`, `pnpm check` (publint, attw, API Extractor, report refreshed) green. Container suites ran only in CI (no Docker here).
- JiT: skipped through `jit.js skip` (executor has no subagent tool); stated in the PR body. Phase-level JiT runs in the ship plan.
- Worktree `/home/user/chassis-p4-18` and the local branch removed.

## RESEARCH assumption A2: PROVEN in CI

Does the consumer keep heartbeating while one record is held? Yes. Case `parking-failure-pauses-partition` uses `sessionTimeout` 6000 ms and `heartbeatInterval` 1000 ms (test hooks), revokes `insert` on `chassis_parked` from `sample_app`, and holds a failing record for 15 s (2.5 times the session timeout). It asserts, from the Kafka consumer's own events: at least 6 `consumer:heartbeat:end` events during the hold, no `consumer:group:rebalance`, `consumer:group:lost` or `consumer:group:join`, the same `memberId` before and after, and the handler not run for the record behind it. After the grant returns, the same member commits both offsets (an expired session would have refused the commit). The heartbeat is a timer inside `@platformatic/kafka`'s Consumer, independent of reading the stream. Run 46612189747: passed in 18970 ms.

## D-24 invariant as built

No Kafka offset is committed past a record that is not handled, parked or dropped. Case `no offset past an unresolved record` samples the group's committed offset four times while parking fails: always 0, the next record (another key) is not handled and no inbox row exists; after the grant returns, both offsets commit, A is parked, B is handled and there is one exception report. The loop is serial, so nothing is read past the held record either. Still listed for Harry's confirmation in HARRY-ACTIONS (D-24) and plan 04-30.

## Parking codes (D-25)

| Code | Where | Outcome |
|------|-------|---------|
| `chassis.events.parked` | handler failed (`reason: handler-failed`), third delivery (`third-delivery`), behind a parked key (`behind`) | parked |
| `chassis.events.unknown_command_parked` | unknown command type on `cmd.<me>` | parked |
| `chassis.events.schema_invalid_parked` | payload not JSON or fails the highest revision | parked |
| `chassis.events.parking_failed` | the parked row could not be written (error level) | held and retried |

Documented in `etc/event-codes.md` (the existing test `every event code is documented` ties it to `EVENT_CODES`). Log lines carry ids, code and `reason`, never the payload (test `missing-field-parked-on-receipt` asserts the payload is absent).

## How it works (for 04-34, 04-19, 04-20)

`attempt()` order is now: delivery count (once per delivery) -> 1a sender/type (drop) -> 1b unknown type (event/audit skipped; command becomes a `Problem`) -> 1c schema (becomes a `Problem`) -> ONE transaction in the record's tenant: `keyLock` (`pg_advisory_xact_lock(hashtext(subscriber || ':' || key))`, bound parameters) -> inbox read (duplicate: clear delivery) -> `isParked(subscriber, key)` (append with last_error `behind a parked record of the same key`, no handler) -> `deliveries >= 3` (park, no handler) -> `Problem` (park) -> handler, inbox row, delivery row cleared. A throw from the handler, or from the commit after the handler started, rolls the transaction back; the record is then parked in a fresh transaction (`parkInFreshTx`: key lock, inbox re-check so a record that was in fact handled is not parked, `insert ... on conflict do nothing`, delivery row deleted). Errors before the handler starts (database down) are still retried in place. `parkWithRetry` retries a failed park with a wait of `retryDelayMs` doubling up to 32 times that (cap 30 s) through the injected `sleep`. The partition key is the record's Kafka key (the outbox writes `ce_subject`), falling back to `ce_subject`. Stored: headers as a JSON object of strings, body as JSON (raw text as a JSON string if it is not JSON), `attempts` = delivery count, `last_error` truncated to 1000 characters. No inbox row is ever written for a parked record (R2-D8).

New public surface: optional `SubscribeOptions.reportLogger` (a chassis-core `ChassisLogger`). When given, each first park writes one exception report through `reportException` with context kind `message`, event = the code, tenant and correlation id from the envelope; a record appended `behind` is not a new failure and has no report. New internals: `PARK_AT_DELIVERY`, `partitionKeyOf`, `isParked`, `writeParked`, `parkInFreshTx`, `keyLock`; test hooks `sessionTimeoutMs`, `heartbeatIntervalMs`, `onConsumer` on `subscribeWith`.

## Deviations from Plan

**1. [Rule 1 - Bug] Delivery count taken once per Kafka delivery.** 04-13 counted at every in-place retry. With the third-delivery rule that would park a healthy record after two database errors, without ever running its handler. The count now lives in a per-record state and is taken once; a process crash and redelivery still counts again (the P-8 case).

**2. Existing tests rewritten (Rule 3).** 04-13/04-15 tests that asserted hold-and-retry for a failing handler (`failing record holds the loop`), a schema failure (`schema-on-receipt`) and an unknown command (`unknown command stays held`) now assert parking. `handler-publish-atomic-with-inbox` asserts one attempt and one parked row. Same cases, new outcome, as the plan intends ("Remove 04-13's hold-and-retry for handler failures").

**3. Reason is in `last_error`.** `chassis_parked` has no `reason` column and the migration is not changed here (04-01 is merged), so the reason text goes in `last_error`, as `behind a parked record of the same key` for appended rows.

**4. Plan said "park in a fresh transaction" for every park.** Unknown command, schema failure, third delivery and behind are parked inside the handling transaction, because no handler ran and there is nothing to roll back; only a handler failure uses the fresh transaction. Outcome is the same.

**5. Eight cases, not seven.** `parking.test.ts` has 8 tests (the plan's 6 behaviours plus the tracer and a third-delivery-with-inbox-row case).

**6. Verify commands use REST** (`gh api repos/Outer-Pale/chassis/actions/runs/...` and job logs) in place of `gh run list` and `gh run view`. CI runs on pull requests, so the PR was opened before the CI wait. Tasks 1 to 3 shared one commit and one PR; the tracer gate was met by the green run carrying the full file (`poison key parks alone` passed).

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing for Harry beyond the D-24 confirmation already listed. Linear OUT-271 is for the orchestrator to close. Known limit for 04-34: a handler error that is really a database outage parks the record (and, while the database is down, parking itself fails and the loop holds); 04-34's retries before parking narrow this.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register. T-04-53: `poison key parks alone`. T-04-54: `third delivery parks without the handler`. T-04-55: `appended behind with no inbox row`, `no offset past an unresolved record`, `parking-failure-pauses-partition`.

## Self-Check: PASSED

- chassis PR 44 merged at 8e7e649; CI run 46612189747 success; `parking.test.ts` passed with 8 tests.
