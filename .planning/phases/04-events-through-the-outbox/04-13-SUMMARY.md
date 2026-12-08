---
phase: 04-events-through-the-outbox
plan: 13
subsystem: chassis-events
tags: [consumer, kafka, inbox, delivery, chassis-testing]
requires: ["04-10", "04-32", "04-06"]
provides:
  - "subscribe(...) serial consumer in chassis-events"
  - "startTestKafka() in chassis-testing"
affects: [04-15, 04-18, 04-34, 04-19, 04-33, 04-20]
key-files:
  created:
    - "chassis:packages/chassis-testing/src/kafka.ts"
    - "chassis:packages/chassis-events/src/consumer/subscribe.ts"
    - "chassis:packages/chassis-events/src/consumer/loop.ts"
    - "chassis:packages/chassis-events/src/consumer/delivery.ts"
    - "chassis:packages/chassis-events/src/consumer/inbox.ts"
    - "chassis:packages/chassis-events/src/consumer/message-context.ts"
    - "chassis:packages/chassis-events/test/consumer.test.ts"
    - "chassis:packages/chassis-events/test/helpers/produce.ts"
    - "chassis:.changeset/04-13-consumer.md"
  modified:
    - "chassis:packages/chassis-events/src/index.ts"
    - "chassis:packages/chassis-testing/src/index.ts"
    - "chassis:packages/chassis-events/etc/chassis-events.api.md"
    - "chassis:packages/chassis-testing/etc/chassis-testing.api.md"
decisions:
  - "Unknown ce_type is acknowledged with a warning and no inbox row until 04-15 classifies it"
  - "A record whose headers do not validate is retried in place (held) until 04-15 adds the drop and event code"
  - "Test hooks (onAfterDbCommit, sleep) live on subscribeWith, which the package index does not export"
status: complete
commits: 1
plan_head_before: e1bd8546ef2a17147e7bdcfd7244f520e2746832
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 14000
  tasks: 3
  commits: 1
requirements-completed: [EVT-01]
---

# Phase 4 Plan 13: Consumer, part 1 Summary

`chassis-events` now has a serial Kafka consumer, `subscribe(...)`, with the delivery count, the message context, the inbox read and write, a handler's `trx.publish` inside the inbox transaction, and the Kafka offset committed only after the database commit. `chassis-testing` has `startTestKafka()`. All code is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 1` counts Setpiece commits).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/41 (Linear OUT-266), squash-merged
- Merge SHA on chassis main: e8ff51bee703f3eac2a128b8eabd756e98df5967 (branch head 2993227)
- CI run: 46608589009, success on the first run. Log line (read through REST): `test/consumer.test.ts (9 tests)`; `test/publish.test.ts (12 tests)` still passes.
- Local: `pnpm build`, `tsc -p tsconfig.test.json` and `pnpm check` (publint, attw, API Extractor) green for both packages. Container suites ran only in CI (no Docker here).
- JiT: skipped through `jit.js skip` (executor has no subagent tool); stated in the PR body. Phase-level JiT runs in the ship plan.
- Worktree `/home/user/chassis-p4-13` and the branch removed.
- Guards: no `.seek(` or `pausePartition` in `chassis-events/src` (test `no-seek-no-partition-pause`); no `delete from chassis_inbox` (test `inbox-rows-not-deleted`); `@testcontainers/kafka` is not a dependency.

## Public API (04-15, 04-18 and 04-20 extend it)

```ts
subscribe(options: SubscribeOptions): Subscription
interface SubscribeOptions {
  db: Db; subscriber: string; topics: string[]; handlers: Record<string /* ce_type */, Handler>;
  kafka: { brokers: string[]; username?: string; password?: string; clientId?: string };  // no username = PLAINTEXT (tests); else SCRAM-SHA-512 via kafkaOptions
  logger?: { warn(msg, fields?): void; error(msg, fields?): void };
  retryDelayMs?: number;   // default 1000, fixed backoff for a failing record
}
interface Subscription { start(): Promise<void>; stop(): Promise<void>; readonly closed: Promise<void> }
type Handler = (trx: Trx, message: ConsumedMessage) => Promise<void>
interface ConsumedMessage { topic; partition; offset: bigint; key: string | null; envelope: Envelope; data: unknown }
chassis-testing: startTestKafka(): Promise<TestKafka>   // { bootstrap, createTopic(name, partitions), exec(cmd[]), stop() }
```

Internal (not exported from the index): `subscribeWith(options, { onAfterDbCommit, sleep })`; `handleRecord(deps, record)` in `consumer/loop.ts` is the place 04-15 inserts steps 1a to 1c and 04-18 inserts step 2 and parking, in §4.2's order, in `attempt()`.

