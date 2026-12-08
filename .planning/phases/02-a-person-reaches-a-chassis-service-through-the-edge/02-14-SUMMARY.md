---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 14
subsystem: chassis
tags: [openapi, oasdiff, spectral, conformance, changesets, release]
requires: ["02-13", "02-03"]
provides:
  - "chassis:packages/chassis-testing conformance(service, { routes }) with six named checks"
  - "chassis:packages/chassis-http buildOpenApi, renderOpenApi, exportOpenApi; CLI `chassis openapi export`"
  - "chassis:packages/chassis-http/contract/spectral.yaml, importable as @outer-pale/chassis-http/contract/spectral.yaml"
  - "chassis:.github/workflows/release.yml job `contract` (input `contract`, default true) and contract-fixture.yml"
  - "@outer-pale/chassis-*@0.1.2 published (eight packages)"
affects: [02-15, 02-16, 02-17, 02-20]
tech-stack:
  added: ["yaml (already in the catalog) as a chassis-http dependency", "oasdiff v1.41.0 (go install, CI only)", "@stoplight/spectral-cli 6.17.1 (npm install, CI only)"]
  patterns: [export committed and diffed, gates proved red on broken fixtures for the named reason, ruleset shipped inside the package so it matches the installed chassis]
key-files:
  created:
    - "chassis:packages/chassis-http/src/openapi-export.ts"
    - "chassis:packages/chassis-http/contract/spectral.yaml"
    - "chassis:packages/chassis-http/test/openapi-export.test.ts"
    - "chassis:packages/chassis-http/test/conformance.test.ts"
    - "chassis:packages/chassis-http/test/fixtures/conformance-svc.ts"
    - "chassis:packages/chassis-testing/src/conformance.ts"
    - "chassis:.github/workflows/contract-fixture.yml"
    - "chassis:fixtures/contract/ (svc workspace package, committed openapi.yaml, six broken specs)"
  modified:
    - "chassis:packages/chassis-core/src/cli/main.ts, chassis:packages/chassis-http/src/index.ts, package.json"
    - "chassis:packages/chassis-testing/src/index.ts, package.json, etc/chassis-testing.api.md"
    - "chassis:.github/workflows/release.yml, base-image.yml, release-fixture.yml"
    - "chassis:pnpm-workspace.yaml, pnpm-lock.yaml, all eight package.json and CHANGELOG.md (0.1.2)"
decisions:
  - "Ruleset lives in `packages/chassis-http/contract/spectral.yaml`, not `rulesets/spectral.yaml` at the repo root: release.yml runs in the caller's checkout, so the ruleset must travel with the installed chassis. Callers resolve it with `require.resolve('@outer-pale/chassis-http/contract/spectral.yaml')`"
  - "`chassis openapi export [--service src/main.ts] [--routes src/routes.ts] [--out contracts]`: the service name comes from `defineService` (captured), the routes from a `routes` export of the routes file, because RouteMeta carries no schemas. Core finds the service's own chassis-http through `createRequire`, so it takes no HTTP dependency"
  - "Exported document: Problem as a component with a `pattern` on `type` holding the D-09 base; every operation gets a `default` response of `application/problem+json` $ref Problem; a GET whose 200 body has an `items` array carries `x-chassis-list: true` (the pagination rule keys on it); `info.version` is the fixed string 1.0.0"
  - "Spectral rules (all errors): chassis-path-major, chassis-problem-default-response, chassis-problem-type-base, chassis-list-pagination (pageSize and pageToken query parameters), chassis-camel-case-properties, chassis-camel-case-parameters, chassis-time-format (a property ending in `At` needs format date-time)"
  - "oasdiff is installed with `go install github.com/oasdiff/oasdiff@v1.41.0` (the module hash is checked against the Go checksum database) instead of a release tarball by checksum: github.com release downloads are not reachable from this environment, so a checksum could not be computed. Spectral is installed with `npm install --ignore-scripts` at the exact version, because pnpm's trust policy refuses the rollup 2 inside it"
  - "`release.yml` input `contract` (default true). The base-image and release-fixture callers pass false (no service routes). The `contract` job always starts and skips its steps when false, so `image` can depend on it. Gate 2 compares with the latest `v[0-9]*` tag reachable from HEAD^, else `origin/main`, and passes a spec that is new in the base"
  - "conformance runs through `inject` against an instance the caller builds with `http()` and the test JWKS (`build(jwks)`); vitest is a peer dependency of chassis-testing. The suite's test lives in chassis-http, because a chassis-testing test importing chassis-http is a workspace cycle and pnpm 12 stops the build (ERR_PNPM_TASK_CYCLE)"
