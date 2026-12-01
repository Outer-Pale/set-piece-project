---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 16
subsystem: chassis
tags: [none-internal, edge-auth, conformance, test-tokens, rs256, release]
requires: ["02-14"]
provides:
  - "chassis:packages/chassis-http routes: `auth: 'none-internal'` allowed only when the service is edge-auth (checkRoutes(routes, service), NONE_INTERNAL_SERVICE)"
  - "chassis:packages/chassis-testing mintAccessToken, startTestJwks({ alg: 'RS256' }), TestJwks.alg, NONE_INTERNAL_SKIP_REASON, ConformanceRoute.auth"
  - "@outer-pale/chassis-*@0.1.3 published (eight packages)"
affects: [02-17, 02-18, 02-19, 02-28]
tech-stack:
  added: []
  patterns: [one minter with a preset on top, skip with the reason in the test name]
key-files:
  created:
    - "chassis:packages/chassis-http/test/none-internal.test.ts"
    - "chassis:packages/chassis-http/test/fixtures/none-internal-svc.ts"
    - "chassis:packages/chassis-core/test/fixtures/svc/edge-auth.ts"
  modified:
    - "chassis:packages/chassis-http/src/routes.ts, src/http.ts, test/conformance.test.ts, etc/chassis-http.api.md"
    - "chassis:packages/chassis-core/test/declarations-export.test.ts"
    - "chassis:packages/chassis-testing/src/minter.ts, jwks.ts, conformance.ts, index.ts, test/minter.test.ts, etc/chassis-testing.api.md"
    - "chassis:all eight package.json and CHANGELOG.md (0.1.3), .changeset"
decisions:
  - "The service name that gates `none-internal` is `auth.audience` passed to `http()` (the service's own name, as 02-12 defined it). `checkRoutes(routes, service)` refuses a none-internal route unless `service === 'edge-auth'`; `http()` passes `options.auth.audience`. Error text: `GET /path: none-internal is only allowed in edge-auth`"
  - "The route's `auth` is stored in the Fastify route config and the token hook returns early for `none-internal`; health routes and 404 behave as before. No change to verify.ts was needed"
  - "`mintAccessToken({ jwks, typ?, alg?, iss?, aud?, claims?, omit?, expiresIn? })` is the one minter. Default `alg` is the key's own (`jwks.alg`); `HS256` signs with the public key; asking for RS256 on an Ed25519 key throws and names `startTestJwks({ alg: 'RS256' })`. `aud` may be a list; no `aud` option means no `aud` claim. `mintInternalToken` calls it with the old defaults and keeps its signature (its `alg` now also allows RS256)"
  - "`conformance()` filters `auth: 'none-internal'` routes out. If none are left, every check is registered with `it.skip` and the name ends `(skipped: none-internal routes have no token to refuse (REQ-5.12))`, and the service is not built. In a mixed list one extra skipped entry names the count. The reason text is exported as `NONE_INTERNAL_SKIP_REASON`"
  - "`chassisVersion` in chassis-core/src/version.ts is left to plan 02-15, which landed `chassisVersion from package.json` (#14) while this plan ran"
metrics:
  tasks: 3
  completed: 2026-12-01
status: complete
plan_head_before: 486c36ae93a1978fcc6a4a198db818d625923b3d
plan_head_after: 30c33b2fcb8942edfbaf572375c11126568ea73d
actuals:
  tokens: 14000
  tasks: 3
  commits: 3
---

# Phase 2 Plan 16: The none-internal route kind and Keycloak-like test tokens, chassis 0.1.3 Summary

Only a service named `edge-auth` can declare a `none-internal` route (it answers with no token; any other service stops at start-up naming the route), `chassis-testing` has one minter for EdDSA internal tokens and RS256 Keycloak-like access tokens, `conformance()` skips token checks on `none-internal` routes with the reason in the name, and chassis 0.1.3 is published. Only the git tag `v0.1.3` is pending.

## Chassis delivery (Outer-Pale/chassis)

- PR #13 squash-merged as `30c33b2fcb8942edfbaf572375c11126568ea73d`; `ci` was green on the branch head. Branch commits (`actuals.commits` 3): `7a806b5` (task 1, tracer), `67e7346` (task 2), and the release commit (task 3, `changeset version`, 0.1.3). Plan 02-15's PR #14 and #15 landed on main after mine without conflict; the worktree `/home/user/chassis-16` was used and has been removed.
- Push to main ran `publish` run 46574444391 (success), including `verify-published`.

