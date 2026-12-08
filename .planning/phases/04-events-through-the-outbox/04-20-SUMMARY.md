---
phase: 04-events-through-the-outbox
plan: 20
subsystem: chassis-events
tags: [consumer, runtime, readiness, drain, tracing, d-28, r-6, e7-c-15]
requires: ["04-33"]
provides:
  - "startEvents(): one call that connects as svc-<name>, starts every subscription, reports Kafka informationally and drains"
  - "informational readiness checks in chassis-core and chassis-http"
  - "consumer span continuing the producer's trace from ce_traceparent"
affects: [04-21, 04-22, 04-35, 04-23, 04-24, phase-6-failure-behaviour]
key-files:
  created:
    - "chassis:packages/chassis-events/src/runtime.ts"
    - "chassis:packages/chassis-events/src/consumer/trace.ts"
    - "chassis:packages/chassis-events/test/runtime.test.ts"
    - "chassis:packages/chassis-events/test/trace.test.ts"
    - "chassis:packages/chassis-http/test/health.test.ts"
    - "chassis:.changeset/04-20-events-runtime.md"
  modified:
    - "chassis:packages/chassis-core/src/lifecycle/state.ts"
    - "chassis:packages/chassis-core/src/index.ts"
    - "chassis:packages/chassis-core/test/lifecycle.test.ts"
    - "chassis:packages/chassis-http/src/health.ts"
    - "chassis:packages/chassis-events/src/consumer/subscribe.ts"
    - "chassis:packages/chassis-events/src/index.ts"
    - "chassis:packages/chassis-*/etc/*.api.md (core and events; http unchanged)"
decisions:
  - "Kafka down never stops a service: each subscription is started by a supervising loop (1 s doubling to 30 s) that also restarts a consumer that ended; /readyz lists kafka under `informational` and stays 200"
  - "/readyz names informational failures (names only, as for normal failures), not their reasons, to keep the existing no-detail rule"
  - "The record span builds its parent from ce_traceparent itself, so it works without a global propagator"
status: complete
commits: 1
plan_head_before: da223ffa536a4e683eb6213f7773bb417f37fe68
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 21000
  tasks: 3
  commits: 1
requirements-completed: [EVT-01, EVT-03]
---

# Phase 4 Plan 20: startEvents, informational Kafka readiness, drain and trace Summary

Services now start their subscriptions with one call, and Kafka shows in `/readyz` without ever failing it. All code is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 1` counts Setpiece commits; the chassis side is one squash commit).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/48 (Linear OUT-273), squash-merged
- Merge SHA on chassis main: 6408411e0fad38ff3b2a02fcf28523a29c1603fd (branch head 92c88e7)
- CI run: 46619867323 (`ci`, success on the first run). Log lines read through REST: `test/health.test.ts (4 tests)`, `test/runtime.test.ts (11 tests) 28017ms`, `test/trace.test.ts (5 tests) 13512ms`; chassis-events 105 passed, chassis-http 150 passed, chassis-core 77 passed. The plan's `gh run list` / `gh run view` verify commands were read through `gh api` instead (as the brief allows).
- Local: all three `pnpm check` runs (publint, attw, API Extractor; reports refreshed for chassis-core and chassis-events, chassis-http's report did not change). The non-Docker cases (lifecycle, health, the wiring cases of runtime.test.ts and the unit cases of trace.test.ts) ran locally; the Kafka and Postgres cases ran only in CI.
- JiT: skipped through `jit.js skip` (executor has no subagent tool), stated in the PR body. Phase-level JiT runs in the ship plan.
- Worktree `/home/user/chassis-p4-20` and the local branch removed.

## The signature template v4 (04-22) and `sample` (04-23, 04-24) call

```ts
import { startEvents } from "@outer-pale/chassis-events";