metrics:
  tasks: 3
  completed: 2026-12-01
status: complete
plan_head_before: 9ffb913f1d86fbe1b7ff7e2e064b1b8761397801
plan_head_after: 486c36ae93a1978fcc6a4a198db818d625923b3d
actuals:
  tokens: 40000
  tasks: 3
  commits: 6
---

# Phase 2 Plan 14: OpenAPI gates and the conformance suite, chassis 0.1.2 Summary

`chassis openapi export` writes a deterministic OpenAPI 3.1 document, `release.yml` gates it (export and diff, oasdiff breaking, Spectral platform rules, each proved red on a broken fixture), `conformance()` gives every service six named identity, Problem and deadline checks, and chassis 0.1.2 is published. Only the git tag `v0.1.2` is pending.

## Chassis delivery (Outer-Pale/chassis)

- PR #12 squash-merged as `486c36ae93a1978fcc6a4a198db818d625923b3d` after `ci`, `lint-workflows`, `contract-fixture`, `release-fixture` and `base-image` were green on branch head `ac60420`. Branch commits: `b4210c7` (task 1, tracer), `e5143b1` (task 2), `a56d331` (changeset version, 0.1.2), then three fixes for the shellcheck info in contract-fixture.yml (`81628d5`, `15b4289`, `ac60420`). `actuals.commits` is 6, the branch commits.
- Push to main ran `publish.yml` run 46573129344 (success), including `verify-published`.

## Evidence

- `verify-published` log, eight lines (task 3 check, count 8):
  - `published-check @outer-pale/chassis-authz@0.1.2 ok`
  - `published-check @outer-pale/chassis-core@0.1.2 ok`
  - `published-check @outer-pale/chassis-db@0.1.2 ok`
  - `published-check @outer-pale/chassis-eslint-config@0.1.2 ok`
  - `published-check @outer-pale/chassis-events@0.1.2 ok`
  - `published-check @outer-pale/chassis-http@0.1.2 ok`
  - `published-check @outer-pale/chassis-testing@0.1.2 ok`
  - `published-check @outer-pale/chassis-tsconfig@0.1.2 ok`
- Task 1: `vitest run conformance --reporter=verbose` in chassis-http prints six passing checks, `identity: forged header ignored`, `identity: ID token refused`, `identity: wrong aud refused`, `identity: HS256 refused`, `problem: shape`, `deadline: 504`, plus one test that the six names are registered.
- Task 2: `contract-fixture` run on the PR head `ac60420` is green. Its log shows the good fixture passing all three gates and seven `expected failure ok:` lines, each naming the rule or check it failed on (`response-required-property-removed`, `chassis-problem-default-response`, `chassis-camel-case-properties`, `chassis-time-format`, `chassis-list-pagination`, `chassis-path-major`, and the drift gate naming the changed `openapi.yaml`). The plan asked for five broken fixtures; the two extra (no pagination parameters, no path major) cover the other two rules. The same scripts were run locally first, and `release.yml`'s gate 2 was exercised locally against a base revision.
- `pnpm build`, `pnpm test` (core 33, http 52, testing 2) and `pnpm check` (publint, attw, API Extractor) pass. `pnpm check` needed `attw --exclude-entrypoints ./contract/spectral.yaml` in chassis-http, since the yaml subpath has no types.
- The CI greps (no star re-exports, no auth switch pattern, retired names) print nothing.
- `jit:run`: triage said run; skipped by decision (the generator agent is not available in this run; the change is pinned by its tests and the fixture workflow). Recorded in the PR body.