How a record runs: header decode (`readHeaders`) -> step 1 `countDelivery` (own `db.tx`, committed) -> one `db.tx` with `{ caller: { tenant: ce_tenantid }, [MESSAGE_CONTEXT]: { id, correlationId, actor } }` doing inbox read (skip and clear delivery on a hit), handler, inbox insert, delivery delete -> `onAfterDbCommit` hook -> `message.commit()`. Any failure before the commit (headers, delivery, handler, database) retries the whole record in place after `retryDelayMs` and increments the delivery count each time; `stop()` ends a held loop. A Kafka commit failure is not fatal in design (redelivery, inbox absorbs); a hook throw ends the loop with no offset commit (the crash test).

## Kafka container env set that worked (CI, first run)

`apache/kafka:4.4.0` as `GenericContainer`, host port fixed to a free port mapped to 9092, wait on log `Kafka Server started`:
`KAFKA_NODE_ID=1`, `KAFKA_PROCESS_ROLES=broker,controller`, `KAFKA_LISTENERS=PLAINTEXT://:9092,INTERNAL://:9094,CONTROLLER://:9093`, `KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://localhost:<port>,INTERNAL://localhost:9094`, `KAFKA_LISTENER_SECURITY_PROTOCOL_MAP=PLAINTEXT:PLAINTEXT,INTERNAL:PLAINTEXT,CONTROLLER:PLAINTEXT`, `KAFKA_INTER_BROKER_LISTENER_NAME=INTERNAL`, `KAFKA_CONTROLLER_LISTENER_NAMES=CONTROLLER`, `KAFKA_CONTROLLER_QUORUM_VOTERS=1@localhost:9093`, offsets and transaction-state replication factor 1, `KAFKA_TRANSACTION_STATE_LOG_MIN_ISR=1`, `KAFKA_GROUP_INITIAL_REBALANCE_DELAY_MS=0`, `KAFKA_AUTO_CREATE_TOPICS_ENABLE=false`. The INTERNAL listener (not in the plan text) is what lets `kafka-topics.sh` and `kafka-consumer-groups.sh` run inside the container, because the PLAINTEXT listener advertises the host port, which is unreachable from inside. Topics are made through `exec` (`createTopic`), so chassis-testing imports no Kafka client. Committed offsets in tests are read with `kafka-consumer-groups.sh --describe` through `exec`.

## RESEARCH assumption A2 (heartbeats while the loop holds a record)

Not proven by this plan. The `failing record holds the loop` case holds a record for about 0.3 s, far below `sessionTimeout` (30 s). The plan assigns the long hold (longer than `sessionTimeout`, no rebalance) to 04-18's `parking-failure-pauses-partition`. A2 stays open until then.

## Deviations from Plan

**1. [Rule 3 - Blocking] A second Kafka listener.** The plan lists PLAINTEXT and CONTROLLER listeners only. With just those, `kafka-topics.sh` run inside the container would be redirected to the advertised host port and fail. Added `INTERNAL` on 9094 as the inter-broker and admin listener.

**2. Extra tests.** The plan's behaviour list gave 7 cases; the file has 9 (the 7, the tracer, and `no-seek-no-partition-pause`) so the verify threshold (8 or more) holds and the second acceptance grep is also a test.

**3. Verify commands use REST.** `gh run list/view` were read through `gh api repos/Outer-Pale/chassis/actions/runs/...` (run, jobs, job logs). CI runs on pull requests, so the PR was opened before the first CI wait. Not a deviation of substance. Tasks 1 and 2 share one commit and one PR; the tracer gate was met by the same green run that carried the Task 2 cases (the full file passed, 9 of 9).

## Checkpoints auto-resolved (D-14)

None. The tracer gate (verify end to end before expansion) was met by the green CI run on the combined branch, recorded above.

## Pending

Nothing for Harry. No host evidence is needed by this plan. Linear OUT-266 is for the orchestrator to close.

## Known Stubs

None. Two deliberate interim behaviours, both replaced by named plans: unknown `ce_type` is acknowledged with a warning (04-15), and a failing or unreadable record is retried in place with a fixed delay (04-18 and 04-34 add counting, parking and the schedule). The `unhandled-type` and header-failure paths are not recorded in the broken-windows ledger because the ledger is a ship gate for defects; these are planned work.

## Threat Flags

None beyond the plan's register. T-04-38 (duplicate no second effect: `duplicate-no-second-effect`), T-04-39 (crash between commits: `crash between database commit and offset commit`) and T-04-40 (tenant from `ce_tenantid`: `message context`) are covered by named cases. Sender checks (04-15) still stand between a forged `ce_tenantid` and a handler.

## Self-Check: PASSED

- All listed chassis files are on chassis main at e8ff51b (PR 41 merged; CI run 46608589009 success).