startEvents({
  service: string,                 // Kafka user is `svc-<service>` unless settings.username is set
  db: Db,                          // built with `ev.extension`
  lifecycle: Lifecycle,            // chassis-core's lifecycle
  settings?: { brokers?: string[];     // default ["kafka:9092"]; wire from config `kafka.brokers` (KAFKA__BROKERS)
               username?: string;      // default "svc-<service>"
               passwordFile?: string },// default "/run/secrets/chassis/kafka-password"; there is no password key
  subscriptions: {                 // [] => connects nothing, reads no password, registers no check, no drainer
    subscriber: string; topics: string[];
    handlers: (HandlerRegistration | OutsideHandlerRegistration)[];
    platformIndex?: PlatformIndex; // required for cmd.* topics (from Service.start().platformIndex())
    retryDelayMs?: number; retries?: RetryOptions;
  }[],
  logger?: LoopLogger,             // { warn, error }
  reportLogger?: ChassisLogger,    // first-park exception reports
}): { stop(): Promise<void> }
```

It is synchronous and returns at once; it never waits for Kafka. The password file is read once at the call (a missing file throws, naming only the path). It registers the informational `kafka` readiness check and a drainer on `lifecycle`. Also exported: `KAFKA_BROKERS`, `KAFKA_PASSWORD_FILE`, and the types `EventsSettings`, `EventsSubscription`, `RunningEvents`, `StartEventsOptions`.

chassis-core: `Lifecycle.addReadinessCheck(name, check, { informational?: boolean })`; `readinessChecks()` entries gain `informational: boolean`; type `ReadinessCheckOptions` exported. chassis-http `/readyz`: 503 only for failing non-informational checks; a failing informational one adds `"informational": ["kafka"]` to the 200 body.

## What was verified

- Kafka failing readiness: health.test.ts proves an informational failure (and a rejecting one) gives 200, a healthy one is not listed, and a failing normal check next to it still gives 503 (T-04-60).
- Password: file only; `KAFKA_PASSWORD=from-env` is ignored (test); `grep -c "process.env" runtime.ts` prints 0 (T-04-59).
- Reconnect: with a start that fails, the check reports a string and a second attempt follows; when it works the check turns true by itself; a consumer that ends is restarted; a drain does not wait for a start that never answers (fake subscriptions, run locally and in CI).
- Real Kafka in CI: a produced record reaches the handler and its offset is committed; `lifecycle.startDrain()` while a slow handler runs lets that handler's inbox row and offset commit happen, the next record is not taken, and the drain resolves under 20 s (T-04-61); an unreachable broker (127.0.0.1:1) does not block `startEvents`.
- Trace: the handler's active span has the producer's trace id, the consumer span's parent is the producer span (remote), and the handler runs inside that span; no traceparent or a malformed one gives a new root and the record is still handled (E7-C-15).

## Deviations from Plan

**1. [Rule 3 - Blocking] Test file name.** The plan names `chassis-http/test/health.test.ts`, which did not exist (the existing file is `readiness.test.ts`, which needs Docker). Created `health.test.ts` with no Docker need, so the cases run locally and in CI.

**2. [Rule 1 - Bug] `subscribe().start()` leaked a Kafka client when it failed.** The supervising loop retries `start()` while Kafka is down; each failed try left its consumer open. `subscribe.ts` now closes the consumer before rethrowing.

**3. Informational failures are listed by name, not by reason.** The plan says "with their reason in the body"; the existing `/readyz` body gives names only (a check's reason string can carry internals), so informational failures follow the same rule. The reason is in the service log.

**4. Trace context built by hand.** `trace.ts` parses `ce_traceparent` itself instead of calling `propagation.extract`, which does nothing when no global propagator is installed (as in unit tests and any service that did not install one). `withRecordSpan(subscriber, record, fn)` takes the raw record, not the envelope, so a record with an unreadable envelope still gets a span.

**5. Test-only hooks.** `startEventsWith(options, { plaintext, reconnectDelayMs, subscribe })` is internal (not exported from the index), like `subscribeWith`. `plaintext` is the "explicit test setting" for the SASL-free test broker; the public settings have no way to turn SASL off.

## Known limits

- A consumer that dies is restarted from the group's committed offsets, not from memory; unprocessed records are redelivered and the inbox absorbs duplicates.
- The `kafka` check reports the first subscription that is down; one name for all (`kafka`), no per-subscriber detail in `/readyz`.
- Kafka traffic is plain SASL_PLAINTEXT-class on the internal network, no TLS (T-04-62, accepted; goes in the OUT-197 PR body in 04-31).

## Checkpoints auto-resolved (D-14)

None.

## Needs Harry

Nothing from this plan. No tags were created.

## Known Stubs

None.

## Threat Flags

None. No new network endpoint, auth path or file access beyond the one secret file the threat model names.

## Self-Check: PASSED

- chassis main contains 6408411 (squash of PR 48): FOUND (merged through the REST API, returned that sha).
- CI run 46619867323: success; runtime, trace and health test files listed above passed.
- `/home/user/set-piece-project/.planning/phases/04-events-through-the-outbox/04-20-SUMMARY.md`: FOUND.
