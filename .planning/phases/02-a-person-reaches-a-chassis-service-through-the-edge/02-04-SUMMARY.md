---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 04
subsystem: chassis
tags: [typebox, json-schema, yaml, config, secrets, declarations]
requires: ["02-01"]
provides:
  - "chassis:packages/chassis-core/schema/declarations.v1.json, the declarations hand-off contract (REQ-5.13)"
  - "DeclarationsV1 TypeBox schema and type, exported from @outer-pale/chassis-core"
  - "loadConfig, loadConfigOrExit, describeConfig, ConfigError (REQ-3.5 to 3.7)"
  - "golden sample declarations at chassis:packages/chassis-core/test/fixtures/declarations/sample.json"
affects: [02-07, 02-08, 02-09]
tech-stack:
  added: [typebox 1.4.7, yaml 2.9.1, vitest 5.1.2, "@types/node 26.6.11"]
  patterns: [JSON Schema written from TypeBox and compared by test, secrets as files, one-pass config validation]
key-files:
  created:
    - "chassis:packages/chassis-core/src/declarations/schema.ts"
    - "chassis:packages/chassis-core/src/declarations/write-schema.ts"
    - "chassis:packages/chassis-core/schema/declarations.v1.json"
    - "chassis:packages/chassis-core/src/config/load.ts"
    - "chassis:packages/chassis-core/src/config/secrets.ts"
    - "chassis:packages/chassis-core/src/config/describe.ts"
    - "chassis:packages/chassis-core/test/declarations-schema.test.ts"
    - "chassis:packages/chassis-core/test/config.test.ts"
    - "chassis:packages/chassis-core/test/fixtures/"
  modified:
    - "chassis:packages/chassis-core/package.json"
    - "chassis:packages/chassis-core/tsconfig.json"
    - "chassis:packages/chassis-core/src/index.ts"
    - "chassis:packages/chassis-core/etc/chassis-core.api.md"
    - "chassis:pnpm-workspace.yaml"
    - "chassis:pnpm-lock.yaml"
decisions:
  - "Environment override naming rule (the spec leaves it open): a setting at path a.bC maps to A__B_C (camelCase to SNAKE, nested paths joined with __); only variables that map to a schema leaf are read, all others are ignored"
  - "Secrets are declared by name in loadConfig's `secrets` option, not marked in the TypeBox schema; the names equal the declarations `secrets` list"
  - "A secret's name in the environment (raw name or its upper-snake form) is an error, so the value cannot change and the operator is told"
status: complete
metrics:
  tasks: 2
  completed: 2026-12-01
plan_head_before: 652b6a091ea0aacc194dc1e1fea190a1189e2b27
plan_head_after: a16dd96ff3e56c911fe34aaa3f173ad6d0d79184
actuals:
  tokens: 14000
  tasks: 2
  commits: 3
---

# Phase 2 Plan 04: Declarations schema v1 and the chassis config loader Summary

Declarations schema v1 exists as a TypeBox schema and a committed `declarations.v1.json` shipped in the package, and `chassis-core` loads YAML config with validated env overrides, reports every error at once, reads secrets only from `/run/secrets/chassis/<name>`, and describes config with secrets hidden.

## Chassis delivery (Outer-Pale/chassis)

- Branch `claude/02-04-declarations-config`, PR #2, squash-merged as `a16dd96ff3e56c911fe34aaa3f173ad6d0d79184`; CI (`check`, `node25-refused`) green on the branch head `b18f10b`.
- Branch commits (`actuals.commits` counts these): `0f66914` schema v1 (Task 1), `d6ddae1` config tests red, `b18f10b` config loader green (Task 2). `plan_head_before` is chassis main after plan 02-01; `plan_head_after` is the squash commit.
- Chassis commits are in the chassis repository, so no Setpiece task commits exist besides this SUMMARY.

## Checks run

- `pnpm --filter @outer-pale/chassis-core test`: 16 tests passed (6 schema, 10 config).
- `pnpm --filter @outer-pale/chassis-core run schema:write` then `git diff --exit-code` on the JSON: clean.
- `jq` acceptance: `schemaVersion.const` prints `1`; route `timeoutMs.maximum` prints `18000`.
- `grep -c "/run/secrets/chassis" src/config/secrets.ts` prints `1`.
- The test "two invalid values and one secret override give three errors" asserts error count 3 and that the env value is not in any error.
- `pnpm check` (publint, attw, API Extractor) passed with the updated API report; chassis CI green.
- `jit:run`: triage said run; skipped by decision (new self-contained modules, tests written first with a red commit); recorded in the PR body.
- Tracer gate (Task 1): the plan's two verify commands re-run green before Task 2 started.

## Checkpoints auto-resolved (D-14)

None in this plan. Package legitimacy for the new catalog entries (typebox, yaml, vitest, @types/node): `npm view` returned sinclairzx81/typebox, eemeli/yaml, vitest-dev/vitest and DefinitelyTyped. The first three were in plan 02-01's cleared list; `@types/node` is new (see Deviations). Install succeeded with `strictDepBuilds` and an empty `allowBuilds`, and pnpm printed "Lockfile passes supply-chain policies".

## Deviations from Plan

**1. [Rule 3 - Blocking] Dependencies and config the plan did not list.** The catalog had none of typebox, yaml, vitest. Added them, plus `@types/node` (the shared tsconfig sets `types: []` and the loader uses `node:fs`), and `"types": ["node"]` in chassis-core's tsconfig. `@types/node` is a DefinitelyTyped package the plan 02-01 clearance did not name; checked with `npm view`, expected repository. Files: `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `package.json`, `tsconfig.json`.

**2. [Rule 3] Extra files.** `src/declarations/write-schema.ts` (the `schema:write` entry) and `test/fixtures/config/{config,bad}.yaml`. `renderDeclarationsSchema` is exported from `schema.ts` for the equality test but not from the package entry.

**3. Spec gap, decided.** REQ-3.5 names a "naming rule" for env overrides that the spec does not define; see the first decision above. Plans 02-09 and later that build Compose entries should follow it.

**4. Added `loadConfigOrExit`.** The plan says to print every error and exit non-zero; `loadConfig` throws `ConfigError`, and `loadConfigOrExit` prints each error and exits 1 (write and exit are injectable for tests).

## Pending

Nothing needs the host.

## Known Stubs

None.

## Threat Flags

None. T-02-10, T-02-11 and T-02-12 are covered by tests: no secret value in errors or describe, env secret override refused, committed JSON equals a fresh render with `additionalProperties: false`.

## Self-Check: PASSED

Chassis commits `0f66914`, `d6ddae1`, `b18f10b` are on the PR branch and `a16dd96` is on chassis main; the schema, loader and test files exist there.
