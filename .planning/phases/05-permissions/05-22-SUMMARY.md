---
phase: 05-permissions
plan: 22
subsystem: platform-generator
tags: [openfga, ownership, compose, secrets]
requires: ["05-21", "05-20"]
provides: ["ownedTypes in platform/index.json", "permissions sender cross-check", "authz Compose mounts"]
affects: ["05-23", "05-24", "05-25", "05-26"]
key-files:
  modified: [platform/generate/platform-index.ts, platform/generate/fga.ts, platform/generate/compose.ts, platform/generate/main.ts, platform/generate/test/platform-index.test.ts, platform/generate/test/fga.test.ts, platform/generate/test/compose-services.test.ts, platform/generate/test/golden/platform-index.json]
key-decisions:
  - "Ownership is the exact list of types a module defines with `type`, found by composing that module alone with the base and keeping types credited to its file"
  - "openfga is filtered out of `uses` when building depends_on (Pitfall 8)"
status: complete
metrics:
  tasks: 3
  commits: 1
plan_head_before: eb72497
plan_head_after: 5e50e89
actuals:
  tokens: 14000
  tasks: 3
  commits: 1
---

# Phase 5 Plan 22: ownedTypes, permissions senders and authz mounts Summary

`platform/index.json` now carries exact per-service `ownedTypes`, the generator refuses wrong-prefix and duplicate types and a services-to-permissions sender gap, and authz services get the OpenFGA ids, key and client secrets in generated Compose.

## Ownership rule as implemented (OQ-7)

- `moduleTypes(declarations, readFile)` in `fga.ts`: per authz service, compose `fga/base.fga` plus that module alone and keep types whose `metadata.source_info.file` is the module. `extend type tenant` therefore owns nothing; base types (tenant, floor, user, app) are in no list.
- `buildPlatformIndex(declarations, tenants, ownedTypes = {})` checks every listed type: the longest declared service whose underscore name equals the type or prefixes it as `<name>_` must be the defining service, else refused (so `sample` defining `sample_sink_x` is refused when `sample-sink` is declared; `other_thing` is refused as having no prefix). A type listed by two services is refused, naming both. All errors are reported at once.
- `senders.permissions` stays permissions' own `acceptsCommandsFrom`; every service listing `permissions` in `events.commandTargets` must be in it (or permissions must be declared), else refused naming the service.
- `buildFga` also refuses when `services/<svc>/test/authz/base.fga` exists and differs from `fga/base.fga`; an absent stand-in is fine.

## Compose

- authz services and `permissions`: `env_file: [{ path: ./generated/fga.env, required: false }]` and `openfga-key` at `/run/secrets/chassis/openfga-key`.
- A service with non-empty `calls` mounts only `client-<svc>` at `/run/secrets/chassis/client-secret`; edge-auth mounts every calling service's `client-<svc>` at `/run/secrets/chassis/clients/<svc>`.
- Top-level secrets `client-<svc>` and `openfga-key` (files under `./secrets/`); both name patterns are reserved against a declared secret of the same name.
- `openfga` is dropped from generated `depends_on`.

## Checks

- `pnpm test` in platform/generate: 20 files, 214 tests pass (15 new, one named test per plan behaviour).
- `node platform/generate/main.ts --check`: "Generated files are current (11)".
- CI on 5e50e89: `generate` run 46657579273 succeeded. `compose`, `kong`, `realm`, `repo-checks` green too.

## Deviations from Plan

None to behaviour. Additions: `main.ts` passes `moduleTypes` into `buildPlatformIndex`; the platform-index golden now uses sample (authz, events), sample-peer and sample-sink so the ownedTypes acceptance line is checked there. `gh run list` replaced by the REST runs endpoint.

## Needs attention (for 05-23, not this plan)

The `fga` workflow run 46657579505 on 5e50e89 fails: the real `fga` CLI rejects `../services/...` contents in `fga/fga.mod` ("invalid contents item ../services/sample/src/authz/model.fga", validation error at lines 4 and 5). This is the answer to OQ-5 from 05-21: the CLI refuses `../` paths. 05-23 (owner of the `fga` workflow) or a follow-up on `buildFga`'s `modPath` must resolve it, for example by staging the modules under `fga/` before composing.

## Known Stubs

None.

## Self-Check: PASSED
