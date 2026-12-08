---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 11
subsystem: chassis
tags: [problem-details, rfc-9457, error-handling, exception-report]
requires: ["02-10"]
provides:
  - "chassis:packages/chassis-http PROBLEM_TYPE_BASE, Problem schema, problem(code, status, init), ProblemException"
  - "chassis-http chassisErrorHandler and installErrorHandler, wired in by http()"
affects: [02-12, 02-13, 02-14, 02-17]
key-files:
  created:
    - "chassis:packages/chassis-http/src/problem.ts"
    - "chassis:packages/chassis-http/src/error-handler.ts"
    - "chassis:packages/chassis-http/test/problem.test.ts"
    - "chassis:.changeset/problem-details.md"
  modified:
    - "chassis:packages/chassis-http/src/http.ts"
    - "chassis:packages/chassis-http/src/index.ts"
    - "chassis:packages/chassis-http/etc/chassis-http.api.md"
decisions:
  - "D-09: github-pages, pre-approved by Harry 1 Dec 2026: type base https://outer-pale.github.io/set-piece-project/problems/<code>"
  - "A Problem is thrown as ProblemException(problem(code, status, init)); the code is the last part of the type URI"
  - "Any error with a 4xx statusCode is answered as a Problem and never reported; anything else is a 500 with code internal-error, no detail, and one reportException (event chassis.http.unhandled_error, context_kind request, correlation_id the trace id)"
  - "Validation failures give 400 code validation-failed with errors[].pointer; non-body parts are prefixed (/params, /querystring)"
  - "Problem bodies are sent as a string so route response schemas never reshape them; instance is the request path; retryable defaults true for 503 and 504"
status: complete
metrics:
  tasks: 3
  completed: 2026-12-01
plan_head_before: ef78ca8a278cb2df47f7ed1bdc0dc1108533fc12
plan_head_after: 7a9d2051a747ddfacfcaeba17099eb9b584bf550
actuals:
  tokens: 9000
  tasks: 3
  commits: 2
---

# Phase 2 Plan 11: Problem Details and one report per handler failure Summary

Every error a `chassis-http` service returns is now an RFC 9457 Problem under the D-09 type base, and a thrown `Error('secret detail')` gives a detail-free 500 and exactly one exception report.

## Chassis delivery (Outer-Pale/chassis)

- Branch `claude/02-11-problem-details`, PR #8, squash-merged as `7a9d2051a747ddfacfcaeba17099eb9b584bf550`. CI was green on the branch head `ff6f854` and on `main` after the merge (`ci` and `publish` both success). Main had moved to `2408d3f` (plan 02-03) before the merge; GitHub merged cleanly.
- Branch commits (the `actuals.commits` count): `1d98367` (Tasks 2 and 3 code and tests), `ff6f854` (API report, changeset).
- No version bump: chassis 0.1.2 is cut by plan 02-14, so nothing is published yet and the D-09 base is not yet permanent. A patch changeset is queued for it.

## Checks run

- `pnpm --filter @outer-pale/chassis-http test` (via `pnpm test` in the package): 13 tests passed, 7 of them in `problem.test.ts`: 500 with no `secret detail` in the body and exactly one report (`exception.message` is in the log only); type base constant; invalid body gives 400 and `errors[0].pointer` `/name`; 403 no report; 422 no report; unknown path 404 no report; `OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:9` still gives 500 in under 5 s with one report.
- `pnpm check` (publint, attw, API Extractor) passed after the API report was refreshed.
- `grep -c "outer-pale.github.io/set-piece-project/problems/" packages/chassis-http/src/problem.ts` prints `1`, and the test asserts the constant's value.
- `jit:run`: triage said run; skipped by decision (own tests pin the behaviour; the generator agent is not available in this run); recorded in the PR body.

## Checkpoints auto-resolved (D-14)

- Task 1 (D-09 Problem type base, `checkpoint:decision`): option `github-pages`, pre-approved by Harry on 1 Dec 2026 and no domain has been named since. Recorded: **D-09: github-pages, pre-approved by Harry 1 Dec 2026.**

## Deviations from Plan

**1. [Rule 1 - Bug] JSON bodies were coerced by the validator.** Plan 02-10's validator ran `Convert` on every part, so `{ name: 5 }` passed a `string` body schema as `"5"`. Conversion now applies only to `params` and `querystring`; a body is checked as sent. Without this, "an invalid body gives 400" could not hold for type errors.

**2. [Rule 3 - Blocking] Validator errors carry `validation`.** The validator's error now has the TypeBox failures as `validation` (`instancePath`, `message`), which is what Fastify and the handler read to build `errors[].pointer`.

**3. Drain 503 is a Problem.** As the 02-10 note said, the minimal drain 503 now uses `problem("unavailable", 503)` (retryable true).

**4. Tasks 2 and 3 share one commit.** The tracer and the three Task 3 cases were written together in one test file, so there is no separate red commit.

## Pending

- Host evidence that a thrown error in `sample` reaches the log store with one exception record is plan 02-24; nothing here needs the host.
- The D-09 base becomes permanent when plan 02-14 releases 0.1.2.

## Known Stubs

None.

## Threat Flags

None. T-02-32 (no `detail` and no message in a 500) and T-02-33 (one report for an unknown error, none for 4xx) each have a passing test. T-02-SC: no packages added.

## Self-Check: PASSED

Chassis commits `1d98367`, `ff6f854` are on the merged PR branch and `7a9d205` is on chassis `main`; `problem.ts`, `error-handler.ts` and `problem.test.ts` exist in the chassis tree.
