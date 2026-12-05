---
phase: 05-permissions
plan: 08
subsystem: chassis-core
tags: [outbound, retries, bulkhead, service-tokens, RES-04, AUTHZ-02]
requires: ["05-06"]
provides:
  - "OutboundSettings and TargetSettings (fixed keys default, openfga, permissions, edgeAuth) in @outer-pale/chassis-core"
  - "createOutbound({ targets, settings, report }) with retries, a 10% retry budget, a bulkhead of 32 and budget-bound timeouts"
  - "serviceTokens({ outbound, service, secret }) with get(audience, tenant)"
affects: [05-10, 05-13, 05-14, 05-16]
key-files:
  created:
    - "chassis:packages/chassis-core/src/outbound/config.ts"
    - "chassis:packages/chassis-core/src/outbound/retry.ts"
    - "chassis:packages/chassis-core/src/outbound/token-source.ts"
    - "chassis:packages/chassis-core/test/outbound-config.test.ts"
    - "chassis:packages/chassis-core/test/outbound-retry.test.ts"
    - "chassis:packages/chassis-core/test/token-source.test.ts"
    - "chassis:.changeset/05-08-outbound-config.md"
  modified:
    - "chassis:packages/chassis-core/src/outbound/client.ts"
    - "chassis:packages/chassis-core/src/outbound/breaker.ts"
    - "chassis:packages/chassis-core/src/outbound/errors.ts"
    - "chassis:packages/chassis-core/src/index.ts"
    - "chassis:packages/chassis-core/test/outbound-breaker.test.ts"
    - "chassis:packages/chassis-core/etc/chassis-core.api.md"
decisions:
  - "Env names: OUTBOUND__<TARGET>__BREAKER__{THRESHOLD,WINDOW_MS,MINIMUM_RPS,HALF_OPEN_AFTER_MS}, OUTBOUND__<TARGET>__BULKHEAD, OUTBOUND__<TARGET>__RETRIES, with TARGET one of DEFAULT, OPENFGA, PERMISSIONS, EDGE_AUTH (the config key is edgeAuth)"
  - "The token source calls the outbound target named exactly edgeAuth. Target names are mapped to settings keys by camelCase (edge-auth and edgeAuth both use the edgeAuth block); any other name uses default"
  - "Service secret file name is the service's choice: the source takes the secret as a string. The 05-20 mount is /run/secrets/chassis/client-secret, so services read that file"
  - "A full bulkhead throws OutboundUnavailable (retryable: true) with reason bulkhead full; it is not counted by the breaker and not retried"
status: complete
completed: 2026-12-01
actuals:
  tasks: 3
  commits: 2
---

# Phase 5 Plan 08: The outbound client, part 2 Summary

`createOutbound` now reads each target's breaker, bulkhead and retry values from `OutboundSettings`, retries only where safe and cheap, refuses the 33rd concurrent call, holds every call to its budget, and `serviceTokens` fetches and caches 60 s service-context tokens from edge-auth.

## Result

- Chassis PR #58 (Outer-Pale/chassis), squash-merged as `08c53cf21dab64fdf26ffd3dffc16c69463cd827` (branch commit plus a clean merge of main at 112d362 when 05-01 landed; main moved again to 42eeb80 with 05-07 before the merge, and the squash applied cleanly). Linear sub-issue OUT-298. CI run 46658576892 (`ci`, PR, after merging main): success; post-merge `ci` 46659559875 and `publish` 46659559783 on main: success.
- Tests: `chassis-core` 18 files, 117 tests, all pass. New: `outbound-config` 2 cases, `outbound-retry` 13 cases (the ten plan behaviours plus three unit cases for `isRepeatable`, `jitterDelay` and `RetryBudget`), `token-source` 5 cases. `pnpm check` (publint, attw, api-extractor) green after refreshing the API report.
- Retry order: `retry(breaker(bulkhead(attempt)))`, written as a loop in `client.ts`. Every attempt passes the breaker, and an open breaker throws `OutboundUnavailable`, which is never retried (the plan's prohibition).
- Retry rules: at most `retries`; GET, HEAD, PUT or a call with `Idempotency-Key`; network error, 502, 503, 504, or 429 with a numeric `Retry-After` (the wait is the header); never after a Problem with `retryable: false` (`UpstreamError.retryable` is false); no retry when the budget left after the wait is 50 ms or less; full jitter `random * min(1000, 50 * 2^n)`; per-target `RetryBudget` over a 60 s sliding window: retries stay below the larger of 3 and 10% of calls.
- Timeouts: connect 2 s; per call `headersTimeout`, `bodyTimeout` and an `AbortSignal.timeout` of the remaining budget minus 50 ms.
- Token source: `POST /v1/service-tokens` over target `edgeAuth`, Basic `<service>:<secret>`, JSON body `{ audience, tenant }`; response `{ access_token, expires_in }` checked with TypeBox; cached per (audience, tenant) until 5 s before expiry; concurrent callers share one request; a non-200 throws an error naming the audience and the status, never the secret or the Basic value. Its default call budget is 2 s (`budgetMs`).
- Test hooks: `createOutbound({ clock: { now, sleep, random } })` exists only so tests can control time and chance.

## Checkpoints auto-resolved (D-14)

None. The plan has no checkpoint task and adds no package.

## Deviations from Plan

- [Rule 1 - Bug] undici times short timeouts (under about a second) on a coarse 500 ms tick, so the `headersTimeout` set by 05-06 let a 400 ms answer through a 250 ms budget (the `timeouts-from-budget` test failed). Added an `AbortSignal.timeout(remaining minus 50 ms)` to each call so the budget is held precisely. The 05-06 header and body timeouts stay.
- [Rule 3 - Blocking] Retries changed what the 05-06 breaker tests count (a GET answered 503 is now retried). Those tests now build the client with `retries: 0` in settings, so they still count single calls. No assertion changed.
- [Rule 2] `UpstreamError` gained a `retryable` field (default true) and `OutboundUnavailable` an optional reason, so a full bulkhead and an open breaker are told apart in the message. Both are additive.
- Merge: main moved twice (05-01 as 112d362, 05-07 as 42eeb80). I merged origin/main into the branch once and re-ran CI before merging; 05-07 landed after that CI run and the squash was clean, then post-merge CI on main passed.
- CI and the merge were read and done through `gh api`. JiT skipped (D-37); the PR body says phase-level JiT runs in 05-33. The two PR and merge JSON bodies are in `.work/` (untracked).

## Known Stubs

None.

## Threat Flags

None. T-05-17 (retry storms), T-05-18 (secret in errors) and T-05-19 (a POST retried twice) are covered by `retry-budget-10pct` with `retry-max-two` and the bulkhead test, `token-refusal-surfaces`, and `retry-post-without-key-none`.

## Pending

Nothing for Harry. The chassis release carrying this plan is 05-15 (0.1.7).

## Self-Check: PASSED

Merge commit `08c53cf` is on Outer-Pale/chassis main (PR 58 merged_at 2026-12-01T13:44:27Z); the chassis worktree `/home/user/chassis-p5-08` is removed.
