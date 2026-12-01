---
phase: 03-tenant-scoped-data
plan: 06
subsystem: chassis
tags: [chassis-http, etag, if-match, problem, deadline]
requires: ["03-02"]
provides:
  - "chassis-http setEtag(reply, version) and ifMatch(request)"
  - "CHASSIS_PROBLEM (Symbol.for 'chassis.problem') structural marker mapped to Problems"
  - "CHASSIS_DEADLINE (Symbol.for 'chassis.deadline') absolute deadline on verified requests"
affects: [03-08, 03-12, 03-15, 03-16]
key-files:
  created:
    - "chassis:packages/chassis-http/src/etag.ts"
    - "chassis:packages/chassis-http/test/etag.test.ts"
    - "chassis:.changeset/03-06-etag-if-match.md"
  modified:
    - "chassis:packages/chassis-http/src/error-handler.ts"
    - "chassis:packages/chassis-http/src/deadline.ts"
    - "chassis:packages/chassis-http/src/index.ts"
    - "chassis:packages/chassis-http/test/deadline.test.ts"
    - "chassis:packages/chassis-http/etc/chassis-http.api.md"
decisions:
  - "D-18 Problem code names: context-names (see For Harry)"
status: complete
commits: 1
actuals:
  tasks: 3
  commits: 1
---

# Phase 3 Plan 06: ETag and If-Match in chassis-http Summary

`chassis-http` now sends strong `ETag` headers, turns a missing `If-Match` into 428 `precondition-required` and a weak, list, `*` or non-numeric one into 412 `precondition-failed`, answers errors carrying a `chassis.problem` marker as Problems, and exposes the request deadline to `db.tx`.

## Result

- Chassis PR: Outer-Pale/chassis#20, squash-merged. Merge SHA `01bcbabf518aefe8b91ae6cb1ea5ddcbfcc13587` on main. CI run `46582039868` (ci) green on the PR head `1166c25`. The branch was one commit; origin/main had moved on by merge time (GitHub merged it cleanly, no conflict, and no second CI run on the merged result was waited for).
- Local: chassis-http tests pass (78 passed, 6 skipped as before); `pnpm --filter @outer-pale/chassis-http check` green after refreshing the API report. `grep 'Symbol.for("chassis.deadline")'` matches one line in `deadline.ts`.
- `ifMatch` accepts only one strong `"<1 to 15 digits>"` and returns a number; the marker mapping copies only status, code and `retryable` (4xx only; any other status falls to the 500 path with its report).
- jit:run: skipped (`jit.js skip`): small additive change, each behaviour pinned by new tests.
- Task 2 (tracer) and Task 3 landed together in one chassis commit (squashed on merge).

## For Harry (one-way)

D-18: the Problem `code` names (and so `type` URIs) become permanent when chassis 0.1.4 (plan 03-18) publishes them. Auto-resolved with `context-names` under D-26/D-14: `precondition-required` (428), `precondition-failed` (412), `idempotency-key-required` (400), `idempotency-in-progress` (409), `idempotency-key-reused` (422). Only the first two are implemented in this plan; the three idempotency names come in plans 03-12 and 03-15.

## Checkpoints auto-resolved (D-14)

- Task 1 checkpoint:decision (D-18 code names): `context-names`, resolved by the orchestrator under D-26.

## Deviations from Plan

None. The plan's `pnpm -C ../chassis` commands were run in the `chassis-p3-06` worktree instead, as dispatched.

## Pending

Nothing on the host. 03-08 (`trx.change`) must put `Symbol.for("chassis.problem")` markers on its 412 and 404 errors and `db.tx` must read `Symbol.for("chassis.deadline")` from the request.

## Self-Check: PASSED

Merge SHA found on chassis main (merge response `01bcbab`); `03-06` files verified through the passing tests and API check.
