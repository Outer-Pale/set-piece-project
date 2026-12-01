---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 01
subsystem: chassis
tags: [pnpm, typescript, api-extractor, ci, supply-chain]
requires: []
provides:
  - "Outer-Pale/chassis main branch with a pnpm 12 workspace and CI"
  - "@outer-pale/chassis-tsconfig, @outer-pale/chassis-eslint-config, @outer-pale/chassis-core (chassisVersion) as private workspace packages"
affects: [02-04, 02-26]
tech-stack:
  added: [pnpm 12.25.1, typescript 5.9, publint, attw, api-extractor, typescript-eslint]
  patterns: [dependency intake in pnpm-workspace.yaml, SHA-pinned actions, expected-failure CI steps]
key-files:
  created:
    - "chassis:README.md"
    - "chassis:.gitignore"
    - "chassis:package.json"
    - "chassis:.node-version"
    - "chassis:.npmrc"
    - "chassis:pnpm-workspace.yaml"
    - "chassis:pnpm-lock.yaml"
    - "chassis:packages/chassis-tsconfig/"
    - "chassis:packages/chassis-eslint-config/"
    - "chassis:packages/chassis-core/"
    - "chassis:test/fixtures/"
    - "chassis:.github/workflows/ci.yml"
decisions:
  - "engineStrict: true set in pnpm-workspace.yaml as well as .npmrc, because pnpm 12 only warned on an engines mismatch with engine-strict in .npmrc"
  - "typescript pinned to ^5.9 in the catalog (latest on the registry is 7.0.2); API Extractor and typescript-eslint were run against 5.9"
status: complete
metrics:
  tasks: 2
  completed: 2026-12-01
actuals:
  tokens: 9000
  tasks: 2
  commits: 5
---

# Phase 2 Plan 01: Chassis repo scaffold with one package checked in CI Summary

The empty `Outer-Pale/chassis` repository now has a `main` branch, a pnpm 12 workspace with dependency-intake settings, shared TypeScript and ESLint configs, `@outer-pale/chassis-core` checked by publint, attw and API Extractor, and CI that observes three expected failures.

## Commits (chassis repository)

- `88a49c10ee302fcce1568551523fa459f66d0adb` initial commit on `main`, containing only `README.md` and `.gitignore`. **One-time exception to D-16:** pushed directly to `main` because the repository was empty and a PR needs a base branch.
- Branch `scaffold`: `ad46d9d` (workspace and CI), `29d87da` (SIGPIPE fix), `423cbfa` (typescript added to the root).
- PR #1, squash-merged to `main` as `652b6a091ea0aacc194dc1e1fea190a1189e2b27` after CI went green on `423cbfa`.

## Legitimacy checked (D-14), 2026-12-01

`npm view NAME repository.url version` returned the expected repository for each:
fastify (fastify/fastify, 5.12.8), jose (panva/jose, 6.2.19), typebox (sinclairzx81/typebox, 1.4.7), @fastify/otel (fastify/otel, 1.0.2), vitest (vitest-dev/vitest, 5.1.2), testcontainers (testcontainers/testcontainers-node, 12.2.2), @changesets/cli (changesets/changesets, 3.1.0), turbo (vercel/turborepo, 2.11.13), @microsoft/api-extractor (microsoft/rushstack, 7.60.2), typescript (microsoft/TypeScript), eslint (eslint/eslint), typescript-eslint (typescript-eslint/typescript-eslint), @opentelemetry/api, sdk-node, exporter-trace-otlp-proto, exporter-logs-otlp-proto (open-telemetry/opentelemetry-js), @stoplight/spectral-cli (stoplightio/spectral), plus pino, yaml, publint, @arethetypeswrong/cli (all expected repositories). `@testcontainers/keycloak` returns 404 and is never installed. No postinstall script blocked the install (empty `allowBuilds`, `strictDepBuilds` on).

## Checkpoints auto-resolved (D-14)

- Task 1 (`checkpoint:human-verify`, package legitimacy): approved with the list above; nothing alarming.
- Tracer gate: CI (the end-to-end check for the slice) re-run to green before merge.

## Checks run

- Local: `pnpm install --frozen-lockfile`, `pnpm -r build`, `pnpm check` (publint, attw, API Extractor all passed); enum fixture fails with TS1294; unlisted install script fails with ERR_PNPM_IGNORED_BUILDS; engines mismatch fails with ERR_PNPM_UNSUPPORTED_ENGINE.
- Acceptance greps: `grep -cE "^(minimumReleaseAge: 4320|trustPolicy: no-downgrade|strictDepBuilds: true)$"` prints 3; `.node-version` is `26`; no `uses:` line lacks a 40-character SHA.
- CI run on `423cbfa`: `check` and `node25-refused` jobs both success, including the three expected-failure steps.
- `jit:run`: ran triage, then skipped (config and CI scaffold, whose checks are the CI steps themselves); recorded in PR body.

## Deviations from Plan

**1. [Rule 1 - Bug] engine-strict ignored in .npmrc.** pnpm 12 only warned on an unsupported engine with `engine-strict=true` in `.npmrc`. Added `engineStrict: true` to `pnpm-workspace.yaml` (kept the `.npmrc` line the plan lists). Verified the install then fails.

**2. [Rule 1 - Bug] CI expected-failure steps.** `grep -q` under `pipefail` gave SIGPIPE failures; replaced with `grep -c ... >/dev/null`. The enum step needed `typescript` at the workspace root (`tsc` not found); added it as a root devDependency.

**3. [Rule 3] Extra files.** `packages/chassis-core/etc/chassis-core.api.md` (the API report the plan expects), `packages/chassis-core/tsconfig.json`, `test/fixtures/tsconfig.json`, `test/fixtures/install-script/package.json` and a `temp/` line in `.gitignore`, all needed by the listed steps.

**4. Version choice.** `typescript` pinned to `^5.9.0` rather than the registry's 7.0.2, so API Extractor and typescript-eslint run on a TypeScript line they are known to support. Plan 02-26 or later may revisit.

## Pending

Nothing needs the host. Chassis packages are private and unpublished; 02-26 publishes 0.1.0.

## Known Stubs

None.

## Threat Flags

None.

## Self-Check: PASSED