## Needs Harry: tags

Create tag `v0.1.2` in `Outer-Pale/chassis` at **`486c36ae93a1978fcc6a4a198db818d625923b3d`** (main after PR #12; `git ls-remote --tags origin v0.1.2` prints nothing). Callers pin `release.yml@v0.1.2`, so 02-15 and later Setpiece CI need the tag. This session cannot create tags.

`git tag v0.1.2 486c36ae93a1978fcc6a4a198db818d625923b3d && git push origin v0.1.2`

Package publishing did not need it: `publish.yml` published all eight packages on the push to main. Tag `v0.1.0` exists on the remote (seen by `git tag` in the chassis clone; not created by this run).

## Checkpoints auto-resolved (D-14)

- Tracer gate after Task 1: re-ran `<verify>` end to end (six named checks pass); expanded.
- Package legitimacy: `@stoplight/spectral-cli` is on plan 02-01's clearance list. `npm view` shows repository `stoplightio/spectral`, license Apache-2.0, 6.17.1 last modified 2026-11-06, no install script; it is installed with `--ignore-scripts` anyway. `oasdiff` is a Go module `github.com/oasdiff/oasdiff` v1.41.0, latest on proxy.golang.org (2026-11-25). `yaml` was already in the catalog and the lockfile.

## Deviations from Plan

**1. [Rule 3 - Blocking] Conformance test location.** The plan puts `conformance.test.ts` and `fixtures/svc.ts` in chassis-testing. A devDependency from chassis-testing on chassis-http (which already depends on chassis-testing) is a task cycle that pnpm 12 refuses. They are `chassis-http/test/conformance.test.ts` and `test/fixtures/conformance-svc.ts`.

**2. [Rule 3 - Blocking] Ruleset path.** `packages/chassis-http/contract/spectral.yaml` instead of `rulesets/spectral.yaml` (see decisions).

**3. [Rule 3 - Blocking] oasdiff and Spectral installs.** Go module version instead of a checksum-pinned binary; npm instead of pnpm for Spectral (see decisions).

**4. [Rule 2] `contract` input on `release.yml`.** The base image and the release fixture have no routes, so their callers pass `contract: false`; without the input those runs would fail.

**5. [Rule 1 - Bug] Shellcheck in `contract-fixture.yml`.** actionlint's SC2329 (functions called through `"$@"`) failed `lint-workflows` three times; the directive has to sit directly above each function.

**6. Two extra broken fixtures** (see Evidence), and a fixture workspace package `fixtures/contract/svc` added to `pnpm-workspace.yaml`.

**7. Conformance depth.** "Caller is the token's sub" and "no handler call" are not observable through `inject` on an arbitrary service. The forged-header check asserts that headers alone give 401 and that forged headers change nothing next to a valid token; the 504 check asserts status and code. The handler-not-called and no-report guarantees stay in 02-13's deadline tests.

## Issues noticed, not fixed

- `chassis-core/src/version.ts` still says `chassisVersion = "0.1.0"` while the packages are 0.1.2. Declarations export writes it, so services will record 0.1.0. Out of scope here; worth a fix with the next chassis plan (02-15 or 02-16).
- The `contract` job of `release.yml` is not run by any chassis workflow end to end (every chassis caller sets `contract: false`); its three gates are proved by `contract-fixture.yml` using the same commands, and the first real run will be Setpiece's CI (02-20).

## Known Stubs

None.

## Threat Flags

None. T-02-41 (silent contract change): export-and-diff and oasdiff in `release.yml`, red proofs in `contract-fixture.yml`. T-02-42 (service missing identity checks): `conformance()` exists with the four identity checks. T-02-SC: Spectral cleared, installed without scripts; oasdiff verified by the Go checksum database.

## Self-Check: PASSED

Chassis `main` is at `486c36a` and contains `conformance.ts`, `openapi-export.ts`, `contract/spectral.yaml`, `contract-fixture.yml` and the 0.1.2 versions; the eight `published-check ... ok` lines are in publish run 46573129344. The `v0.1.2` tag is not done (listed under "Needs Harry: tags").
