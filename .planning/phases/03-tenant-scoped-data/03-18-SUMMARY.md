---
phase: 03-tenant-scoped-data
plan: 18
subsystem: chassis-release
tags: [release, changesets, chassis, 0.1.4]
requires: [03-01, 03-02, 03-03, 03-05, 03-06, 03-08, 03-09, 03-12, 03-15, 03-16, 03-17]
provides: ["@outer-pale/chassis-*@0.1.4 on GitHub Packages"]
key-files:
  modified:
    - "chassis:packages/*/package.json (all eight at 0.1.4)"
    - "chassis:packages/*/CHANGELOG.md"
    - "chassis:.changeset/ (12 changesets consumed)"
decisions:
  - "Stayed on 0.1.x (D-25): every pending changeset was patch"
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
actuals:
  tokens: 6000
  tasks: 2
  commits: 0
---

# Phase 3 Plan 18: Release chassis 0.1.4 Summary

The fixed group of eight `@outer-pale/chassis-*` packages moved to 0.1.4 through `changeset version`, merged by squash, and published by `publish.yml` on push to main. `verify-published` shows eight `ok` lines.

## What happened

- All 12 pending changesets were `patch` (none `minor`). That includes 02-15's `chassis-version-from-package.md`, which is consumed. `chassisVersion` is read from `packages/chassis-core/package.json` (`src/version.ts`), so it reports 0.1.4.
- Chassis PR #27 on branch `claude/03-18-release-0.1.4`, title `chore(03): release chassis 0.1.4 (OUT-196)`. CI green on the PR (ci run on head 7817bc2).
- `.changeset/` holds only `README.md` and `config.json` after versioning.
- `jit:run` skipped: version and changelog only.
- Squash merge SHA on chassis main: `7846be5d097bbf7657396dc394da399c34e421bf`. Post-merge `ci` run 46587372952 and `publish` run 46587372956 both succeeded.

## Published check (publish run 46587372956, verify-published job)

```
published-check @outer-pale/chassis-authz@0.1.4 ok
published-check @outer-pale/chassis-core@0.1.4 ok
published-check @outer-pale/chassis-db@0.1.4 ok
published-check @outer-pale/chassis-eslint-config@0.1.4 ok
published-check @outer-pale/chassis-events@0.1.4 ok
published-check @outer-pale/chassis-http@0.1.4 ok
published-check @outer-pale/chassis-testing@0.1.4 ok
published-check @outer-pale/chassis-tsconfig@0.1.4 ok
```

Saved in the chassis checkout at `.work/published-0.1.4.txt` (not committed). This session has no `read:packages` token, so the registry contents (that chassis-db ships `migrations/0001_idempotency.sql`, that chassis-testing ships `startTestPostgres`) are not read directly; they rest on the earlier plans' package tests and `files` fields. That is pending a check from a token that can read the registry (plan 03-19's `template-check` installs it).

## Needs Harry: tags

This session cannot create tags. Create when convenient:

| Tag | Commit |
|-----|--------|
| `v0.1.4` | `7846be5d097bbf7657396dc394da399c34e421bf` (chassis main) |

Callers that pin `release.yml@v0.1.4` wait for it; no Phase 3 plan depends on the tag.

## Checkpoints auto-resolved (D-14)

None.

## Deviations from Plan

None. The plan's automated check for Task 1 (`jq ... | sort -u`) was run as the equivalent of reading all eight versions (all 0.1.4); the publish check used the job log directly (the `gh run view --log` form was replaced with the REST jobs logs endpoint, since only REST works through `gh api`).

## Self-Check: PASSED

- chassis merge commit 7846be5 exists on origin main; publish run succeeded.
