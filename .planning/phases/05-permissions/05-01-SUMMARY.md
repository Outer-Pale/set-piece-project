---
phase: 05-permissions
plan: 01
subsystem: chassis-events
tags: [outsideTransaction, retry, redrive, chassis]
requires: []
provides:
  - "chassis-events retry timer and redrive run outsideTransaction records (D-24); OUTSIDE_NOT_RETRIABLE removed"
affects: [05-27, 05-15]
key-files:
  modified:
    - "chassis:packages/chassis-events/src/consumer/outside-tx.ts"
    - "chassis:packages/chassis-events/src/consumer/retry.ts"
    - "chassis:packages/chassis-events/src/consumer/redrive.ts"
    - "chassis:packages/chassis-events/src/consumer/loop.ts"
  created:
    - "chassis:packages/chassis-events/test/outside-retry.test.ts"
    - "chassis:packages/chassis-events/test/outside-redrive.test.ts"
    - "chassis:.changeset/05-01-outside-retry.md"
decisions:
  - "runOutside gains an opt-in parkedHead. With it set, runOutside re-checks under the lock that the head's parked row still exists (else result kind changed) and skips the behind check. Without it the live path is unchanged."
status: complete
chassis_pr: 56
chassis_merge_sha: 112d3626fb463e7c63b5aaa8b31e4428216f3458
ci_run: 46657377896
commits: 0
---

# Phase 5 Plan 01: outsideTransaction records retry and redrive Summary

The chassis retry timer and `redrive` now run `outsideTransaction` handlers through `runOutside` with a parked-row finish step, under the key's session lock, so a failed `permissions` apply can land later (D-24). Closes the Phase 4 `OUTSIDE_NOT_RETRIABLE` gap.

## Result

- Chassis PR #56 squash-merged to `Outer-Pale/chassis` main as `112d3626fb463e7c63b5aaa8b31e4428216f3458`; waits for the 0.1.7 release (05-15). Changeset: patch for `@outer-pale/chassis-events`.
- Green CI run 46657377896 (read through REST): `outside-retry.test.ts` (3 tests), `outside-redrive.test.ts` (5 tests), and the existing `outside-tx.test.ts` (7 tests, unchanged) all pass.
- Setpiece commits: `commits: 0` in the frontmatter because this plan changed no Setpiece code; its only Setpiece change is this SUMMARY.
- `OUTSIDE_NOT_RETRIABLE` was never part of the public API, so `etc/chassis-events.api.md` did not change; `pnpm check` passes.

## Tests (named as the plan asks)

`outside-retry.test.ts`: timer retry lands (one inbox row, no parked row, lock free); a failed retry counts the attempt; the live path still waits behind a parked record and the two are handled in order.
`outside-redrive.test.ts`: `outside-redrive-in-order`, `outside-redrive-stops-at-failure`, `outside-retry-throw-frees-lock`, `outside-duplicate-clears-parked`, `discard-unchanged`.

## Deviations from Plan

**1. [Rule 1 - Bug] Parked head counted later parked rows as ahead of it.**
- Found during: first CI run (46655952924): redrive and the "live path waits" test timed out.
- Issue: the plan's wording excluded only the head row from the behind query, so records parked after the head made it report `behind`, and redrive looped forever.
- Fix: with `parkedHead` set, runOutside only checks that the head's row still exists under the lock (new result kind `changed`); a head is first in its key by construction. The live path's behind check is unchanged. redrive throws on an impossible `behind`.
- Commit (chassis): the "a parked head waits behind no one" fix, merged in #56.

**2. CI only starts on a pull request** (`ci.yml` triggers on `pull_request` and `push` to main), so the tracer's CI check ran after the PR was opened, not before. Tasks 1 and 2 shared one push.

**3.** `gh run` was not used; CI state and logs were read with `gh api` (as the brief says).

## Checkpoints auto-resolved (D-14)

None.

## Pending

None for this plan. Host evidence is not needed. JiT skipped on the PR: executors have no subagent tool (D-37); the skip was recorded with `jit.js skip`.

## Needs Harry: tags

None.

## Self-Check: PASSED

PR #56 merged (sha above); CI run 46657377896 success; worktree removed.
