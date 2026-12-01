---
phase: 04-events-through-the-outbox
plan: 21
subsystem: chassis-release
tags: [release, changesets, chassis, 0.1.6]
requires: ["04-01", "04-02", "04-03", "04-05", "04-06", "04-07", "04-08", "04-10", "04-11", "04-13", "04-15", "04-16", "04-18", "04-19", "04-20", "04-32", "04-33", "04-34"]
provides: ["@outer-pale/chassis-*@0.1.6 on GitHub Packages"]
key-files:
  modified:
    - "chassis:packages/*/package.json (all eight at 0.1.6)"
    - "chassis:packages/*/CHANGELOG.md"
    - "chassis:.changeset/ (17 changesets consumed)"
    - ".planning/phases/04-events-through-the-outbox/HARRY-ACTIONS.md"
decisions:
  - "Stayed on 0.1.x (D-35): every pending changeset was patch"
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
actuals:
  tokens: 8000
  tasks: 2
  commits: 1
---

# Phase 4 Plan 21: Release chassis 0.1.6 Summary

The fixed group of eight `@outer-pale/chassis-*` packages moved from 0.1.5 to 0.1.6 through `changeset version`, merged by squash, and published by `publish.yml` on push to main. `verify-published` shows eight `ok` lines.

## What happened

- All 17 pending changesets (04-01 to 04-20, 04-32 to 04-34) were `patch`; none `minor` or `major`. `changeset version` gave 0.1.6 for all eight packages. `.changeset/` holds only `README.md` and `config.json` afterwards.
- `chassisVersion` is read from `packages/chassis-core/package.json`; after building chassis-core it printed `0.1.6`.
- `chassis-events` `files` includes `bin`; `chassis-db` `files` includes `migrations`. The chassis-events CHANGELOG 0.1.6 entry lists the Phase 4 changes.
- Chassis PR #49 on branch `claude/04-21-release-0.1.6`, title `chore(04): release chassis 0.1.6 (OUT-197)` (Linear OUT-274). The PR `ci` run 46621048570 succeeded.
- `jit:run` skipped: version and changelog only, and this executor has no subagent tool (noted in the PR body).
- Squash merge SHA on chassis main: `7f48c714a74993a8da08652cd5012e6488f4176b`. `publish` run 46621941512 succeeded (jobs `publish` and `verify-published`). The post-merge `ci` run 46621941499 was still running when this was written.
- Chassis worktree and branch removed after merge.

## Published check (publish run 46621941512, verify-published job log)

```
published-check @outer-pale/chassis-authz@0.1.6 ok
published-check @outer-pale/chassis-core@0.1.6 ok
published-check @outer-pale/chassis-db@0.1.6 ok
published-check @outer-pale/chassis-eslint-config@0.1.6 ok
published-check @outer-pale/chassis-events@0.1.6 ok
published-check @outer-pale/chassis-http@0.1.6 ok
published-check @outer-pale/chassis-testing@0.1.6 ok
published-check @outer-pale/chassis-tsconfig@0.1.6 ok
```

Saved at `.work/published-0.1.6.txt` (not committed). This environment has no `read:packages` token, so registry contents (that chassis-db ships `migrations/0002_events.sql`, chassis-events ships `bin/redrive.js`) are not read directly; they rest on the `files` fields and the earlier plans' tests. Template v4's `template-check` (04-22) installs the registry version.

## Needs Harry: tags

This session cannot create tags. Also listed in HARRY-ACTIONS.md, Tags section.

| Tag | Commit |
|-----|--------|
| `v0.1.6` | `7f48c714a74993a8da08652cd5012e6488f4176b` (chassis main) |

`git tag v0.1.6 7f48c714a74993a8da08652cd5012e6488f4176b && git push origin v0.1.6` in `Outer-Pale/chassis`. No Phase 4 plan depends on the tag, except callers pinning `release.yml@v0.1.6`.

## Checkpoints auto-resolved (D-14)

None.

## Deviations from Plan

None of substance. The plan's `gh run list` / `gh run view` checks were replaced with the equivalent REST calls (`actions/runs`, `runs/<id>/jobs`, `jobs/<id>/logs`), since only REST works through `gh api`. The plan's `jq .version | sort -u` check was run as a loop over the eight package.json files (all 0.1.6).

## Self-Check: PASSED

- chassis merge commit 7f48c71 is on origin main; publish run succeeded with eight published-check lines.
- The `git tag v0.1.6 <40-hex SHA>` line is in HARRY-ACTIONS.md.
