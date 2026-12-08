---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 06
subsystem: chassis
tags: [pino, opentelemetry, otlp, logging, exception-reporting, node-type-stripping]
requires: ["02-04"]
provides:
  - "chassis:packages/chassis-core createChassisLogger: nine fixed fields, 16 KB cap, secrets removed by name and value"
  - "reportException and installReporter: one error record per failure, flush up to 2 s, exit non-zero"
  - "@outer-pale/chassis-core/register: the node --import hook that starts the OpenTelemetry SDK"
  - "runStartupSpan (span chassis.startup) and flushTelemetry"
  - "chassis CI runs pnpm test and a name-prefix check under packages/"
affects: [02-09, 02-10, 02-11]
tech-stack:
  added: [pino 10.4.0, "@opentelemetry/api 1.10.0", "@opentelemetry/sdk-node 0.301.2"]
  patterns: [pino with a shaping sink, global-symbol shutdown hook, in-process OTLP receiver in tests]
key-files:
  created:
    - "chassis:packages/chassis-core/src/log/logger.ts"
    - "chassis:packages/chassis-core/src/report/reporter.ts"
    - "chassis:packages/chassis-core/src/telemetry/register.ts"
    - "chassis:packages/chassis-core/src/telemetry/shutdown.ts"
    - "chassis:packages/chassis-core/src/telemetry/startup-span.ts"
    - "chassis:packages/chassis-core/test/logger.test.ts"
    - "chassis:packages/chassis-core/test/reporter.test.ts"
    - "chassis:packages/chassis-core/test/telemetry.test.ts"
    - "chassis:packages/chassis-core/test/fixtures/throw.ts"
    - "chassis:packages/chassis-core/test/fixtures/startup.ts"
  modified:
    - "chassis:packages/chassis-core/package.json"
    - "chassis:packages/chassis-core/src/index.ts"
    - "chassis:packages/chassis-core/etc/chassis-core.api.md"
    - "chassis:.github/workflows/ci.yml"
    - "chassis:pnpm-workspace.yaml"
    - "chassis:pnpm-lock.yaml"
decisions:
  - "Log fields beyond the nine: service_version (when given), context_kind, exception.type, exception.message (1024 chars), exception.stacktrace, fingerprint; event codes chassis.exception.uncaught and chassis.exception.unhandled_rejection"
  - "Secrets are passed to createChassisLogger as name to value; a field with a declared name is dropped, a field whose string value contains a secret value is dropped, and the value is cut out of msg"
  - "Fingerprint is sha256 (16 hex) of error class, event code and the first stack frame outside node_modules and node: internals, with line and column removed"
  - "chassis-core's test script builds first (tsc then vitest) because the fixtures import the built package by name"
status: complete
metrics:
  tasks: 3
  completed: 2026-12-01
plan_head_before: 61cf45cd7e111e3fde88e98225104c025bec1b4f
plan_head_after: 250ec619d680e18241a66d76082466500306eebb
actuals:
  tokens: 14000
  tasks: 3
  commits: 3
---

# Phase 2 Plan 06: Chassis logs, exception reports and telemetry Summary

`chassis-core` now has the one logger (nine fixed fields, 16 KB cap, declared secrets removed), an exception reporter that writes exactly one record per uncaught error and exits non-zero inside 2 s, and a `--import` telemetry hook whose `chassis.startup` span reaches an OTLP receiver with the same `trace_id` as the log line and report written inside it.

## Chassis delivery (Outer-Pale/chassis)

- Branch `claude/02-06-logs-reports-telemetry`, PR #4, squash-merged as `250ec619d680e18241a66d76082466500306eebb`. CI (`check`, `node25-refused`) was green on branch head `46e2f62`; the `Test` step and the name-prefix step both show `success` in the job.
- Branch commits (the `actuals.commits` count): `56178c4` (Task 1, tracer), `e51b3f4` (Task 2: logger tests, CI test step and name-prefix check), `46e2f62` (Task 3: telemetry test and fixture, API report).
- No Setpiece task commits exist besides this SUMMARY.

## Checks run

