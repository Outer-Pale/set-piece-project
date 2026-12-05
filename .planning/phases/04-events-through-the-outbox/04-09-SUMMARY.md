---
phase: 04-events-through-the-outbox
plan: 09
subsystem: platform-generator
tags: [generator, debezium, connector, events]
requires: ["04-02"]
provides:
  - "buildConnector(declaration) and ReservedNameError in platform/generate/connect.ts"
  - "connect/<svc>.json written by generate() for each service that declares events"
  - "vendored declarations.v1.json identical to chassis main (with the events block)"
affects: [04-12, 04-14, 04-26, 04-28]
key-files:
  created:
    - platform/generate/connect.ts
    - platform/generate/test/connect.test.ts
    - platform/generate/test/fixtures/events/sample.json
    - platform/generate/test/fixtures/events/sample-peer.json
    - platform/generate/test/fixtures/events/sample-cmd.json
    - platform/generate/test/golden/connect-sample.json
    - platform/generate/test/golden/connect-sample-peer.json
  modified:
    - platform/generate/inputs.ts
    - platform/generate/main.ts
    - platform/generate/schema/declarations.v1.json
decisions:
  - "Command targets in isMine are sorted, so the output is deterministic"
  - "Both the vendored schema (name and aggregate patterns) and buildConnector (ReservedNameError) refuse bad names; buildConnector also covers direct calls"
status: complete
commits: 1
plan_head_before: df80822713ccd6a24d6515bad325b5a2ee089cba
plan_head_after: 69b42155462946ab6c6be3bbd3ca9ed584ca6c59
actuals:
  tokens: 9000
  tasks: 3
  commits: 1
---

# Phase 4 Plan 09: Connector generator Summary

`pnpm platform:generate` now writes `connect/<svc>.json` (the design-checkpoint 4.2 connector with both 26 Nov errata) for every service that declares `events`, with `isMine` naming only the service's own `ev.`, `audit.`, declared `cmd.` and heartbeat topics.

## Commits

- 69b4215 `feat(04): generator writes connect/<svc>.json with the cmd alternative only for declared targets (OUT-197)`. Tasks 1 and 2 are in this one commit (they share files); task 3 changed no files.

`plan_head_before` is the parent of 69b4215. This plan made one commit.

## Checks run

- `pnpm --dir platform/generate test`: 14 files, 143 tests passed (connect.test.ts: tracer golden, key checks, cmd-alternative-only-with-targets, sample-peer golden, placement without whitespace, refusals, no-events case).
- `cmp` of the vendored schema against `git show origin/main:packages/chassis-core/schema/declarations.v1.json` (chassis main 0dc0831): identical.
- `jq -e` acceptance check on `connect-sample.json`: true.
- `node platform/generate/main.ts --check`: "Generated files are current (7)"; `git ls-files connect/ | wc -l` prints 0.
- CI for 69b4215 (read through the REST API instead of `gh run list`): generate run 46604007159 success, compose run 46604007092 success.

## Difference from Phase 1 (for the reconcile)

Phase 1's connector is not on this branch, so the keys follow design-checkpoint 4.2 with both errata. Details for the reconcile:

- The password uses `${dir:/run/secrets:<db>_cdc}` as in 4.2; Phase 1's file-provider path may differ.
- The key order in the file is sorted (emitJson), not the order in 4.2.
- The router key is `transforms.outbox.table.fields.additional.placement` as in 4.2; the plan text writes `table.fields.additional.placement`.
- `transforms.dropSource` drops any producer-set `ce_source` before `source` inserts the stamped one.

## Deviations from Plan

None in code. The `gh run list` verify command was replaced by the equivalent REST query (brief note).

## Checkpoints auto-resolved (D-14)

None.

## Known Stubs

None.

## Threat Flags

None. T-04-23, T-04-24 and T-04-25 are mitigated by the generated `isMine` pattern, per-service goldens and the no-whitespace test; the real-Connect proof is 04-26.

## Pending

Nothing for the host. JiT is left to the ship plan.

## Self-Check: PASSED

Files exist and commit 69b4215 is on `claude/out-197-phase-4`.
