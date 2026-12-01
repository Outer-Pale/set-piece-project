---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 29
subsystem: repo-hygiene
tags: [renovate, scorecard, dockerignore, ci]
requires: []
provides:
  - ".dockerignore excluding secrets/, .env*, generated/"
  - "repo-checks workflow (REQ-3.3, REQ-3.8)"
  - "renovate.json on the chassis preset, 3-day release age"
  - "weekly Scorecard workflow"
affects: [02-26, 02-20]
key-files:
  created:
    - .dockerignore
    - .github/workflows/repo-checks.yml
    - renovate.json
    - .github/workflows/scorecard.yml
key-decisions:
  - "REQ-3.8 check greps services/ for pino( calls and pino imports (spec's stated test form)"
metrics:
  duration: "about 5 min"
  completed: 2026-12-01
status: complete
actuals:
  tokens: 1500
  tasks: 2
  commits: 2
plan_head_before: 073a683e5acf8df1d8d5cf0c54d031c1b28a860f
plan_head_after: 5e9f5e96875c934d0879cf3171c3e4b6cee7e53d
---

# Phase 2 Plan 29: Setpiece repository hygiene Summary

A root `.dockerignore`, a `repo-checks` workflow that fails on a missing entry or a service building its own logger, Renovate extending `github>Outer-Pale/chassis` with a 3-day release age, and a weekly SHA-pinned Scorecard run.

## Commits

- `8546f51` ci(02): add .dockerignore and standing repo checks (OUT-195)
- `5e9f5e9` ci(02): add Renovate on the chassis preset and weekly Scorecard (OUT-195)

## Checks run

- Positive: the `.dockerignore` loop exits 0.
- Negative (acceptance): a copy of `.dockerignore` without `secrets/` made the same loop exit 1.
- Logger check: a fake `services/a/x.ts` containing `pino({})` was matched by the grep; the step passes when `services/` is absent (as now).
- `jq -e '.extends | index("github>Outer-Pale/chassis")' renovate.json` prints 0.
- Every `uses:` in both new workflows is pinned to a 40-character SHA.
- `repo-checks` workflow on pushed commit `5e9f5e9`: success (also `generate`: success).

## Deviations from Plan

None. Plan executed as written.

## Pending / not proven here

- `ossf/scorecard-action` has not run yet (weekly or `workflow_dispatch` only); first result unproven. Pins: scorecard-action v2.4.3 (commit 4eaacf0), codeql-action upload-sarif v3.39.5 (74c1aea). The Scorecard SARIF upload may need code scanning enabled on the repository.
- The `github>Outer-Pale/chassis` preset (`default.json`) is published by plan 02-26; until then Renovate reports a missing preset.
- The `repo-checks` negative case in CI (a pushed commit that is red) was proven locally only, not with a deliberately failing push.

## Known Stubs

None.

## Checkpoints auto-resolved (D-14)

None.

## Self-Check: PASSED

All four files exist; commits 8546f51 and 5e9f5e9 are on `claude/out-195-phase-2` and pushed.
