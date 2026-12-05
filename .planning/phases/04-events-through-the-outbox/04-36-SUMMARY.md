---
phase: 04-events-through-the-outbox
plan: 36
subsystem: services
tags: [sample, command-target, audit, three-kinds, connect, faults]
requires: ["04-25", "04-32"]
provides:
  - "sample declares sample-sink as a command target (schemas from @outer-pale/sample-sink-contract); connect/sample.json isMine gains cmd.(sample-sink)"
  - "sample.audit.fixture.v1 (permanent, test-only) in sample's contract"
  - "With testing.faults on, POST name three-kinds:* writes an event, an audit record and a sample-sink.record.v1 command in one transaction"
affects: [04-26, 04-28, 04-29]
key-files:
  created:
    - services/sample/src/events/fixture.ts
    - contracts/sample/schemas/sample.audit.fixture.v1/1.json
  modified:
    - services/sample/src/events/example.ts
    - services/sample/src/testing/faults.ts
    - services/sample/src/routes/example.ts
    - services/sample/package.json
    - services/sample/Dockerfile
    - services/sample/test/faults.test.ts
    - contracts/sample/declarations.json
    - contracts/sample/asyncapi.yaml
    - connect/sample.json
    - compose.services.yaml
decisions:
  - "sample-sink's schemas dir: the image copy at /app/contracts/sample-sink/schemas, else the workspace package resolved by import.meta.resolve; never sample-sink's source"
  - "The audit action is fixture, so the type is sample.audit.fixture.v1; the command's key and ce_subject is the example id"
status: complete
completed: 2026-12-01
plan_head_before: 735119c0977204624c187b2ea9deb9ce98270363
plan_head_after: d48bca7 (before this SUMMARY commit)
actuals:
  tokens: 12000
  tasks: 2
  commits: 2
requirements-completed: [EVT-01, EVT-02]
---

# Phase 4 Plan 36: sample sends the fixture command to sample-sink Summary

`sample` now declares `sample-sink` as a command target, validated against the receiver's own schema, and the regenerated `connect/sample.json` routes `cmd.sample-sink` (`isMine` gains `cmd\.(sample-sink)`). With `testing.faults` on, a POST named `three-kinds:*` leaves one event, one `sample.audit.fixture.v1` audit record and one `sample-sink.record.v1` command from one commit. Status complete for what runs here; the Postgres cases are written but not run (see Pending).

## Commits (branch claude/out-197-phase-4, pushed)

- `e4e5ca1` feat(04): sample declares sample-sink as a command target and the fixture audit (Task 1, tracer)
- `d48bca7` feat(04): sample's three-kinds path writes an event, an audit and a command in one transaction (Task 2)

## Checks run

- Red then green: the new `decisions: three-kinds prefix` case was written before `isThreeKinds` existed; after the code, `vitest run faults -t decisions`: 8 passed, 7 skipped.
- `tsc --noEmit -p tsconfig.json` and `eslint .` in `services/sample`: clean.
- `node platform/generate/main.ts --check`: "Generated files are current (11)".
- `jq -e '."predicates.isMine.pattern" | contains("cmd\\.(sample-sink)")' connect/sample.json`: true. `jq -e '.events.commandTargets == ["sample-sink"]' contracts/sample/declarations.json`: true. `connect/sample-sink.json` contains no `cmd`: jq exits 1, as the acceptance criterion wants.
- Tracer gate: CI on `e4e5ca1` and `d48bca7`, read through REST (`actions/runs?head_sha=`): `generate` 46629095801 and 46629118632, `compose` 46629095720 and 46629118619, `kong`, `realm`, `repo-checks`, `data-check-lint`, `edge-check-lint`, `slot-recovery-lint`, `pages` all success. The plan's `gh run list` verify was replaced with REST.
- `services` 46629095903 and 46629119057: failure at workflow resolution, 0 jobs (known: the chassis tags and the D-13 grant are missing; not mine to fix).

## Local diffs from template v4 in sample (keep on recopy)

- `src/events/example.ts` (template-owned): `events({...})` gained `audits: [fixtureAudit]` and `commandTargets: { "sample-sink": { schemasDir } }`. The plan said `db.ts`; the `events(...)` call lives here, as 04-25 also found.
- `src/events/fixture.ts` (new, sample-owned): the fixture audit, `RECORD_COMMAND_TYPE`, `sinkSchemasDir`.
- `src/testing/faults.ts` (sample-owned from 04-24): `isThreeKinds`, `threeKindsFault`. `src/routes/example.ts`: one call after `trx.publish` in POST.
- `package.json`: `@outer-pale/sample-sink-contract: workspace:*`.
- `Dockerfile`: one `COPY --from=build /repo/contracts/sample-sink/schemas /app/contracts/sample-sink/schemas` line, next to 04-24's.
- All earlier 04-24 diffs unchanged.

## Deviations from Plan

**1. [Rule 3 - Blocking] `Dockerfile` edited (not in the plan's file list).** `events(...)` reads the receiver's schemas synchronously at start-up (04-32), so the image needs them; without the COPY the container would fail to start.

**2. [Rule 3 - Blocking] `compose.services.yaml` regenerated.** Only the `setpiece.config-hash` label of `sample` changed, because the declarations changed.

**3. Where `commandTargets` goes.** `src/events/example.ts`, not `db.ts` (see above).

## Checkpoints auto-resolved (D-14)

None.

## Pending

- The Postgres cases (`three kinds in one transaction`, `command validated against the receiver`, `three-kinds is a plain create when faults are off`) were not run: no Docker here, and the `services` workflow cannot start until the chassis tags and the D-13 grant exist. Not proven.
- Not proven here: the sample image build with the extra COPY, and the real Debezium route of `cmd.sample-sink` rows (plans 04-26 and 04-28).
- `pnpm install` used the dev-only 0.1.6 tarballs (`--no-lockfile --config.pnpmfile=.work/chassis-local-016.pnpmfile.cjs`); `pnpm-lock.yaml` and `.work/` were not staged. `tsc`, `eslint` and `vitest` were run from `node_modules/.bin` because `pnpm exec` triggers the install check that needs a package token.

## Needs Harry: tags

None from this plan.

## Known Stubs

None. The three-kinds path is test-only by design and off by default (T-04-99).

## Threat Flags

None new. T-04-98: `command validated against the receiver` (written, pending CI). T-04-99: `isThreeKinds` requires `faultsActive()`; the decision test and `three-kinds is a plain create when faults are off` cover it.

## Self-Check: PASSED

- `services/sample/src/events/fixture.ts`, `contracts/sample/schemas/sample.audit.fixture.v1/1.json` exist; `connect/sample.json` contains `cmd\\.(sample-sink)`.
- Commits `e4e5ca1` and `d48bca7` are on `origin/claude/out-197-phase-4`.
