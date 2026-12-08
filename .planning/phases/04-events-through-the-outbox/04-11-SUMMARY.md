---
phase: 04-events-through-the-outbox
plan: 11
subsystem: chassis-ci
tags: [github-actions, pages, schemas, contract-gates, chassis]
requires: [04-07, 04-08]
provides:
  - "chassis:.github/workflows/pages.yml, a reusable full-site schema publishing job"
  - "release.yml contract job: declarations export diff and the schemaGates revision gate"
affects: [04-27, 04-21, 04-35]
key-files:
  created:
    - "chassis:.github/workflows/pages.yml"
    - "chassis:.github/workflows/pages-fixture.yml"
    - "chassis:fixtures/pages/"
    - "chassis:fixtures/contract/svc/contracts/contract-fixture/{declarations.json,asyncapi.yaml,schemas/}"
  modified:
    - "chassis:.github/workflows/release.yml"
    - "chassis:.github/workflows/contract-fixture.yml"
    - "chassis:.github/workflows/lint-workflows.yml"
    - "chassis:fixtures/contract/svc/src/main.ts"
    - "chassis:fixtures/contract/svc/package.json"
    - "chassis:pnpm-lock.yaml"
decisions:
  - "pages.yml has an optional problems-dir input (default problems): a folder of Problem pages is copied unchanged to /problems/. No Setpiece folder exists yet, so nothing is published there today"
  - "A check-only run (deploy false) gets its own concurrency group, so a fixture or PR run can never replace a queued main deploy"
  - "pages.yml refuses an empty site, a revision file outside <svc>/schemas/<ce_type>/<rev>.json, and a service named problems"
  - "Callers must grant contents: read, pages: write and id-token: write even with deploy false (same startup rule as release.yml)"
status: complete
commits: 1
plan_head_before: n/a
plan_head_after: n/a
actuals:
  tokens: 14000
  tasks: 3
  commits: 1
---

# Phase 4 Plan 11: The reusable Pages job and the schema contract steps Summary

The chassis now has a reusable `pages.yml` that rebuilds the whole schema site from every committed `contracts/*/schemas/<ce_type>/<rev>.json` (byte for byte, one `pages` concurrency group, deploy only from `refs/heads/main`), and the `contract` job of `release.yml` also diffs the declarations export and runs `schemaGates`. Each is proven in CI by a fixture.

All code is in `Outer-Pale/chassis`; the only Setpiece commit is this SUMMARY (`commits:` counts chassis PR commits squashed into one).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/38 (Linear OUT-264), squash-merged
- Merge SHA: 697ac8bbfa2c5320225439ce5ecf8aeadf3e77e8 (chassis main)
- Final CI runs on the branch head: ci 46606210770, lint-workflows 46606210764, pages-fixture 46606210829, contract-fixture 46606210774, release-fixture 46606210860, base-image 46606210945, all success.
- Proof lines in the logs: `PASS pages: 4 revisions byte-identical`; `expected failure ok: export and diff: stale asyncapi.yaml`, `... schema revisions: edited revision (output names 'edited-revision')`, `... schema revisions: breaking revision (output names 'breaking-revision')`.
- Pin for Setpiece's call (plan 04-27): `Outer-Pale/chassis/.github/workflows/pages.yml@697ac8bbfa2c5320225439ce5ecf8aeadf3e77e8` or the later main SHA that is newest when 04-27 runs (0.1.6 release, 04-21). Callers must grant `contents: read`, `pages: write`, `id-token: write`, and must not set their own concurrency group `pages`.
- Pinned actions: `actions/upload-pages-artifact` fc324d3 (v5.0.0), `actions/deploy-pages` 368f825 (v5.0.1), `actions/download-artifact` 9000827 (v8.0.2), SHAs read with `git ls-remote`.

## What was built

- **pages.yml** (`on: workflow_call`, inputs `deploy`, `working-directory`, `problems-dir`): `build` job copies each revision with `cp` to `_site/<svc>/<ce_type>/<rev>.json`, writes `_site/index.json` (sorted list of paths), uploads the artifact; `deploy` job (`pages: write`, `id-token: write`, environment `github-pages`) runs only when `inputs.deploy && github.ref == 'refs/heads/main'`.
- **pages-fixture.yml**: calls it with `deploy: false` on `fixtures/pages` (two services, three types, four revisions, one with CRLF and no trailing newline, one with a non-ASCII byte), then `cmp`s each file in the extracted artifact and checks `find` shows nothing else under the service folders and that `index.json` lists exactly them.
- **release.yml**: Gate 1 now also runs `chassis declarations export`, so the `git status --porcelain -- contracts` check covers `schemas/`, `asyncapi.yaml` and `declarations.json`. New Gate 4 runs `schemaGates` over each `contracts/*/schemas` against the last `v*` tag or `origin/main`, printing every finding.
- **contract-fixture.yml**: the fixture service now declares one event with a committed revision; the good case passes all four gates and three new red cases are required to name their cause.

## Deviations from Plan

**1. [Rule 3 - Blocking] lint-workflows rejected the local `uses: ./.github/workflows/pages.yml` call**
- **Found during:** CI on the PR (the unpinned-uses check allowed only release.yml)
- **Fix:** allow `pages.yml` beside `release.yml` in `.github/workflows/lint-workflows.yml`. Also replaced template literals inside single-quoted node scripts (shellcheck SC2016).
- **Files modified:** chassis `lint-workflows.yml`, `release.yml`, `contract-fixture.yml`

**2. [Rule 2 - Missing critical] Gate 4 needs `@outer-pale/chassis-testing` resolvable from the fixture service**
- **Fix:** added it as a workspace dependency of `fixtures/contract/svc` (lockfile updated). In callers it is already a devDependency for `conformance()`.

**3. Check method:** the plan's verify commands use `gh run list` and `gh run view`; I read the same runs and logs through `gh api` (`actions/runs`, `jobs`, `jobs/<id>/logs`), as the brief says. `jit:run` skipped: the executor has no subagent tool, recorded in the PR body; phase-level JiT runs in 04-31.

The fixture has four revisions over three types, not the plan's three over two; the proof is unchanged.

## Checkpoints auto-resolved (D-14)

None.

## Pending (not provable here)

- Real-URL check (E07 plan S13: `sample`'s first revision returns byte for byte): needs Pages enabled on `Outer-Pale/set-piece-project` (Harry, D-16) and the call from plan 04-27 running on main. Recorded in HARRY-ACTIONS.md.
- Needs Harry: tags: none from this plan.

## Known Stubs

None.

## Threat Flags

None. T-04-31 (deploy only from main, `pages: write` only on the deploy job) and T-04-32 (byte copy, `cmp` in the fixture) are mitigated as planned.

## Self-Check: PASSED

- Chassis main contains `.github/workflows/pages.yml` at merge 697ac8b; `grep -c "group: pages"` is 1; three SHA-pinned `uses` plus checkout.
- The PR was merged by squash; the worktree `/home/user/chassis-p4-11` was removed.
