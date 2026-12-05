---
phase: 04-events-through-the-outbox
plan: 15
subsystem: chassis-events
tags: [consumer, sender-check, schema-check, event-codes]
requires: ["04-13", "04-06", "04-02"]
provides:
  - "consumer steps 1a, 1b, 1c in chassis-events"
  - "EVENT_CODES and etc/event-codes.md"
affects: [04-18, 04-34, 04-19, 04-20, 04-24, 04-28]
key-files:
  created:
    - "chassis:packages/chassis-events/src/consumer/checks.ts"
    - "chassis:packages/chassis-events/src/consumer/schemas.ts"
    - "chassis:packages/chassis-events/src/consumer/codes.ts"
    - "chassis:packages/chassis-events/test/checks.test.ts"
    - "chassis:packages/chassis-events/etc/event-codes.md"
    - "chassis:.changeset/04-15-consumer-checks.md"
  modified:
    - "chassis:packages/chassis-events/src/consumer/loop.ts"
    - "chassis:packages/chassis-events/src/consumer/subscribe.ts"
    - "chassis:packages/chassis-events/src/index.ts"
    - "chassis:packages/chassis-events/test/consumer.test.ts"
    - "chassis:packages/chassis-events/etc/chassis-events.api.md"
decisions:
  - "Event codes fixed (D-25): the six chassis.events.* strings below"
  - "handlers on subscribe is a list of { topic, type, handle, schemas }, chosen by (topic, type); platformIndex is required for cmd. topics"
  - "An invalid envelope is dropped (code invalid_envelope), with no delivery row, because there is no tenant to count it under"
status: complete
commits: 1
plan_head_before: 185dd5fd4c80695b3b359fa275410f723d9d793f
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 16000
  tasks: 3
  commits: 1
requirements-completed: [EVT-02]
---

# Phase 4 Plan 15: Consumer, part 2 Summary

The consumer now runs design-checkpoint 4.2 steps 1a, 1b and 1c in `attempt()`, in this order: delivery count, sender and type check, unknown type, schema, inbox read, handler. All code is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 1` counts Setpiece commits).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/43 (Linear OUT-268), squash-merged
- Merge SHA on chassis main: 5a9a7becbc6f48b071e7954909553b02b4b4a015 (branch head b027e81, after merging 04-16's 56a6a07; no conflicts)
- CI runs: 46609811590 (first, success) and 46610500907 (after the merge of main, success). Log lines read through REST on the first run: `test/checks.test.ts (17 tests)` and `test/consumer.test.ts (9 tests)`.
- Local: `pnpm build`, `tsc -p tsconfig.test.json`, `pnpm check` (publint, attw, API Extractor) green. Container suites ran only in CI (no Docker here).
- JiT: skipped through `jit.js skip` (executor has no subagent tool); stated in the PR body. Phase-level JiT runs in the ship plan.
- Worktree `/home/user/chassis-p4-15` and the local branch removed. The remote branch could not be deleted (the proxy refused the push).

## Final event code list (D-25)

| Code | Step | Outcome |
|------|------|---------|
| `chassis.events.invalid_envelope` | 1a | dropped |
| `chassis.events.sender_mismatch` | 1a | dropped |
| `chassis.events.type_mismatch` | 1a | dropped |
| `chassis.events.undeclared_command_sender` | 1a | dropped |
| `chassis.events.command_target_mismatch` | 1a | dropped |
| `chassis.events.unknown_type_skipped` | 1b | skipped |

Documented in `chassis:packages/chassis-events/etc/event-codes.md`; the test `every event code is documented` ties the file to `EVENT_CODES`. Each drop or skip is one `logger.warn("record dropped" | "record skipped", fields)` with `code`, `subscriber`, `topic`, `partition`, `offset`, `ce_id`, `ce_source`, `ce_type` and no payload (test `drop-log-has-no-payload` pins the exact field set).

## Public API changes (04-18, 04-20, 04-24 build on this)

```ts
subscribe(options: SubscribeOptions): Subscription
SubscribeOptions.handlers: HandlerRegistration[]   // was Record<ce_type, Handler>
interface HandlerRegistration { topic: string; type: string; handle: Handler; schemas: string }
//   schemas = directory laid out <dir>/<ce_type>/<rev>.json (a contract package's schemas/)
SubscribeOptions.platformIndex?: PlatformIndex     // required when topics has a cmd.<me> topic
export { EVENT_CODES, type EventCode }
```

`subscribe` throws at creation (before any connection) for: a topic that is not `ev.<svc>.<agg>`, `audit.<svc>` or `cmd.<target>`; a `cmd.` topic with no `platformIndex`; a handler on a topic not subscribed; two handlers for one (topic, type); a handler type with no schema revision under its `schemas` dir. Internals: `consumer/checks.ts` (`senderCheck`, `parseTopic`), `consumer/schemas.ts` (`loadSchemas`, highest rev per type), `LoopStep` and `onStep` test hook (`subscribeWith` hooks). Where checks sit for 04-18: step 2 and parking go after "schema" in `attempt()`; a failed schema check and an unknown command currently throw and are retried in place (logged at error level).

## Deviations from Plan

**1. [Rule 3 - Blocking] Existing 04-13 tests rewritten for the new checks.** Under the sender check a record's type must match its topic's aggregate, so `consumer.test.ts` now uses a fresh aggregate per test (topic `ev.sample.t<n>`, type `sample.t<n>.created.v1`, schema written to a temp dir). Same nine cases, same assertions.

**2. Contract fixtures generated at run time, not committed.** The plan lists `test/fixtures/contracts/`; the tests write `<dir>/<type>/<rev>.json` into a temp directory per case instead, because each case needs its own types and revisions. No `fixtures/contracts/` directory was added.

**3. `handler-chosen-by-topic-and-type` is shown with two aggregates.** One `ev.` type cannot pass step 1a on two topics, so the case sends an `agga` type on both `ev.<svc>.agga` and `ev.<svc>.aggb`: the right handler runs once, the crossed record is dropped as `type_mismatch` and reaches neither. The lookup key is (topic, type) in code (`handlerKey`).

**4. Extra cases:** `unknown command stays held`, `invalid-envelope-dropped`, `drop-log-has-no-payload`, `refuses a subscription that could never work`, `senderCheck decides without a broker`, `every event code is documented` (17 tests in all; the plan asked for 10 or more).

**5. Verify commands use REST** (`gh api repos/Outer-Pale/chassis/actions/runs/...` and job logs) in place of `gh run list` and `gh run view`. CI runs on pull requests, so the PR was opened before the first CI wait. Tasks 1 to 3 shared one commit and one PR; the tracer gate was met by the green CI run carrying the full file (`foreign-type-dropped` passed).

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing for Harry. Linear OUT-268 is for the orchestrator to close.

## Known Stubs

None. Two interim behaviours replaced by named plans: a payload that fails the schema check and an unknown command are held (retried in place), parked from 04-18.

## Threat Flags

None beyond the plan's register. T-04-44, T-04-45: `foreign-type-dropped`, `forged-record-dropped`, `audit sender`, `undeclared-command-sender-dropped`, `command-target-mismatch-dropped`. T-04-46: `schema-on-receipt`, `highest revision of the major`. T-04-47: `drop-log-has-no-payload`.

## Self-Check: PASSED

- chassis PR 43 merged at 5a9a7be; CI run 46610500907 success; `checks.test.ts` passed with 17 tests in run 46609811590.
