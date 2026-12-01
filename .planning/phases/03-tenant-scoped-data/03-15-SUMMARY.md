---
phase: 03-tenant-scoped-data
plan: 15
subsystem: chassis-http
tags: [idempotency, lock-timeout, 409, 23505, afterCommit]
requires: ["03-12"]
provides:
  - "chassis-db: idempotency store begin/complete/release; db.tx calls hooks.before first and refuses a second tx on an idempotent request (SecondTransactionError)"
  - "chassis-http: running twin 409 idempotency-in-progress, 23505 replay or 422, non-2xx frees the key"
affects: [03-19, 03-20]
key-files:
  created:
    - chassis:packages/chassis-http/test/idempotency-write.test.ts
    - chassis:.changeset/03-15-idempotency-write.md
  modified:
    - chassis:packages/chassis-db/src/idempotency.ts
    - chassis:packages/chassis-db/src/tx.ts
    - chassis:packages/chassis-db/src/index.ts
    - chassis:packages/chassis-http/src/idempotency.ts
    - chassis:packages/chassis-http/src/error-handler.ts
    - chassis:packages/chassis-*/etc/*.api.md
decisions:
  - "The IdempotencyStore seam changed: insert is replaced by begin(trx, scope, hash), complete(trx, record) and release(trx, scope) (unreleased, so no break)"
  - "On 23505 the hook re-reads on a pooled connection and throws an internal IdempotencyReplay; the error handler replays it (it is not exported)"
status: complete
commits: 1
actuals:
  tasks: 2
  commits: 1
chassis_pr: "Outer-Pale/chassis#25"
chassis_merge_sha: 5e5541678bf865f93cbec4ecca90107871e4201a
ci_run_id: 46585871627
---

# Phase 3 Plan 15: Idempotency, part 2 Summary

A twin of a running idempotent request now gets 409 `idempotency-in-progress` within about 100 ms, a twin that lost a commit race replays the winner's response (or gets 422), and any non-2xx or throw leaves no key row.

## Delivery

- Chassis PR Outer-Pale/chassis#25, squash-merged to main as `5e5541678bf865f93cbec4ecca90107871e4201a`. CI run `46585871627` (after merging 03-16's main `e2f7754`) green; log shows `✓ test/idempotency-write.test.ts (9 tests)` on postgres:18. The earlier run `46585545161` on the unmerged branch was also green. `pnpm check` green; API reports in the merge.
- Also run locally on a private PG16 cluster: 9 of 9, and the rest of chassis-http passed.
- `jit:run`: triaged as run, then skipped with a recorded reason (nine barrier tests against real Postgres already pin each rule; generated DB tests need a container).

## Assumption A6: held

`lock_timeout` cut the wait on another transaction's uncommitted unique key: the twin's insert failed `55P03` after 100 ms while the first request was held on a barrier, locally (PG16) and in CI (PG18). The fallback (`insert ... on conflict do nothing`) was not needed.

## How it works

- `db.tx` calls `hooks.before(trx)` after setting tenant and timeout and before the callback. chassis-http's `before` calls `store.begin`, which reads `current_setting('lock_timeout')`, sets `100ms` (local), inserts the key row with null response, then restores the saved value.
- `55P03` gives a `ProblemException` 409 `idempotency-in-progress` (retryable). `23505` gives a read on a pooled connection: same hash replays the stored response via the error handler, a different hash is 422, a row still null is 409.
- `after` calls `complete` (UPDATE with the 2xx response) or, for a non-2xx, `release` (DELETE), so a handler that answers 409 normally frees the key; a throw rolls the row back with the transaction.
- `trx.afterCommit` already ran after commit and before `db.tx` resolves; the test shows the order handler, afterCommit (sees the commit from another connection), response sent, and that it does not run on a throw.
- A second `db.tx` on one idempotent request throws `SecondTransactionError` before taking a connection.

## Deviations from Plan

**1. [Rule 3 - Blocking] Tasks 1 and 2 shared one test file and one commit.** Same as 03-12; no behaviour change.

**2. [Rule 1 - Design] The store seam changed from `insert` to `begin`/`complete`/`release`.** The plan said the `after` hook becomes an UPDATE; `release` was added so a non-2xx response that commits normally (a 409 returned from the callback) leaves no row, which the plan's must-have requires.

**3. The test reads `lock_timeout` through a hand-built compiled query.** chassis-http has no kysely dependency and the lockfile belongs to other plans.

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing needed `harry-msi-server`. Packages are unreleased (0.1.4 is 03-18). The 03-12 summary's note that 03-19 and 03-20 wire `http({ db: createIdempotencyStore(db) })` still holds; they must use one `db.tx` per idempotent route.

## Needs Harry: tags

None.

## Known Stubs

None.

## Self-Check: PASSED

Merge SHA returned by the squash-merge API; CI log line for `idempotency-write.test.ts (9 tests)` seen on the merged-main-equivalent run.
