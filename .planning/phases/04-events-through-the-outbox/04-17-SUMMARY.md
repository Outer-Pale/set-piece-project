---
phase: 04-events-through-the-outbox
plan: 17
subsystem: platform-ops
tags: [slot-recovery, debezium, runbook, shell]
requires: [04-09]
provides:
  - scripts/slot-recovery (the four design-checkpoint 4.2 steps, with refusals)
  - docs/runbooks/slot-recovery.md
  - platform/chain/overrides/slot-test.yaml (test-only 64MB slot cap)
affects: [04-26, 04-28, 04-37]
key-files:
  created:
    - scripts/slot-recovery
    - scripts/test/slot-recovery.test.mjs
    - scripts/test/fixtures/fake-compose
    - docs/runbooks/slot-recovery.md
    - platform/chain/overrides/slot-test.yaml
    - .github/workflows/slot-recovery-lint.yml
decisions:
  - "Exit codes: 2 usage or healthy slot refused, 3 offsets reset refused, 4 step failed or timed out"
  - "Slot check and drop connect to the postgres database as the superuser; an absent slot skips step 2"
status: complete
commits: 3
plan_head_before: 05517dd
plan_head_after: 05ca727
actuals:
  tokens: 9000
  tasks: 3
  commits: 3
---

# Phase 4 Plan 17: Slot recovery runbook Summary

`scripts/slot-recovery <svc> [--dry-run] [--force]` stops the connector, drops the slot, deletes the offsets and resumes it, in that order, entirely through `scripts/compose exec`; proven against a fake Compose, linted in CI.

## Commits

- fbe9efc feat(04): slot-recovery script with fake-Compose tests (Task 1, tracer)
- e719fe4 docs(04): runbook and test-only override (Task 2)
- 05ca727 chore(04): lint workflow (Task 3)

## Checks run

- `node --test scripts/test/`: 25 pass, 0 fail (11 in slot-recovery.test.mjs: four steps in order, healthy slot refused, --force, absent slot, offsets refused with no resume, stop timeout, --dry-run, hyphenated names, usage errors, override shape, scripts/up never names the override).
- `shellcheck` and `bash -n` clean locally.
- CI: `slot-recovery-lint` run 46605435321 on 05ca727, success (read through REST, not `gh run list`). The `services` workflow fails at startup as already known.

## Deviations from Plan

None. Notes: the override restates the base Postgres command from design-checkpoint 4.3 constants because compose.base.yaml is not on this branch; 04-26 must assert it against the real base. `scripts/up` does not exist on this branch, so the "never references slot-test.yaml" test passes vacuously until it lands.

## Pending (host, not faked)

The real recovery (invalidate a slot, run the script, confirm no event lost, and whether Connect accepts DELETE /offsets, OQ-6) runs in plans 04-37 (CI) and 04-29 (host). The `curl` presence in the connect container is assumed, not verified here.

## Checkpoints auto-resolved (D-14)

None.

## Known Stubs

None.

## Self-Check: PASSED
Files and commits fbe9efc, e719fe4, 05ca727 exist.
