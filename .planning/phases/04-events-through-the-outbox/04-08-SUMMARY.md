---
phase: 04-events-through-the-outbox
plan: 08
subsystem: chassis-testing
tags: [schemas, ci-gates, events]
requires: [04-01]
provides: [schemaGates, compareRevisions]
affects: [04-23, 04-35]
tech-stack:
  added: []
  patterns: [gates compare against git merge-base tree, fail closed on unknown keywords]
key-files:
  created:
    - chassis:packages/chassis-testing/src/schema-gates.ts
    - chassis:packages/chassis-testing/src/schema-compat.ts
    - chassis:packages/chassis-testing/test/schema-gates.test.ts
    - chassis:packages/chassis-testing/test/schema-compat.test.ts
    - chassis:packages/chassis-testing/test/fixtures/schema-gates/
    - chassis:.changeset/04-08-schema-gates.md
  modified:
    - chassis:packages/chassis-testing/src/index.ts
    - chassis:packages/chassis-testing/etc/chassis-testing.api.md
decisions:
  - "Hand-written structural checker (D-15); a new required property is breaking (A6, reversible)"
  - "Only revisions new against the merge-base are compared, each with every earlier revision"
status: complete
actuals:
  tasks: 3
  commits: 3
---

# Phase 4 Plan 08: schemaGates Summary

`schemaGates({ dir, baseRef })` in `chassis-testing` fails an edited published schema revision against the git merge-base tree, a breaking new revision, an unknown keyword, a revision gap and a misnamed file, each proven red on its own fixture.

## Delivered

- Gate names: `edited-revision`, `breaking-revision`, `rev-sequence`, `unknown-keyword`, `file-name`, `base-ref`.
- Layout: `<dir>/<ce_type>/<rev>.json`. Inside git, `baseRef` is required (a missing, unknown or dash-leading ref gives `base-ref`); outside git the edited gate is skipped and every revision counts as new.
- `compareRevisions(old, next)`: checks type, properties, required, items, enum, const, anyOf, format, pattern, min/max bounds; `additionalProperties` only absent or true; any other keyword gives an `unknown keyword` reason.
- Fixtures: 9 `fail-*` plus `pass` and `pass-additive`, each as `base/` (committed) and `head/` (overlaid) in a temp repo. 13 gate tests and 7 compat tests.
- Chassis PR: Outer-Pale/chassis#35, squash-merged as `f25678b4a64d13774c1c0dfff42d61bec7a755fd`. CI run `46604222239` (ci, success); log line `test/schema-gates.test.ts (13 tests)` passed.
- Chassis commits (branch, squashed): 29944e0 (tracer), then compat and gates, then exports/API report/changeset. No Setpiece code changed.

## Deviations from Plan

None in substance. Notes:
- CI state was read through `gh api` REST rather than `gh run list/view`, as the brief says.
- JiT skipped: executor has no subagent tool; phase-level JiT runs in the ship plan (04-31). Stated in the PR body.
- A file that is not valid JSON is reported under `file-name` (no dedicated gate in the plan's list).

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing host-bound. Later use: services call `schemaGates({ dir: contracts/<svc>/schemas, baseRef: SCHEMAS_BASE_REF })` (04-23, 04-35); publish requires the next chassis release (04-21).

## Self-Check: PASSED

Merge SHA is on chassis main; tests and `pnpm check` (API report) green locally and in CI.
