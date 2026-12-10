---
phase: 05-permissions
plan: 09
subsystem: chassis-events
tags: [actor, via, final-refusal, AUTHZ-01, AUTHZ-02]
requires: ["05-05", "05-07"]
provides:
  - "envelopeFromContext reads Symbol.for('chassis.onBehalfOf') = { id, via } (exported ON_BEHALF_OF): ce_authtype app_user, ce_authid the person, ce_authclaims exactly {\"via\":\"<via>\"}"
  - "messageContext: a command record (ce_type of kind command, already checked against cmd.<me>) keeps ce_authtype and ce_authid, claims exactly {\"via\": ce_source}"
  - "FINAL_REFUSAL = Symbol.for('chassis.finalRefusal') and isFinalRefusal(err), exported from @outer-pale/chassis-events"
  - "Event code chassis.events.final_refusal"
affects: [05-11, 05-13, 05-14, 05-25, 05-27]
key-files:
  created:
    - "chassis:packages/chassis-events/src/consumer/final-refusal.ts"
    - "chassis:packages/chassis-events/test/actor-via.test.ts"
    - "chassis:packages/chassis-events/test/final-refusal.test.ts"
    - "chassis:.changeset/05-09-actor-via.md"
  modified:
    - "chassis:packages/chassis-events/src/context.ts"
    - "chassis:packages/chassis-events/src/consumer/message-context.ts"
    - "chassis:packages/chassis-events/src/consumer/loop.ts"
    - "chassis:packages/chassis-events/src/consumer/codes.ts"
    - "chassis:packages/chassis-events/src/index.ts"
    - "chassis:packages/chassis-events/etc/event-codes.md"
    - "chassis:packages/chassis-events/etc/chassis-events.api.md"
    - "chassis:packages/chassis-core/test/outbound-client.test.ts"
decisions:
  - "New event code chassis.events.final_refusal; marker Symbol.for('chassis.finalRefusal'); merge SHA b32502db67e601899b9a177e2f0826d8c77b2bff (chassis PR #61)"
  - "A command record is recognised by parseType(ce_type).kind === 'command' rather than by topic, so the five messageContext callers (loop, retry, redrive, park, outside-tx) are unchanged; the consumer has already dropped a command whose target is not this service"
  - "The final-refusal path is in the live loop only; the retry timer, redrive and outsideTransaction paths still treat a marked error as an ordinary failure (not in this plan's files)"
status: complete
completed: 2026-12-01
plan_head_before: b0d12a435ed103c08b38b38614001caabe149714
plan_head_after: b32502db67e601899b9a177e2f0826d8c77b2bff
actuals:
  tokens: 9000
  tasks: 3
  commits: 1
---

# Phase 5 Plan 09: The actor on a call made for a person, and final refusals Summary

Direct and outbox grants now carry the same envelope actor (`{"via":"sample"}` claims, the person as `ce_authid`), and a handler error marked `Symbol.for("chassis.finalRefusal")` is recorded as handled instead of parked.

## One-way decisions taken

- **D-23, `ce_authclaims` `via` shape.** `ce_authclaims` is `{"via":"<service>"}` exactly, for a service's call made for a person and for a record received on `cmd.<me>` (where `<service>` is `ce_source`, stamped by the connector). It is written into every such event and cannot be changed after the fact (M0025). A request with no override still writes `{"client_id": ...}` (R-14), asserted in `actor-via.test.ts`. The marker name `chassis.finalRefusal` and the code `chassis.events.final_refusal` are also fixed strings that 05-11 and Phase 6 alert rules will match.

## Evidence

- `actor-via.test.ts`: 4 tests pass locally and in CI (run 46661848032): `direct and outbox envelopes match`, no-override keeps `client_id`, the command's own claims are not passed on, an event record keeps its claims.
- `final-refusal.test.ts`: 6 tests pass in CI (Postgres and Kafka containers): not parked with one inbox row, rolled back, no report, one `final_refusal` log and no `parked` code, unmarked error still parks (one report), marker recognition.
- `pnpm check` for chassis-events green (API report refreshed); chassis-core suite 117 passed locally.
- Plan verify used `gh api` against the run's job logs instead of `gh run view`.

## Deviations from Plan

**1. [Rule 1 - Bug] Flaky budget header assertion in chassis-core.** `test/outbound-client.test.ts` asserted the exact header `["1500"]` and once got `1499`. It now requires exactly one request with a header value no greater than 1500 and at least 1490 (a few ms of tolerance below the budget, never above it). Included in the same PR as instructed.

**2. [Scope note] Event code lives in `EVENT_CODES` and `final-refusal.ts` is a new file** (the plan listed no file for the marker); `ON_BEHALF_OF` is also exported from the package index.

JiT skipped (D-37; the executor has no subagent tool; phase-level JiT runs in the ship plan). No tag, no release.

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing for the host. The refusal path does not yet cover the retry timer, `redrive` or outside-transaction handlers; 05-11 and 05-27 should note it if a refusal can arise there.

## Self-Check: PASSED

Chassis PR #61 merged as b32502d; worktree `/home/user/chassis-p5-09` removed.
