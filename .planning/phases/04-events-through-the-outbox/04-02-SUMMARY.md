---
phase: 04-events-through-the-outbox
plan: 02
subsystem: chassis-core
tags: [declarations, events, platform-index, chassis]
requires: []
provides:
  - "declarations v1 optional `events` block (chassis-core)"
  - "readPlatformIndex and the P-13 start-up refusal"
affects: [04-07, 04-09, 04-10, 04-14]
key-files:
  created:
    - "chassis:packages/chassis-core/src/platform-index.ts"
    - "chassis:packages/chassis-core/test/platform-index.test.ts"
    - "chassis:packages/chassis-core/test/fixtures/svc/events.ts"
  modified:
    - "chassis:packages/chassis-core/src/declarations/schema.ts"
    - "chassis:packages/chassis-core/schema/declarations.v1.json"
    - "chassis:packages/chassis-core/src/define-service.ts"
    - "chassis:packages/chassis-core/src/index.ts"
    - "chassis:packages/chassis-core/etc/chassis-core.api.md"
    - "chassis:.changeset/04-02-declarations-events.md"
decisions:
  - "Mount path /etc/chassis/platform/index.json; override by setting `platform.index` or env PLATFORM__INDEX"
  - "kind is a JSON Schema `enum` (Type.Enum), not anyOf of consts"
status: complete
commits: 0
plan_head_before: n/a
plan_head_after: n/a
actuals:
  tokens: 14000
  tasks: 3
  commits: 2
---

# Phase 4 Plan 02: Declarations events field and platform index Summary

Declarations v1 gains an additive `events` block (schemaVersion stays 1), `defineService({ events })` exports it, and chassis-core reads `platform/index.json`, refusing start-up for a service subscribed to `cmd.<own name>` without it.

All work is in `Outer-Pale/chassis`; no Setpiece files changed except this SUMMARY (the `commits: 0` frontmatter counts Setpiece commits; chassis commits are listed below).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/32 (Linear OUT-255), squash-merged
- Merge SHA: 9b20eff3ed65ea6663b5b8e1adbe7cf546e1e42f (main had moved to 812227f from 04-03; GitHub merged cleanly)
- CI run on the branch: 46602794589, success
- Branch commits before squash: 2828ea1, f7ba867. Worktree removed.
- Local: `pnpm test` in chassis-core 63 passed; `pnpm run check` green after refreshing the API report.

## Exported `events` shape (04-09 vendors the schema byte for byte)

Every object is `additionalProperties: false`; the whole block is optional.

```json
{
  "schemaBase": "https://schemas.example.test/sample",
  "aggregates": ["example"],
  "types": [{ "type": "sample.example.created.v1", "aggregate": "example", "kind": "state", "major": 1, "rev": 1 }],
  "commands": [{ "type": "...", "major": 1, "rev": 1 }],
  "audits": [{ "type": "...", "major": 1, "rev": 1 }],
  "subscriptions": [{ "subscriber": "sample.example", "topic": "sample.example", "mode": "inTransaction", "types": [] }],
  "commandTargets": ["sample-sink"],
  "acceptsCommandsFrom": ["sample"]
}
```

Rules: `kind` enum `notification|state`; aggregate pattern `^(?!audit$)[a-z][a-z0-9-]*$` (E7-W-10); `schemaBase` pattern `^https?://.*[^/]$` (no trailing slash; plain pattern, not `format: uri`, so Value.Check needs no format registry); type names `^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$`; subscriber `^<svc>\.<rest>`, with the `<service>.` prefix enforced in `defineService` (throws at definition time, D-20).

`PlatformIndex = { tenants: string[]; senders: Record<string,string[]>; ownedTypes: Record<string,string[]> }`. `Service.start()` now returns `platformIndex()` (undefined when the file is absent). The refusal throws an Error naming the path and P-13 (it throws, rather than the config-error exit(1) path).

## Deviations from Plan

- [Rule 3] `kind` uses `Type.Enum` so the plan's own jq check (`.kind.enum == [...]`) holds; the Union of literals produced `anyOf`.
- JiT: skipped. The `jit:generator` agent could not be started from this executor (no subagent tool); `jit.js skip` recorded the reason. The change is additive and pinned by 12 new tests, including subprocess start-up cases.
- Tasks 1 and 2 were committed together (one feat commit); task 3 is the second commit.

## Checkpoints auto-resolved (D-14)

None.

## Pending

- Tags: none. Host evidence: none needed.
- Main CI for merge SHA 9b20eff was not yet visible when the worktree was removed; check it when 04-21 releases.

## Known Stubs

None. `ownedTypes` is intentionally empty until Phase 5 (CONTEXT deferred).

## Self-Check: PASSED

PR 32 merged (sha above); branch CI run 46602794589 success.
