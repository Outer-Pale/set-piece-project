---
phase: 05-permissions
plan: 21
subsystem: platform-generator
tags: [openfga, fga, generator, authz]
requires: ["05-19"]
provides: ["fga/base.fga", "fga/fga.mod", "fga/model.json generation (buildFga)"]
affects: ["05-22", "05-23"]
tech-stack:
  added: ["@openfga/syntax-transformer 0.2.3 (platform/generate devDependency only)"]
key-files:
  created: [fga/base.fga, platform/generate/fga.ts, platform/generate/test/fga.test.ts, platform/generate/test/golden/fga.mod, platform/generate/test/golden/model.json, platform/generate/test/fixtures/fga/sample.fga, platform/generate/test/fixtures/fga/sample-sink.fga]
  modified: [platform/generate/main.ts, platform/generate/package.json, platform/generate/pnpm-lock.yaml]
key-decisions:
  - "authz.model is a path relative to services/<svc>/ (for example src/authz/model.fga); fga.mod lists it as ../services/<svc>/<model>"
  - "generate() takes an optional readFile input (repository-relative); readInputs supplies it from the root"
status: complete
metrics:
  tasks: 3
  commits: 1
plan_head_before: e5f1591dbe734b6e333bd9564e3dbc471509011a
plan_head_after: 4583586
actuals:
  tokens: 9000
  tasks: 3
  commits: 1
---

# Phase 5 Plan 21: The generator writes fga/fga.mod and the composed model Summary

`buildFga` composes `fga/base.fga` with each service's `authz.model` module into `fga/fga.mod` (schema 1.2, base first, then services sorted by name) and a deterministic `fga/model.json`, and refuses a missing, unparseable or non-composing module naming the service.

## Checkpoints auto-resolved (D-14)

**Task 1, package legitimacy for @openfga/syntax-transformer 0.2.3: approved.** `npm view` output:

```
version = '0.2.3'
repository.url = 'git://github.com/openfga/language.git'
license = 'Apache-2.0'
maintainers = [ 'aaguiarz', 'rhamzeh_auth0', 'openfgateam <contact@openfga.dev>' ]
dependencies = { ajv: '^8.18.0', yaml: '^2.8.2', antlr4: '^4.13.2' }
time.0.2.3 = 2026-11-17T12:24:11.634Z   (14 days before this run)
scripts: no install or postinstall (only prepublishOnly and postpublish)
```

All fields match the RESEARCH audit. `pnpm add` passed the workspace supply-chain policy (minimumReleaseAge, trustPolicy, strictDepBuilds) with no build scripts.

## Base module (fga/base.fga)

```
module base
type user
type app
type tenant
  relations
    define member: [user]
type floor
  relations
    define tenant: [tenant]
```

## What was checked

- `pnpm test` in platform/generate: 20 files, 199 tests pass, including the 7 in `test/fga.test.ts` (modules compose; generate() writes both; no-authz no files; module missing; unparseable; compose error; stale `--check`).
- `node platform/generate/main.ts --check`: "Generated files are current (11)". It caught a TypeScript parameter property in `fga.ts` that vitest accepted but Node's strip-only mode refused; fixed before commit.
- CI: `generate` run 46656727213 succeeded on commit 4583586 (and the pushed head 6f234d2).
- `jq -e '[.type_definitions[].type] | index("tenant") and index("sample_example")' platform/generate/test/golden/model.json` prints true.

## Deviations from Plan

None to the plan's behaviour. Notes:

- The committed repo has no service declaring `authz` yet, so `fga/fga.mod` and `fga/model.json` are not written for the real repository; only the golden (fixture) output exists. They appear when 05-24/05-26 add `authz` to a service.
- Per-module error attribution: composition is tried for the whole set first; on failure each module is retried alone with the base to name the offending service.
- OQ-5 (does the real `fga` CLI accept `../services/...` module paths) is left to the 05-23 CI job, as the plan states.
- `gh run list` replaced by the REST runs endpoint.
- Other workflows on the pushed commit: `services` fails at startup (known, until chassis tags exist); not related.

## Known Stubs

None.

## Self-Check: PASSED

Files exist (fga/base.fga, fga.ts, test, goldens, fixtures); commit 4583586 is on `claude/out-198-phase-5` and pushed.
