---
phase: 04-events-through-the-outbox
plan: 19
subsystem: chassis-events
tags: [consumer, redrive, discard, cli, d-26, p-11]
requires: ["04-34", "04-32"]
provides:
  - "chassis-redrive CLI (bin/redrive.js) and redrive() in chassis-events"
  - "discard() and `chassis events discard`, writing <svc>.audit.discard.v1 in the same transaction"
  - "the --wiring module contract { db, handlers, close? }"
affects: [04-33, 04-20, 04-22, 04-28]
key-files:
  created:
    - "chassis:packages/chassis-events/src/consumer/redrive.ts"
    - "chassis:packages/chassis-events/src/consumer/discard.ts"
    - "chassis:packages/chassis-events/src/consumer/redrive-cli.ts"
    - "chassis:packages/chassis-events/bin/redrive.js"
    - "chassis:packages/chassis-events/test/redrive.test.ts"
    - "chassis:packages/chassis-core/test/cli-events.test.ts"
    - "chassis:.changeset/04-19-redrive.md"
  modified:
    - "chassis:packages/chassis-events/src/consumer/retry.ts"
    - "chassis:packages/chassis-events/src/index.ts"
    - "chassis:packages/chassis-events/package.json"
    - "chassis:packages/chassis-events/etc/chassis-events.api.md"
    - "chassis:packages/chassis-core/src/cli/main.ts"
decisions:
  - "Redrive is one db.tx per record (not one for the key), so a failure at record n keeps the earlier records cleared"
  - "Discard's actor is the service (SYSTEM_CONTEXT, svc:<service>); the shell user is not known to the process"
  - "The CLI gets its database and handlers from a --wiring module, default src/redrive-wiring.ts"
status: complete
commits: 1
plan_head_before: d3c4f03aa93f5340e1092f16c5294b0a4beac18d
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 17000
  tasks: 2
  commits: 1
requirements-completed: [EVT-03]
---

# Phase 4 Plan 19: Consumer, part 4 Summary

Parked keys can be redriven in order, or their head discarded with an audit record, from the command line only. All code is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 1` counts Setpiece commits).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/46 (Linear OUT-272), squash-merged
- Merge SHA on chassis main: e35e90e2fa4f0d7679657cae05fbc27cd8ae15c0 (branch head 92edbf1)
- CI run: 46615919229 (job `check` 142532848716), success on the first run. Log lines read through REST: `test/redrive.test.ts (9 tests)`, `test/cli-events.test.ts (5 tests)`; chassis-events 82 passed, chassis-core 76 passed.
- Local: `pnpm build`, both `tsc` projects and `pnpm check` (publint, attw, API Extractor with the chassis-events report refreshed) green. chassis-core's API report is unchanged (the CLI is not an export). `cli-events.test.ts` ran locally (5 passed). The Postgres cases of `redrive.test.ts` also ran locally against PostgreSQL 16 with a `uuidv7()` shim (8 of the 9 cases; a throwaway harness, not committed). The Kafka case `redrive-and-consumer-serialise` ran only in CI.
- JiT: skipped through `jit.js skip` (executor has no subagent tool), stated in the PR body. Phase-level JiT runs in the ship plan.
- Worktree `/home/user/chassis-p4-19` and the local branch removed.

## Command lines

```
# redrive (in the service container; node resolves the bin through the package)
node /app/node_modules/@outer-pale/chassis-events/bin/redrive.js [--service <main>] [--wiring <file>] <subscriber> <key>
  -> PASS redrive <subscriber> <key>: <n> handled          exit 0
  -> FAIL redrive <subscriber> <key>: <n> handled, stopped at <topic>/<partition>/<offset> (ce_id <id>): <reason>   exit 1
# discard
chassis events discard <subscriber> <key> [--reason <text>] [--service <main>] [--wiring <file>]
  -> discarded <subscriber> <key>: <topic>/<partition>/<offset> (ce_id <id>), audited as <svc>.audit.discard.v1   exit 0
  -> nothing parked for <subscriber> <key>   exit 1
