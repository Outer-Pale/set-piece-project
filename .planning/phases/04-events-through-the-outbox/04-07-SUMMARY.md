---
phase: 04-events-through-the-outbox
plan: 07
subsystem: chassis-core
tags: [declarations, schemas, asyncapi, chassis]
requires: [04-02]
provides:
  - "chassis declarations export writes schemas/<type>/<rev>.json and asyncapi.yaml"
affects: [04-08, 04-10, 04-11, 04-35]
key-files:
  created:
    - "chassis:packages/chassis-core/src/declarations/asyncapi.ts"
    - "chassis:packages/chassis-core/test/asyncapi.test.ts"
    - "chassis:packages/chassis-core/test/fixtures/events-service/main.ts"
    - "chassis:.changeset/04-07-schema-export.md"
  modified:
    - "chassis:packages/chassis-core/src/cli/declarations-export.ts"
    - "chassis:packages/chassis-core/src/cli/main.ts"
    - "chassis:packages/chassis-core/src/define-service.ts"
    - "chassis:packages/chassis-core/src/index.ts"
    - "chassis:packages/chassis-core/test/declarations-export.test.ts"
    - "chassis:packages/chassis-core/package.json"
    - "chassis:pnpm-workspace.yaml"
    - "chassis:pnpm-lock.yaml"
    - "chassis:packages/chassis-core/etc/chassis-core.api.md"
decisions:
  - "Revision schemas ride on the events items as `schema`; declarations() strips them; Service.schemas() returns them"
  - "asyncapi info.version is the constant 1.0.0 (contract versions are type names and revisions)"
  - "@scarf/scarf postinstall denied in allowBuilds"
status: complete
commits: 1
plan_head_before: n/a
plan_head_after: n/a
actuals:
  tokens: 14000
  tasks: 3
  commits: 1
---

# Phase 4 Plan 07: Schema revision files and asyncapi.yaml Summary

`chassis declarations export` now writes each declared event, command and audit schema to `schemas/<ce_type>/<rev>.json` and, for a service with `events`, an AsyncAPI 3.1.0 `asyncapi.yaml` that `@asyncapi/parser` 3.6.6 parses with no error diagnostic. Output is byte-identical across runs.

All code is in `Outer-Pale/chassis`; the only Setpiece commit is this SUMMARY (`commits:` counts chassis commits here).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/36 (Linear OUT-260), squash-merged
- Merge SHA: acb6fbfbe62656ebb97a89b40758ba7310125607
- CI run on the branch: 46604225700, success; log line `✓ test/asyncapi.test.ts (4 tests)`
- Branch commit before squash: 9be20c8. Worktree removed.
- Local: chassis-core `pnpm test` 71 passed; `pnpm run check` green after refreshing the API report.

## API (for 04-08, 04-10, 04-35)

- `defineService({ events })` takes `EventsInput`: each `types`, `commands` and `audits` item may carry `schema` (a JSON Schema object). `declarations()` omits it. New `Service.schemas(): RevisionSchema[]` (`{ type, rev, kind: "event"|"command"|"audit", schema }`); `ServiceDefinition` now includes `schemas`.
- `exportDeclarations(service, outDir)` now returns `string[]` (every written path, declarations.json first), not one path; the CLI prints a `wrote` line per file.
- Exported: `buildAsyncApi`, `renderAsyncApi`, types `EventSchema`, `EventsInput`, `RevisionSchema`.
- Refusals (thrown before anything is written, message names kind, type and rev): `$schema` not `https://json-schema.org/draft/2020-12/schema`; top-level `additionalProperties: false`.

## Exported file layout (fixture service `sample`)

```
contracts/sample/declarations.json                      (no schema bodies)
contracts/sample/asyncapi.yaml                          (3.1.0, info.version 1.0.0)
contracts/sample/schemas/sample.example.created.v1/1.json
contracts/sample/schemas/sample.sink.ping.v1/1.json     (command)
contracts/sample/schemas/sample.audit.refused.v1/1.json (audit)
```

AsyncAPI shape: channel `ev.<svc>.<aggregate>` (messages = declared types, payload = highest rev's schema) with a send operation `publish.<aggregate>`; `audit.<svc>` with `publish.audit`; `cmd.<svc>` with `receive.commands` when commands exist; one channel per subscription topic and a receive operation `subscribe.<subscriber>`. Operation channel refs are `#/channels/<address>`. A subscription to a foreign topic yields a channel with no messages.

## Deviations from Plan

**1. [Rule 3 - Blocking] `@scarf/scarf` postinstall outside allowBuilds**
- **Found during:** Task 2 (`pnpm install`, `strictDepBuilds` failed with ERR_PNPM_IGNORED_BUILDS)
- **Issue:** the parser's Stoplight Spectral tree pulls `@scarf/scarf` 1.4.0, whose postinstall (`node ./report.js`) reports install analytics. The brief says stop on an install script outside allowBuilds if genuinely alarming. It is a known analytics reporter (scarf-js), not a typo-squat, and was never run.
- **Fix:** denied it in `allowBuilds` (`"@scarf/scarf": false`) with a review comment, like ssh2 and cpu-features. Install then succeeds and the parser works without it.
- **Commit:** 9be20c8 (squashed into acb6fbf)

**2. JiT skipped:** the executor has no subagent tool; `jit.js skip` recorded the reason and the PR body says so. Phase-level JiT runs in the ship plan.

**3. Verify commands:** read CI state and logs through REST (`gh api .../actions/runs`, `.../jobs/<id>/logs`) instead of `gh run list`/`gh run view`, checking the same lines.

## Checkpoints auto-resolved (D-14)

Package legitimacy for `@asyncapi/parser` 3.6.6: approved from the RESEARCH audit (OK, test-only); `npm view @asyncapi/parser@3.6.6` shows version 3.6.6, an npmjs tarball, no install script of its own. The transitive `@scarf/scarf` case is Deviation 1.

## Pending

- Tags: none. Host evidence: none needed.
- 04-08 (schemaGates) reads the committed `schemas/**` files; 04-10 fills `schema` from `src/events/*.ts`.

## Known Stubs

None.

## Self-Check: PASSED

PR 36 merged (acb6fbf); branch CI run 46604225700 success with the asyncapi test line.