## Evidence

- `verify-published` log, eight lines (task 3 check, count 8; saved in `.work/published.txt`):
  - `published-check @outer-pale/chassis-authz@0.1.3 ok`
  - `published-check @outer-pale/chassis-core@0.1.3 ok`
  - `published-check @outer-pale/chassis-db@0.1.3 ok`
  - `published-check @outer-pale/chassis-eslint-config@0.1.3 ok`
  - `published-check @outer-pale/chassis-events@0.1.3 ok`
  - `published-check @outer-pale/chassis-http@0.1.3 ok`
  - `published-check @outer-pale/chassis-testing@0.1.3 ok`
  - `published-check @outer-pale/chassis-tsconfig@0.1.3 ok`
- Task 1 (red first: 4 failing, then green): edge-auth answers a none-internal route 200 with no token; an internal route of edge-auth still gets 401; `other` is refused with `RouteError` naming `GET /.well-known/jwks.json`; a child process named `other` exits non-zero with that text in its output (the chassis reporter writes it to stdout), a child named `edge-auth` serves 200; the OpenAPI document lists the route; the exported declarations of an edge-auth fixture carry `auth: none-internal`, `public: false`.
- Task 2: RS256 token with `typ at+jwt`, `aud ['setpiece-edge']` and an `organization` claim verifies with `jose` against an RSA test JWKS; options give `typ JWT`, HS256, expired, no `aud` and arbitrary `organization` shapes; the verbose run shows the six checks of an all-none-internal service as skipped with `(skipped: none-internal routes have no token to refuse (REQ-5.12))`.
- Local `pnpm build`, `pnpm test` (core 34, http 57 passed and 6 skipped by design, testing 7) and `pnpm check` (publint, attw, API Extractor with refreshed reports) pass. `chassis-testing.api.md` lists `mintAccessToken`. The CI greps (no auth switch pattern, no star re-exports) print nothing.
- `jit:run`: triage said run; skipped by decision (the generator agent is not available in this run; the change is pinned by its own tests). Recorded in the PR body.

## Needs Harry: tags

Create tag `v0.1.3` in `Outer-Pale/chassis` at **`30c33b2fcb8942edfbaf572375c11126568ea73d`** (the release commit on main; `git ls-remote --tags origin v0.1.3` prints nothing). The plan's second automated check (tag exists) cannot pass until then. This session cannot create tags. Note that main has moved on (`2fdc826`, `11544be` from 02-15); the tag belongs on `30c33b2`, which is the commit that published 0.1.3.

`git tag v0.1.3 30c33b2fcb8942edfbaf572375c11126568ea73d && git push origin v0.1.3`

Package publishing did not need the tag.

## Checkpoints auto-resolved (D-14)

- Tracer gate after Task 1: re-ran its verify (http and core tests) end to end; passed; expanded.
- No new packages: nothing to clear (T-02-SC).

## Deviations from Plan

**1. [Rule 3 - Blocking] Verify commands.** The plan's `pnpm -C ../chassis ...` paths point at the main chassis checkout; run in `/home/user/chassis-16` instead. `verify.ts` and `chassis-core/src/cli/declarations-export.ts` needed no edit (the schema already allowed `none-internal`); the export is covered by a new test and fixture.

**2. [Rule 3] Conformance skip test location.** As in 02-14, a chassis-testing test cannot import chassis-http (workspace cycle). The skip is exercised in `chassis-http/test/conformance.test.ts` with an edge-auth service; chassis-testing's `minter.test.ts` asserts the exported reason text.

**3. Version bump of `chassisVersion` not done here.** 02-14 suggested fixing it with this plan; 02-15 did it.

## Known Stubs

None.

## Threat Flags

None. T-02-45 is mitigated by a test (another service's none-internal route stops the process); "never written to kong.yaml" is plan 02-28's test, since the generator is not here. T-02-46: `chassis-testing` unchanged as a dev dependency.

## Self-Check: PASSED

Chassis commit `30c33b2` is on `origin/main` and the eight 0.1.3 lines are in the publish log.
