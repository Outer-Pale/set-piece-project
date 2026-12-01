---
phase: 03-tenant-scoped-data
plan: 03
subsystem: chassis-lint
tags: [eslint, rls, lint, chassis]
requires: []
provides:
  - "chassis-eslint-config rules banning pg imports, new Pool and sql.raw (E06 DB-3)"
affects: [chassis-db, template v3, sample]
key-files:
  created:
    - "chassis:packages/chassis-eslint-config/test/no-raw-db.test.mjs"
    - "chassis:packages/chassis-eslint-config/test/fixtures/{imports-pg,new-pool,sql-raw,clean}.ts"
    - "chassis:.changeset/03-03-no-raw-db-lint.md"
  modified:
    - "chassis:packages/chassis-eslint-config/index.js"
    - "chassis:packages/chassis-eslint-config/package.json"
decisions: []
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
actuals:
  tokens: 2500
  tasks: 2
  commits: 1
requirements-completed: [DATA-02]
---

# Phase 3 Plan 03: Lint, no raw database path outside chassis-db Summary

The shared ESLint config now fails service code that imports `pg`, `pg-pool` or `postgres`, calls `new Pool(...)` or calls `sql.raw(...)`, so `db.tx` is the only query path (DATA-02, E06 DB-3).

## What was done

- `index.js` appends a flat config for `**/*.{ts,mts,js,mjs}` with `no-restricted-imports` and `no-restricted-syntax` (selectors for `new Pool` and `sql.raw`), each with a message pointing to `db.tx` (E06 DB-3).
- `package.json` gets `"test": "node --test test/"`, so root `pnpm test` (`pnpm -r --if-present test`) runs it.
- `test/no-raw-db.test.mjs` lints four fixtures through the ESLint API: `imports-pg` (one `no-restricted-imports`), `new-pool` (one `no-restricted-syntax` naming Pool), `sql-raw` (one naming sql.raw) and `clean` (zero from the two rules).
- Patch changeset for `@outer-pale/chassis-eslint-config`. No dependency added; `pnpm-lock.yaml` untouched.

## Chassis PR

- PR #16 `Outer-Pale/chassis`, squash-merged. Merge SHA `8ac4d2ab9bac1fc0f34188c91f79c51d40d8cdaf` (branch commit 2b2774c). Branch `p3-03` in worktree `/home/user/chassis-p3-03`, since removed.
- CI (`ci`) green on the PR before merge; main had not moved, so no merge from origin/main was needed.
- Checks run: `pnpm test` printed 4 passing subtests, 0 fail; `pnpm build && pnpm check` passed locally.
- `jit:run`: skipped (lint config whose own fixtures pin each pattern, no runtime code).

## Deviations from Plan

None in substance. Notes:
- The branch is `p3-03` and the worktree `/home/user/chassis-p3-03`, per the dispatch, not the plan's `claude/03-03-no-raw-db-lint`.
- The commit title is `feat(eslint-config): ... (OUT-196)` (chassis convention from the brief), not `<type>(03): ...`.
- The scoped override for chassis-db's own sources was not needed: this config is not applied to the chassis repo's own packages (no `check` script lints with it). Plan 03-01 should add the override only if it later makes chassis-db lint with this config.
- The plan's second automated verify (grep for `no-raw-db` in the CI log) was not run literally; CI runs `pnpm test`, which includes the package's test script, and it passed locally with the four case names printed.
- Fixtures are only parsed, never type-checked, so `clean.ts` imports `@outer-pale/chassis-db` and `kysely` without them resolving.

## Checkpoints auto-resolved (D-14)

None.

## Needs Harry: tags

None. No host evidence is needed by this plan.

## Known Stubs

None.

## Self-Check: PASSED

PR #16 is merged (merge SHA recorded above), and the four fixtures and test file were present in the commit.
