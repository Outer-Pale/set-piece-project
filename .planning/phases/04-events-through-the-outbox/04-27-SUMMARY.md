---
phase: 04-events-through-the-outbox
plan: 27
subsystem: ci
tags: [pages, schemas, github-actions, reusable-workflow]
requires: [04-11, 04-25]
provides:
  - ".github/workflows/pages.yml calling the chassis Pages job by full SHA"
  - "scripts/test/pages-workflow.test.mjs"
affects: [04-31]
key-files:
  created:
    - .github/workflows/pages.yml
    - scripts/test/pages-workflow.test.mjs
  modified:
    - .planning/phases/04-events-through-the-outbox/HARRY-ACTIONS.md
decisions:
  - "Pinned the call to chassis main d19ee71d5551eae085f1dc7f8e83cd85c985d95d (newest main with pages.yml; template v4 head) with comment # v0.1.6"
status: complete
actuals:
  tasks: 2
  commits: 2
plan_head_before: 99e9703
requirements-completed: [EVT-04]
---

# Phase 4 Plan 27: Setpiece publishes its schemas through the chassis Pages job Summary

Setpiece's `pages.yml` calls the chassis reusable Pages job pinned by a 40-hex SHA, deploys only from main, and its build half is proven in CI on the phase branch.

## Results

- Pinned SHA: `d19ee71d5551eae085f1dc7f8e83cd85c985d95d` (chassis origin/main after `git fetch`; `pages.yml` last changed in 697ac8b, #38).
- Pages run on the branch: **46628863670**, success. `pages / build` success, `pages / deploy` skipped (`deploy: false` path, ref is not main).
- Artifact `github-pages` (id 15478561253) listing, 9 revisions:

```
sample-sink/sample-sink.audit.discard.v1/1.json
sample-sink/sample-sink.example.changed.v1/1.json
sample-sink/sample-sink.example.created.v1/1.json
sample-sink/sample-sink.example.deleted.v1/1.json
sample-sink/sample-sink.record.v1/1.json
sample/sample.audit.discard.v1/1.json
sample/sample.example.changed.v1/1.json
sample/sample.example.created.v1/1.json
sample/sample.example.deleted.v1/1.json
```

  Downloaded the artifact and `cmp`'d `sample/sample.example.created.v1/1.json` against `contracts/sample/schemas/...`: byte identical.
- `node --test scripts/test/pages-workflow.test.mjs`: 4 pass, 0 fail (SHA pin, main-only deploy expression, empty top-level permissions with only `contents: read`, `pages: write`, `id-token: write` on the call, no own concurrency group). The `yaml` package is loaded from `platform/generate` via `createRequire`; `generate.yml` already runs `node --test scripts/test/` after installing that package.
- Other runs at f76204c: compose, kong, repo-checks, lint jobs success; `services.yml` fails at startup, the known tags problem not in scope. `generate` and `realm` were still running when I wrote this.

## Pending for Harry (recorded in HARRY-ACTIONS.md)

- Enable Pages: Settings, Pages, Source "GitHub Actions" (D-16); confirm visibility (Pitfall 12).
- After the OUT-197 merge: `curl -fsS https://outer-pale.github.io/set-piece-project/sample/sample.example.created.v1/1.json | cmp - contracts/sample/schemas/sample.example.created.v1/1.json` (E07 plan S13). Not run: Pages is not enabled and the deploy runs only on main.

## Deviations from Plan

- The plan's run-id verify uses `gh run list` / `gh run download`; I read the same state through the REST API (`actions/runs`, `actions/artifacts/<id>/zip`).
- Task 2's cosign-on-main item was already in HARRY-ACTIONS.md under "After the OUT-197 merge" (from 04-04); not duplicated.

## Checkpoints auto-resolved (D-14)

None.

## Known Stubs

None.

## Self-Check: PASSED