- `pnpm --filter @outer-pale/chassis-core test`: 24 tests passed (6 schema, 10 config, 2 reporter, 5 logger, 1 telemetry).
- Reporter test: asserts one report line, its fields, status not 0, and wall time under 2000 ms plus node start-up; a second case covers an unhandled rejection. `node packages/chassis-core/test/fixtures/throw.ts; echo $?` printed one JSON line then `1`.
- Logger tests: "a 40 KB field" asserts `Buffer.byteLength(line) < 16384` with all nine fields; secret test checks neither the value nor the field name appears and that nothing is masked with `***`; the unreachable-OTLP test starts the fixture with `--import` register and `OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:9` and finds exactly one report on stdout and a non-zero exit.
- Telemetry test: a Node 26 `.ts` process started with `--import` sends `chassis.startup` over OTLP/HTTP JSON with service name `fixture-svc`; both stdout lines carry that span's `trace_id`.
- `jq -r '.exports["./register"]'` is not `null`. `pnpm build` and `pnpm check` (publint, attw, API Extractor) passed with the updated API report.
- Tracer gate (auto mode): Task 1's `<verify>` re-run green before Task 2.
- `jit:run`: triage said run; skipped with `jit.js skip` (reason: own tests pin the behaviour, generator agent not available in this run); recorded in the PR body.

## Checkpoints auto-resolved (D-14)

- Package legitimacy for the new dependencies: `npm view` gave pinojs/pino 10.4.0, open-telemetry/opentelemetry-js for `@opentelemetry/api` and `sdk-node` (0.301.2), and protobufjs/protobuf.js for the transitive `protobufjs`. All were on plan 02-01's cleared list except protobufjs, which came in transitively.
- `protobufjs@7.6.6` has an install script (`postinstall`), which pnpm refused under `strictDepBuilds`. I read `scripts/postinstall.js`: it only compares a version scheme and writes a warning to stderr, with no network and no file writes. It was added to `allowBuilds` with a comment. This is an install script outside the previous `allowBuilds`, so it is recorded here for review rather than assumed harmless.

## Deviations from Plan

**1. [Rule 3 - Blocking] In-process OTLP receiver instead of a Collector container.** The plan asked for `testcontainers` and a Collector image pinned by digest. This environment has no Docker daemon, so the digest could not be resolved and the test could not run locally. The test starts a Node HTTP server as the OTLP/HTTP receiver (`OTEL_EXPORTER_OTLP_PROTOCOL=http/json`). It runs in CI and locally, so the acceptance wording "ran, not skipped" holds in both. It does not exercise a real Collector (that is host evidence, plan 02-24). `testcontainers` was not added.

**2. [Rule 3] CI had no test step.** Chassis `ci.yml` never ran `pnpm test`, so the plan's CI proof needed one. Added `Test` after `Build`.

**3. [Rule 3] Test script builds first.** The fixtures import `@outer-pale/chassis-core` by name (Node cannot resolve the sources' `.js` import specifiers to `.ts`), so `test` is `tsc -p tsconfig.json && vitest run`.

**4. [Rule 3] Dependencies and `allowBuilds`.** Added `pino`, `@opentelemetry/api` and `@opentelemetry/sdk-node` to the catalog, and protobufjs to `allowBuilds` (see above). The SDK reads the exporter endpoint, protocol and service name from the environment, so no separate exporter packages were added.

**5. TDD order.** The logger's cap and secret removal were written in Task 1 together with the logger itself, so Task 2's tests passed on first run and there is no red commit for them.

**6. No version bump.** `publish.yml` publishes any version missing from the registry, so 0.1.0 stays and the new code is not published until a later plan bumps the version. Setpiece cannot yet install the register hook or logger from the registry.

## Pending

- Whether a real Collector receives the start-up span and Docker's `fluentd` driver delivers the lines with their fields (REQ-3.9, REQ-3.10 on the host) is host evidence, plan 02-24. Nothing here needs the host.
- A thrown uncaught error outside a span has `trace_id: null`: Node does not keep the OpenTelemetry context into the uncaught handler. Errors reported with `reportException` inside `runStartupSpan` (and, later, inside a request span) carry the id.

## Known Stubs

None.

## Threat Flags

None. T-02-16 (secrets removed by name and value), T-02-17 (16 KB cap) and T-02-18 (report on stdout with the OTLP endpoint unreachable) each have a passing test. T-02-SC: see the protobufjs note above.

## Self-Check: PASSED

Chassis commits `56178c4`, `e51b3f4`, `46e2f62` are on the PR branch and `250ec61` is on chassis `main`; the files above exist in the chassis tree.
