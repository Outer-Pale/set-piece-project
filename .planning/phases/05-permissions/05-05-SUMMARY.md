---
phase: 05-permissions
plan: 05
subsystem: chassis-events
tags: [chassis, types, D-25, OQ-13]
requires: [05-01]
provides: ["chassis-events entries accept a typed Db<DB> with no cast"]
affects: [05-16, 05-26]
key-files:
  modified:
    - "chassis:packages/chassis-events/src/runtime.ts"
    - "chassis:packages/chassis-events/src/consumer/redrive-cli.ts"
    - "chassis:packages/chassis-events/src/consumer/redrive.ts"
    - "chassis:packages/chassis-events/src/consumer/subscribe.ts"
    - "chassis:packages/chassis-events/src/consumer/discard.ts"
    - "chassis:packages/chassis-events/test/types.test.ts"
    - "chassis:packages/chassis-events/etc/chassis-events.api.md"
  created:
    - "chassis:.changeset/05-05-db-any.md"
decisions:
  - "Exported option types take Db<any>; discard and redrive narrow to Db internally (const db: Db = options.db) because Trx<any> does not assign to Trx<unknown>"
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
actuals:
  tokens: 3000
  tasks: 2
  commits: 1
---

# Phase 5 Plan 05: chassis-events accepts a typed Db Summary

`startEvents`, `subscribe`, `redrive`, `discard` and `RedriveWiring` now take `db: Db<any>`, so a service passes its typed `Db<DB>` with no cast and template v5 (05-16) and sample/sample-sink (05-26) can drop `forEvents`.

## Result

- Chassis PR #59, squash-merged at **b0d12a435ed103c08b38b38614001caabe149714** (chassis main). Branch commit 6bca9bb plus a merge of origin/main (05-07, 42eeb80).
- Option types changed (each with a D-25 comment): `StartEventsOptions.db` (runtime.ts), `RedriveWiring.db` (redrive-cli.ts), `SubscribeOptions.db` (subscribe.ts), `DiscardOptions.db` (discard.ts), and `RedriveOptions.db` (redrive.ts, added beyond the plan's list because the plan says "every exported option that takes a database").
- `Db`'s default type argument (`unknown`) is unchanged. Callers passing the untyped `Db` still compile.
- Type test `types: a typed Db<DB> is accepted by startEvents and RedriveWiring` in `test/types.test.ts` assigns a `Db<{ examples: { id: string } }>` to all five option types; `tsc -p tsconfig.test.json` is part of the package `test` script. Red first: before the widening the test file failed with TS2322 (`Typed` not assignable to `Db<unknown>`).
- Checks run: `tsc -p tsconfig.json` and `tsc -p tsconfig.test.json` clean; `pnpm -C packages/chassis-events check` (publint, attw, api-extractor) passes with the refreshed API report; chassis `ci` green (run 46659587536 after a rerun, 46658650879 before main moved).

## Deviations from Plan

**1. [Rule 3 - Blocking] Internal narrowing.** Widening made `Trx<any>` flow into helpers typed `Trx` (TS2345 in discard.ts and redrive.ts). Fixed by `const db: Db = options.db;` at the top of `discard()` and `redrive()`. No behaviour change.

**2. [Rule 2 - scope] `RedriveOptions` also widened** (see above).

**3. Flaky test, not mine.** The first CI run after merging origin/main failed on `chassis-core test/outbound-client.test.ts` (expected `['1500']`, got `['1499']`, a budget-header timing assertion from 05-06). Rerun of the failed job passed. Worth hardening in 05-08, which owns that file next.

**4. JiT skipped** (executor has no subagent tool; type-only widening pinned by a tsc type test). Recorded with `jit.js skip`, and stated in the PR body. Phase-level JiT runs in 05-33.

**5. CI read through `gh api`** (runs and jobs REST endpoints), not `gh run`.

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing. No tag or host step in this plan.

## Known Stubs

None.

## Self-Check: PASSED

PR #59 merged (sha above); changeset, API report and type test were in the squash.
