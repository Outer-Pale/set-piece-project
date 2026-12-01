---
phase: 03-tenant-scoped-data
plan: 02
subsystem: chassis
tags: [declarations, idempotency, chassis-core, chassis-http]
requires: []
provides:
  - "declarations v1 optional `database: { poolMax }` and defineService `database` option"
  - "route `idempotent: 'required' | 'optional' | 'none'`, checked at start-up"
affects: [03-04, 03-07, 03-11, 03-12, 03-19, 03-20]
key-files:
  modified:
    - "chassis:packages/chassis-core/src/declarations/schema.ts"
    - "chassis:packages/chassis-core/schema/declarations.v1.json"
    - "chassis:packages/chassis-core/src/define-service.ts"
    - "chassis:packages/chassis-http/src/routes.ts"
    - "chassis:packages/chassis-http/src/index.ts"
  created:
    - "chassis:packages/chassis-http/test/route-declaration.test.ts"
    - "chassis:.changeset/03-02-declarations-idempotent.md"
decisions:
  - "PERMISSIONS_SERVICE and the Idempotency type are exported from chassis-http; the declarations keep idempotent as a boolean (GET true, required/optional true, none false)"
status: complete
commits: 2
plan_head_before: 11544be
plan_head_after: 9020d373f1cb3ddd5a3c43a73c59da2d80900ab9
actuals:
  tokens: 9000
  tasks: 2
  commits: 2
---

# Phase 3 Plan 02: Declarations database field and idempotency declaration Summary

Declarations v1 gains an optional `database: { poolMax }` field, and POST, PUT, PATCH and DELETE routes must declare `idempotent` as `required`, `optional` or `none`, refused at start-up otherwise.

## Result

- Chassis PR: Outer-Pale/chassis#17, squash-merged. Merge SHA `9020d373f1cb3ddd5a3c43a73c59da2d80900ab9` on main. CI green on the PR head (check, node25-refused) after merging origin/main (which had #16, the lint plan).
- Commits on the branch (before squash): `ab0dfaa` (database field), `37d0fc7` (idempotent check).
- Local checks: chassis-core 42 tests pass, chassis-http 68 pass (6 skipped as before), `pnpm -r check` clean after refreshing the two API reports.

## Exact `database` JSON Schema fragment (plan 03-07 vendors this)

Under `properties` of `declarations.v1.json`; `database` is not in `required`; `schemaVersion` stays 1.

```json
{"additionalProperties":false,"properties":{"poolMax":{"maximum":100,"minimum":1,"type":"integer"}},"required":["poolMax"],"type":"object"}
```

## Deviations from Plan

**1. [Rule 3 - Blocking] Existing chassis-http test fixtures moved from `idempotent: true` to `"optional"`.** The new `RouteDeclaration.idempotent` type no longer accepts a boolean, so nine test and fixture files (auth, conformance, deadline, http, none-internal, problem tests; conformance, none-internal, slow fixtures) were changed to `"optional"`. Test behaviour is unchanged. Chassis-core's own fixtures use `RouteMeta` (boolean) and were not touched. `template/` was not edited, as the plan said.

**2. jit:run skipped** (`jit.js skip`): small additive change, each behaviour pinned by new tests, full suites green.

## Notes for later plans

- The template's route and `sample` / `edge-auth` routes still declare `idempotent: true`; they move in 03-19 and 03-20 (they must use the new strings when they take chassis 0.1.4).
- `NONE_INTERNAL_SERVICE` is still not exported from chassis-http (unchanged); `PERMISSIONS_SERVICE` is.
- A fresh chassis worktree needs `pnpm -r build` before chassis-http tests resolve `@outer-pale/chassis-testing`.

## Checkpoints auto-resolved (D-14)

None.

## Needs Harry: tags

None.

## Pending host evidence

None; every check here runs locally and in chassis CI.

## Self-Check: PASSED

Merge SHA verified on origin/main; schema fragment read from origin/main.