```

`--service` defaults to `src/main.ts` (captured without starting it, as `chassis migrate` does; the subscriber must be declared by it). `--wiring` defaults to `src/redrive-wiring.ts`.

## How it works

- `redrive({ db, subscriber, key, handlers })`: reads the head parked row (order `parked_at, kafka_partition, kafka_offset`, as 04-34), then one `db.tx` in the record's tenant: key lock, re-read head (a changed head restarts), inbox first (already handled: row cleared, handler not run), handler lookup by (topic, type), schema check, handler, inbox row, parked row deleted. Repeats until the key is clear. A handler error, a missing handler or a schema failure stops it: that record and those behind stay parked and are reported.
- Serialising with the consumer: both take `pg_advisory_xact_lock(hashtext(subscriber || ':' || key))`. A consumer waiting for the lock while redrive handles a record gets it when that transaction commits, sees the key still parked and appends behind; redrive then handles it in turn. Test `redrive-and-consumer-serialise` holds redrive inside A1's transaction with a barrier, waits until Postgres shows a waiting advisory lock (the consumer taking A4), releases, and checks A1 to A4 each ran once in order, four inbox rows, nothing parked.
- `discard({ db, service, subscriber, key, reason? })`: under the key lock, deletes the head row and calls `trx.audit("discard", 1, { subscriber, partitionKey, topic, kafkaPartition, kafkaOffset, ceId, reason? })` in the same transaction, with a system context in the record's tenant (actor `svc:<service>`). A Db with no events extension makes it throw before anything is deleted. Records behind the head stay parked.
- No HTTP surface: test `no-redrive-route` checks chassis-events has no fastify dependency and no `.route(` or `fastify` in its source. chassis-core gains no dependency (it resolves chassis-events from the service, like chassis-db for `migrate`).
- `retry.ts` now exports its row helpers (`HEAD_SELECT`, `HEAD_ORDER`, `rowOf`, `samePosition`, `headIn`, `deleteParked`, `ParkedRow`, `Raw`); no behaviour changed.

## Deviations from Plan

**1. [Rule 3 - Blocking] `--wiring` module added.** A service's handlers and its `events(...)`-extended Db are code, which `defineService` capture never reaches, and the plan names no other way for the CLI to get them. Both commands load `--wiring`, a module exporting `wiring` (an object or a sync or async function) of `{ db, handlers, close? }`. Plans 04-20 and 04-22 must make the template and `sample` ship `src/redrive-wiring.ts` (and make sure it builds the Db with `ev.extension`, which discard needs). Not done here: nothing in this plan touches the template.

**2. [Rule 3] Files outside the plan's list.** `redrive-cli.ts` (the CLI body, so `bin/redrive.js` stays three lines) and exports from `retry.ts`. chassis-core's API report did not change, so it is not in the commit.

**3. No `seq` column** (as 04-34): order is `parked_at, kafka_partition, kafka_offset`.

**4. Discard's actor is the service.** The process cannot know which operator typed the command, so the record names `svc:<service>`; `--reason` carries the operator's text. If Harry wants the operator named, that needs an input the CLI does not have (a flag or an environment variable).

**5. CI waits and verify commands** read through REST (`gh api` runs, jobs and job logs) in place of `gh run list` and `gh run view`. The PR was opened before the CI wait because CI runs on pull requests. Tasks 1 and 2 shared one commit and one PR; the tracer gate was met by the one green run carrying the whole file (`redrive in order` passed).

## Known limits

- A record appended behind a key just after redrive found it empty is not redriven by this run; the consumer's own retry timer (04-34) picks it up. The serialise test covers the ordering case where the consumer is already waiting.
- Discard does not move a Kafka offset; the record is past its offset already (D-24: parked records are committed). Records behind the discarded head are not retried by discard; run redrive.
- Redrive does not count an attempt or write `last_error` on failure; it only reports.

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing for Harry. No host evidence needed. No tags. Linear OUT-272 is for the orchestrator to close. The wiring-module contract (deviation 1) is for 04-20, 04-22 and 04-28 to honour.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register. T-04-56 (no HTTP surface): `no-redrive-route`. T-04-57 (discard leaves a record): `discard-is-audited`, plus the case where a Db without the extension removes nothing. T-04-58 (redrive racing the consumer): `redrive-and-consumer-serialise`.

## Self-Check: PASSED

- chassis PR 46 merged at e35e90e; CI run 46615919229 success; `redrive.test.ts` passed with 9 tests, `cli-events.test.ts` with 5.
- `jq -e '.files | index("bin")'` on chassis-events package.json exits 0; chassis-core has no dependency on chassis-events.
