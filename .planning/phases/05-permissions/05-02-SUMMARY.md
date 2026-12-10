---
phase: 05-permissions
plan: 02
subsystem: chassis-core
tags: [declarations, authz, calls, acceptsOnBehalfOf, defineService]
requires:
  - phase: 04-events-through-the-outbox
    provides: declarations v1 with the events block; chassis main at d19ee71
provides:
  - declarations v1 `calls` as service names (maxItems pin removed)
  - optional `authz` block and optional route field `acceptsOnBehalfOf`
  - defineService({ authz }) merge and its refusal
affects: [05-07, 05-10, 05-16, 05-19, 05-20, 05-21, 05-22]
actuals:
  tokens: 9000
  tasks: 3
  commits: 1
status: complete
key-files:
  modified:
    - chassis:packages/chassis-core/schema/declarations.v1.json
    - chassis:packages/chassis-core/src/declarations/schema.ts
    - chassis:packages/chassis-core/src/define-service.ts
    - chassis:packages/chassis-core/src/index.ts
    - chassis:packages/chassis-core/test/declarations-schema.test.ts
    - chassis:packages/chassis-core/test/define-service.test.ts
    - chassis:packages/chassis-core/etc/chassis-core.api.md
  created:
    - chassis:.changeset/05-02-declarations-authz.md
key-decisions:
  - "defineService takes `authz: { calls, model, relations }` (type `AuthzInput`, exported); authz() in 05-10 returns this plus an events-options fragment, and the service passes the fragment into events({ commandTargets })"
---

# Phase 5 Plan 02: Declarations for calls, authz and acceptsOnBehalfOf Summary

Declarations v1 now carry `calls` as service names, an additive `authz` block and the route field `acceptsOnBehalfOf`, and `defineService({ authz })` exports them. `schemaVersion` stays 1.

## Result

- Chassis PR: Outer-Pale/chassis#53, squash-merged. Merge SHA: `a3f584a4ae4d502ccab739e09c2bfd305743504d` (branch commit `8ee3520`). CI run 46654111793 (`ci`) green before the merge. Chassis main had moved to ed6559a (05-04's PR #52) while the PR was open; GitHub reported the PR mergeable and clean, so it merged without a rebase.
- Linear sub-issue OUT-292.
- Not released yet: chassis 0.1.7 comes in 05-15.

## Exact field shapes (05-19's vendored copy must match `declarations.v1.json` at a3f584a byte for byte)

- `calls`: `{ "type": "array", "items": { "type": "string", "pattern": "^[a-z][a-z0-9-]*$" }, "uniqueItems": true }`. Required, as before. `defineService` writes it sorted and unique.
- `authz` (optional, top level, `additionalProperties: false`):
  - `model`: string, pattern `^[^\s]+\.fga$` (a path ending `.fga`, no whitespace).
  - `relations`: array of `{ type, relation, sensitive }`, `additionalProperties: false`, all three required. `type` and `relation` match `^[a-z][a-z0-9_]*$`; `sensitive` is a boolean.
  - Not required: `relations` may be empty; `model` and `relations` are both required inside the block.
- Route item: optional `acceptsOnBehalfOf` (boolean), emitted only when the route sets it. The schema accepts it on any route; the refusal outside `permissions` is for chassis-http (05-07) and the generator (05-19).
- `defineService` option: `authz?: AuthzInput` where `AuthzInput = AuthzDeclaration & { calls: readonly string[] }`. It exports `calls` from `authz.calls` and writes `authz: { model, relations }` (without `calls`). It throws at definition time, naming `authz()` and `events({ commandTargets })`, when `events.commandTargets` lacks `permissions` (also when `events` is absent). Types `AuthzDeclaration` and `AuthzInput` are exported from `@outer-pale/chassis-core`.
- `RouteMeta` (and so the route input to `defineService`) accepts `acceptsOnBehalfOf` through the schema type.

## Verification

- `pnpm --filter @outer-pale/chassis-core test`: 13 files, 88 tests passed (new cases: `define-service: authz registration exports calls and the authz block`, `authz-without-permissions-target`, `calls-item-pattern`, `authz-relation-shape`, `authz-model-path`, `accepts-on-behalf-of-boolean`, `old-declarations-valid`, plus the committed-schema check and an acceptsOnBehalfOf export case).
- `jq -e '.properties.calls.maxItems == null and .properties.authz.additionalProperties == false'` printed `true`.
- `pnpm --filter @outer-pale/chassis-core check` (publint, attw, api-extractor): passed after refreshing `etc/chassis-core.api.md`.
- The merge check (`gh api .../pulls?head=...&state=closed`) was read through the PR's merge response instead, which returned the SHA above.

## Deviations from Plan

None. Notes:

- `old-declarations-valid` covers the one declarations fixture that exists (`test/fixtures/declarations/sample.json`), plus any other `.json` placed there. The other fixtures that exercise declarations (`events-service`, `svc/*`) pass through `defineService` in the same test run.
- I ran the chassis-core tests only locally; other packages and the template were left to CI, which was green.
- Plan verify commands that use `gh pr` or `gh run` were replaced by REST calls (`gh api`).
- jit:run skipped on the chassis PR (D-37; the executor has no subagent tool); this is stated in the PR body.

## Checkpoints auto-resolved (D-14)

None.

## Pending

- Setpiece's vendored `declarations.v1.json` and `edge-auth`'s `ClientsSchema` follow in 05-19 (wave 2), per the plan.
- Needs Harry: tags: none from this plan.

## Known Stubs

None.

## Threat Flags

None.

## Self-Check: PASSED

- Merge SHA a3f584a is on chassis main (returned by the squash-merge call).
- The chassis worktree `/home/user/chassis-p5-02` and local branch were removed after the merge.
