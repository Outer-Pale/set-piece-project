---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 07
subsystem: platform-generator
tags: [generator, kong, lua, edge-auth, declarations, ci]
requires: ["02-02", "02-04"]
provides:
  - "buildKong(declarations): kong/kong.yaml text; buildClients(declarations): edge-auth/clients.json text"
  - "loadDeclarations / readDeclarationFiles: contracts/*/declarations.json validated against the vendored schema"
  - "kong-parse CI job (kong.yml), kong:3.9.5 pinned by digest"
affects: [02-08, 02-17, 02-22, 02-28]
tech-stack:
  added: []
  patterns: ["Lua read from files and the route string substituted per route", "golden files for kong.yaml and clients.json"]
key-files:
  created:
    - platform/generate/inputs.ts
    - platform/generate/kong.ts
    - platform/generate/clients.ts
    - platform/generate/lua/pre.lua
    - platform/generate/lua/post.lua
    - platform/generate/schema/declarations.v1.json
    - platform/generate/test/kong.test.ts
    - platform/generate/test/fixtures/declarations/sample.json
    - platform/generate/test/golden/kong.yaml
    - platform/generate/test/golden/clients.json
    - kong/kong.yaml
    - edge-auth/clients.json
    - .github/workflows/kong.yml
  modified:
    - platform/generate/main.ts
decisions:
  - "No Phase 1 kong/kong.yaml exists in the tree, so the Lua is written to the design-checkpoint 4.6 shape; plan 02-22 reconciles it. kong/kong.spike.yaml was therefore not created (the plan makes it conditional on Phase 1's file existing)."
  - "post.lua builds its JSON body by hand and reads only response headers and body as text, so it needs no cjson in Kong's sandbox (untrusted_lua_sandbox_requires is resty.http only)."
  - "On 200 the upstream gets Authorization: Bearer <token> (design 4.6) and also the three x-chassis-* headers the plan names."
  - "The OpenTelemetry plugin points at http://otel-collector:4318/v1/traces; the Collector's real Compose name is not fixed yet (plan 02-22 reconciles with Phase 1)."
metrics:
  tasks: 1
  completed: 2026-12-01
status: complete
actuals:
  tokens: 11000
  tasks: 1
  commits: 1
plan_head_before: b648bf299961acec6fa009f2cf2e97795ed4ac6c
plan_head_after: 23bd77d72938e1bc448a129a507330334d2bc015
---

# Phase 2 Plan 07: Kong config and edge-auth route table generated from declarations Summary

`pnpm platform:generate` now reads `contracts/*/declarations.json` and writes `kong/kong.yaml` (per route: strip headers, rate-limit, call edge-auth, with `retries: 0`, timeouts of `timeoutMs + 1000` and `strip_path: false`) and `edge-auth/clients.json` keyed by the same route string the Lua carries; Kong 3.9.5 parses the output in CI.

## Commits

- `23bd77d` feat(02): generate kong.yaml and the edge-auth route table from declarations (OUT-195)

## Checks run

- `pnpm --dir platform/generate test`: 52 passed (new `kong.test.ts`: golden kong.yaml and clients.json, `retries 0`, `read_timeout 16000`, `strip_path false`, route string in the Lua equals the clients.json key, service-only and `none-internal` routes omitted, one Kong Service per timeout, path regex, duplicate route refused, six invalid-declarations cases, and a changed declaration without regeneration makes `--check` name `kong/kong.yaml` and `edge-auth/clients.json`).
- `pnpm platform:generate --check`: "Generated files are current (4)."
- `cmp` of the vendored schema with `/home/user/chassis/packages/chassis-core/schema/declarations.v1.json`: identical.
- CI on `23bd77d`: `kong` (job `kong-parse`) success, with "parse successful" for both `kong/kong.yaml` and the golden file; `generate` and `repo-checks` success. (`realm` was still running when this was written; it is plan 02-05's job.)
- Tracer gate: the plan's two verify commands were run green before the plan closed (it has one task).

## Checkpoints auto-resolved (D-14)

None. No npm package was added. The Kong digest `sha256:e9b87ddd...c0d` for `3.9.5` was read from Docker Hub's tag API and from `mirror.gcr.io` (same index digest).

## Deviations from Plan

**1. [Rule 3 - Blocking] `Inputs.declarations` is optional.** Existing tests call `generate({ tenantsYaml })`; making the field required broke them. Missing means no declarations.

**2. Generated files are minimal today.** There is no `contracts/` directory yet (plan 02-17 adds `contracts/sample`), so the committed `kong/kong.yaml` holds only the header and `_format_version`, and `edge-auth/clients.json` has no routes. The sample route output is proven by the golden files and by the CI parse of the golden `kong.yaml`.

**3. `kong/kong.spike.yaml` not created** (no Phase 1 file to preserve; see decisions).

**4. Route escaping is a small inline function in `kong.ts`**, not `lua-escape.ts`; plan 02-28 owns the shared helper and route filtering.

## Pending / not proven here

- The Lua has not run in Kong: `kong config parse` compiles it, but header stripping, the `edge-auth` call, the 2 s timeout and the 503 path are proven only on the host (K-1 in Phase 1, plan 02-25). Behaviours to watch there: header-name normalisation in `kong.request.get_headers()`, and `kong.response.exit` with the upstream Problem body.
- Reconcile the Lua, the Kong digest and the Collector hostname with Phase 1's file when it merges (plan 02-22).

## Known Stubs

None.

## Threat Flags

None. T-02-19 (headers stripped before anything else, priority 1000000), T-02-22 (rate-limiting 910 before post-function -1000) and T-02-23 (`retries: 0`, golden-tested) are covered as planned; host proof is plan 02-25.

## Self-Check: PASSED

All files above exist; commit `23bd77d` is on `claude/out-195-phase-2` and pushed.
