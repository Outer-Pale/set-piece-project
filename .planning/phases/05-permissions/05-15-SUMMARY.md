---
phase: 05-permissions
plan: 15
subsystem: chassis-release
tags: [release, changesets, chassis, 0.1.7]
requires: ["05-01", "05-02", "05-03", "05-04", "05-05", "05-06", "05-07", "05-08", "05-09", "05-10", "05-11", "05-12", "05-13", "05-14"]
provides: ["@outer-pale/chassis-*@0.1.7 on GitHub Packages, chassis-authz included"]
affects: ["05-16", "05-17", "05-24", "05-26"]
key-files:
  modified:
    - "chassis:packages/*/package.json (all eight at 0.1.7)"
    - "chassis:packages/*/CHANGELOG.md"
    - "chassis:.changeset/ (14 changesets consumed)"
    - ".planning/phases/05-permissions/HARRY-ACTIONS.md"
decisions:
  - "Stayed on 0.1.x (D-35): every pending changeset was patch"
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
actuals:
  tokens: 9000
  tasks: 2
  commits: 2
plan_head_before: e7e6d36
plan_head_after: d890d0f
---

# Phase 5 Plan 15: Release chassis 0.1.7 Summary

The fixed group of eight `@outer-pale/chassis-*` packages moved from 0.1.6 to 0.1.7 through `changeset version`, merged by squash, and was published by `publish.yml` on the push to main. `verify-published` shows eight `ok` lines, chassis-authz among them.

## What happened

- All 14 pending changesets (05-01 to 05-14) were `patch`; none `minor` or `major` (`grep -lE ':\s*(minor|major)\s*$' .changeset/*.md` printed nothing). `changeset version` gave 0.1.7 for all eight (`jq -r .version packages/*/package.json | sort -u` printed `0.1.7`). `.changeset/` holds only `README.md` and `config.json` afterwards.
- chassis-authz: `files` = `dist`, `schemas`; `exports` has `.` and `./write`. `npm pack --dry-run` listed `dist/index.*`, `dist/write.*`, `schemas/bodies/grants.v1.json`, `schemas/bodies/revokes.v1.json`, `schemas/permissions.grant.v1/1.json`. Its CHANGELOG 0.1.7 entry lists 05-10, 05-11, 05-13 and 05-14 (checks, refusal audit, trx.grant, revoke and `./write`).
- `pnpm install --frozen-lockfile` and `pnpm -r build` passed; `chassisVersion` printed `0.1.7` after building chassis-core.
- Chassis PR #66, branch `claude/05-15-release-0.1.7`, title `chore(05): release chassis 0.1.7 (OUT-198)` (Linear OUT-305). PR `ci` run 46675873177 succeeded.
- `jit:run` skipped (`jit.js skip` recorded): version and changelog only (D-37), and this executor has no subagent tool. Said in the PR body.
- Squash merge SHA on chassis main: `4eb8b89ea1aa46c47e5e8676efbf12dc1e5639fb` (main had not moved from 8f8dcfa). `publish` run 46677103620 succeeded; its pack step packed all eight at 0.1.7 (none skipped).
- Local chassis worktree `/home/user/chassis-p5-15` and local branch removed. Deleting the remote branch was refused by the proxy (403); `claude/05-15-release-0.1.7` remains on GitHub, harmless.

## Published check (publish run 46677103620, verify-published job log)

```
published-check @outer-pale/chassis-authz@0.1.7 ok
published-check @outer-pale/chassis-core@0.1.7 ok
published-check @outer-pale/chassis-db@0.1.7 ok
published-check @outer-pale/chassis-eslint-config@0.1.7 ok
published-check @outer-pale/chassis-events@0.1.7 ok
published-check @outer-pale/chassis-http@0.1.7 ok
published-check @outer-pale/chassis-testing@0.1.7 ok
published-check @outer-pale/chassis-tsconfig@0.1.7 ok
```

Saved at `.work/published-0.1.7.txt` (not committed). No `read:packages` token here (D-15), so registry contents are not read directly; they rest on the `files`/`exports` fields, the dry-run pack above and the earlier plans' tests.

## Needs Harry: tags

This session cannot create tags. Also listed in HARRY-ACTIONS.md, Tags section.

| Tag | Commit |
|-----|--------|
| `v0.1.7` | `4eb8b89ea1aa46c47e5e8676efbf12dc1e5639fb` (chassis main) |

`git tag v0.1.7 4eb8b89ea1aa46c47e5e8676efbf12dc1e5639fb && git push origin v0.1.7` in `Outer-Pale/chassis`. No Phase 5 plan depends on the tag (D-34).

## Notes for later plans

- Template files still name 0.1.6 (`template-check.yml`, `pages.yml`, `template/contracts/{{name}}/declarations.json.jinja`); template v5 (05-16) moves them to 0.1.7. Not changed here (release plan is version and changelog only).

## Checkpoints auto-resolved (D-14)

None.

## Deviations from Plan

None of substance. `gh run list`/`view` checks were read through REST (`actions/runs`, `runs/<id>/jobs`, `jobs/<id>/logs`). Commits in Setpiece for this plan: d890d0f (HARRY-ACTIONS) plus the SUMMARY commit; the chassis release commit is d3a50ba on the branch, squashed to 4eb8b89.

## Self-Check: PASSED

- Chassis merge commit 4eb8b89 is on origin main; publish run 46677103620 succeeded with eight published-check lines.
- The `git tag v0.1.7 <40-hex SHA>` line is in HARRY-ACTIONS.md (grep check passed).
