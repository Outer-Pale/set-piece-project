---
phase: 04-events-through-the-outbox
plan: 33
subsystem: chassis-events
tags: [consumer, outside-transaction, session-lock, commit, e7-c-9, d-27]
requires: ["04-19"]
provides:
  - "mode: \"outsideTransaction\" handler registrations in subscribe()"
  - "commit(connection?, { audit? }) writing the inbox row, the delivery clear and the audit row in one transaction"
affects: [04-20, 04-28, phase-5-permissions]
key-files:
  created:
    - "chassis:packages/chassis-events/src/consumer/outside-tx.ts"
    - "chassis:packages/chassis-events/test/outside-tx.test.ts"
    - "chassis:.changeset/04-33-outside-tx.md"
  modified:
    - "chassis:packages/chassis-events/src/consumer/loop.ts"
    - "chassis:packages/chassis-events/src/consumer/subscribe.ts"
    - "chassis:packages/chassis-events/src/consumer/redrive.ts"
    - "chassis:packages/chassis-events/src/consumer/redrive-cli.ts"
    - "chassis:packages/chassis-events/src/index.ts"
    - "chassis:packages/chassis-events/etc/chassis-events.api.md"
decisions:
  - "Only commit() records success; a handler that returns without it, or throws, is parked like any failed handler"
  - "The loop's transaction ends before an outside handler runs; the key lock is a session lock on a db.session connection, taken after the short checks transaction (an xact lock on another connection would wait on the session lock)"
  - "The retry timer and redrive do not run outside handlers yet; they fail the attempt with a stated reason"
status: complete
commits: 1
plan_head_before: 0b25692e83f6c51ca20d85f41701274d6b9ec24c
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 14000
  tasks: 2
  commits: 1
requirements-completed: [EVT-03, EVT-01]
---

# Phase 4 Plan 33: outsideTransaction mode Summary

A subscriber registered with `mode: "outsideTransaction"` gets the chassis checks first, runs under a session lock on its own connection, and records success only by calling `commit()`. All code is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 1` counts Setpiece commits).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/47 (Linear OUT-286), squash-merged
- Merge SHA on chassis main: da223ffa536a4e683eb6213f7773bb417f37fe68 (branch head f944af0)
- CI run: 46617805057 (jobs `check` 142539349392 and `node25-refused` 142539348620, both success on the first run). Log lines read through REST: `test/outside-tx.test.ts (7 tests) 31306ms`; chassis-events 89 passed.
- Local: `tsc` for both projects, `pnpm check` (publint, attw, API Extractor, report refreshed). A throwaway smoke of `runOutside` against a local PostgreSQL 16 (not committed) showed: lock held while the handler runs, commit leaves one inbox row and no delivery row, a missing commit gives `failed`, a throw gives `failed`, a parked key gives `behind`, an inbox hit gives `duplicate`. The Kafka and audit cases ran only in CI.
- JiT: skipped through `jit.js skip` (executor has no subagent tool), stated in the PR body. Phase-level JiT runs in the ship plan.
- Worktree `/home/user/chassis-p4-33` and the local branch removed.

## The `commit` signature

```ts
type OutsideCommit = (connection?: SessionClient, options?: { audit?: { action: string; major?: number; payload: unknown } }) => Promise<void>;
type OutsideHandler = (input: { message: ConsumedMessage; commit: OutsideCommit; connection: SessionClient }) => Promise<void>;
interface OutsideHandlerRegistration { mode: "outsideTransaction"; topic: string; type: string; schemas: string; handle: OutsideHandler }
```

`subscribe({ handlers })` and `redrive` / the redrive wiring accept `HandlerRegistration | OutsideHandlerRegistration`. `connection` is the dedicated connection that holds the session lock.

## How it works

- Steps 1 to 3 (delivery count, sender, schema, inbox read, parked-key check, third delivery) run unchanged in the loop's short transaction under the transaction lock. When they pass and the handler is an outside one, that transaction commits and ends.
- `runOutside` then takes `db.session`, runs `pg_advisory_lock(hashtext(subscriber || ':' || key))` (same hash as the transaction lock), re-reads the inbox and the parked rows on that connection (another process may have acted in the gap: inbox hit gives `duplicate`, a parked key gives `behind`), calls the handler and unlocks in `finally`. If the unlock fails the error escapes `db.session`, which destroys the connection and with it the lock.
- A failure (throw, or return with no commit) is parked after the session lock is released, in the loop's existing fresh-transaction path, so parking never waits on its own lock. A handler that throws after `commit()` succeeded counts as handled.
- `commit(conn)` without `audit`: `begin`, tenant setting, inbox insert, delivery delete, `commit`, on `conn` (or the lock connection).

## Deviations from Plan

**1. [Rule 3 - Blocking] `commit(conn, { audit })` runs through the service's `db.tx`, not on `conn`.** The audit insert (declared types, schema check, `schemaBase`, envelope columns) exists only inside the `events(...)` extension, which attaches to `db.tx`. Running it on a raw connection would mean copying that code or adding a connection seam to chassis-db. With `audit`, the inbox row, the delivery delete and the audit row still commit in one transaction, so a crash cannot audit twice, but that transaction is on a pool connection, not on `conn`. Without `audit`, `conn` is honoured. If Phase 5's `permissions` needs the audit write on its own lock connection, a `db.tx`-on-a-session seam in chassis-db is the way; flagging it for 04-20 or Phase 5 planning.

**2. [Rule 3] Retry timer and redrive do not run outside handlers.** Plan files did not include `retry.ts` or `redrive.ts`. A registration of this mode resolves with a `handle` that rejects with `OUTSIDE_NOT_RETRIABLE`, so a parked outside record fails its retry attempts (5, then the exhausted report) and `redrive` stops with that reason; `discard` still works. They never run the handler inside a transaction. A parked record can be fixed by resending. Making retry and redrive run these handlers needs the same `runOutside` with a parked-row finish; the `Finish` seam is there for it. Needs a decision before Phase 5 relies on parking for `cmd.permissions`.

**3. [Rule 3] Files outside the plan's list:** `redrive.ts` and `redrive-cli.ts` (types accept both registration kinds; the resolver is shared).

**4. CI waits and verify commands** read through REST (`gh api` runs, jobs and job logs) in place of `gh run list` and `gh run view`. The PR was opened before the CI wait because CI runs on pull requests. Tasks 1 and 2 shared one commit and one PR; the tracer gate was met by the one green run carrying the whole file (`outside-transaction-commit` passed).

## Test cases (7)

`outside-transaction-commit`, `commit-with-audit`, `audit-failure-leaves-neither` (a test extension fails the transaction at its commit check after the audit and inbox inserts), `no-commit-is-a-failure`, `a-throwing-handler-parks-and-frees-the-lock`, `checks-first: a forged record never reaches the handler`, `session-lock: held while the handler runs, free after`.

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing for Harry. No host evidence needed here (the host proof of this mode is `outside-transaction-on-compose` with `sample-sink`, plans 04-25 and 04-28; that needs the registration form above). No tags. Linear OUT-286 is for the orchestrator to close.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register. T-04-92: `no-commit-is-a-failure`, `audit-failure-leaves-neither`. T-04-93: `session-lock`.

## Self-Check: PASSED

- chassis PR 47 merged at da223ff; CI run 46617805057 success; `outside-tx.test.ts` passed with 7 tests.
- `grep -c pg_advisory_lock` on `outside-tx.ts` is at least 1 (checked before the merge).
