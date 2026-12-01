---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 13
subsystem: chassis
tags: [deadline, abort-signal, 504, pagination, hmac]
requires: ["02-12"]
provides:
  - "chassis:packages/chassis-http installDeadline, requestSignal, deadlineSpent, encodePageToken, decodePageToken"
  - "request.budgetMs now carries 0 (a spent budget); http() installs the deadline hook after token verification"
affects: [02-14, 02-15, 02-17, 02-25]
key-files:
  created:
    - "chassis:packages/chassis-http/src/deadline.ts"
    - "chassis:packages/chassis-http/src/pagination.ts"
    - "chassis:packages/chassis-http/test/deadline.test.ts"
    - "chassis:packages/chassis-http/test/pagination.test.ts"
    - "chassis:.changeset/deadline-pagination.md"
  modified:
    - "chassis:packages/chassis-http/src/auth/verify.ts, error-handler.ts, http.ts, index.ts"
    - "chassis:packages/chassis-http/etc/chassis-http.api.md"
decisions:
  - "Signal accessor is `requestSignal(request)`, not `request.signal`: Fastify 5 already has a read-only `request.signal` (client disconnect). requestSignal returns AbortSignal.any of the deadline and that one"
  - "Deadline = min(x-chassis-budget-ms, route timeoutMs). Budget 0 answers 504 `deadline-exceeded` (retryable false) before the handler. A later expiry aborts the signal; a handler rejecting with it is mapped to 504 in the error handler with no report, and one that ignores the signal is answered 504 by a timer"
  - "x-chassis-budget-ms is parsed as /^\\d{1,9}$/ (0 allowed, empty string ignored); 02-12 parsed positive integers only, which made 0 undefined"
  - "Page token = base64url(cursor).base64url(HMAC-SHA256), compared with timingSafeEqual; invalid gives 400 Problem `invalid-page-token`. The helpers take the key as a string argument"
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
plan_head_before: a8a6f79033a2ac5c737c156c93b6cbe8cd91d8f5
plan_head_after: 9ffb913f1d86fbe1b7ff7e2e064b1b8761397801
actuals:
  tokens: 9000
  tasks: 2
  commits: 2
---

# Phase 2 Plan 13: Request deadline and signed pagination Summary

A verified request's `x-chassis-budget-ms` (0 included) and the route's `timeoutMs` become an abort signal, a spent budget answers 504 without calling the handler or reporting, and `encodePageToken` / `decodePageToken` sign cursors with HMAC-SHA256.

## Chassis delivery (Outer-Pale/chassis)

- Branch `claude/02-13-deadline-pagination`, PR #11, squash-merged as `9ffb913f1d86fbe1b7ff7e2e064b1b8761397801` after `ci` was green. Branch commits: `feat(http): request deadline...` (task 1, tracer) and `7b8b818` (task 2).
- No version bump (0.1.2 is cut by 02-14); patch changeset queued.

## Checks run

- `pnpm test` in `packages/chassis-http`: 40 passed in 6 files (6 deadline, 3 pagination). `pnpm check` passed after the API report refresh.
- Deadline: budget 0 with a valid token gives 504, handler count 0, report count 0; budget 0 with no or a bad token gives 401; a 100 ms budget aborts a handler waiting on the signal (504, no report); a handler ignoring the signal still gets 504; no header uses the route `timeoutMs`; an empty header is ignored.
- Pagination: round-trip (including non-ASCII), every single-character change of a token refused with 400 `invalid-page-token`, other key and malformed shapes refused. `grep -c timingSafeEqual` prints 2.

## Checkpoints auto-resolved (D-14)

None. No new package.

## Deviations from Plan

**1. [Rule 3 - Blocking] `req.signal` is taken.** Fastify's own getter; see decisions (`requestSignal`).

**2. [Rule 1 - Bug] 02-12's budget parser dropped 0.** `verify.ts` now accepts 0; the existing correlation/budget test (5000) still passes.

**3. [Rule 3] Key not read through `readSecret`.** `chassis-core` does not export it; secrets reach a service through `loadConfig`. The helpers take the key as an argument, which the service gets from a declared secret setting. No core API change.

**4. `jit:run` skipped by decision** (triage said run; the new tests pin each behaviour and the generator agent is not available in this run). Recorded in the PR body.

## Pending

- Kong replacing the budget header and the end-to-end 504 are host evidence (02-25). Services (02-15, 02-17) get the deadline automatically through `http()`; onward calls should pass `requestSignal(request)`.

## Known Stubs

None.

## Threat Flags

None. T-02-39: budget read only after verification (tested with 401 precedence). T-02-40: HMAC with constant-time compare. T-02-SC: no new package.

## Self-Check: PASSED

`deadline.ts`, `pagination.ts` exist in chassis main at `9ffb913`.
