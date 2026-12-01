---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 12
subsystem: chassis
tags: [jwt, jose, internal-token, eddsa, jwks, testing]
requires: ["02-11"]
provides:
  - "chassis:packages/chassis-http InternalTokenClaims, AuthSettings, DEFAULT_AUTH_ISSUER, DEFAULT_AUTH_JWKS_URL, createInternalTokenVerifier, internalTokenHook, INTERNAL_TOKEN_HEADER, Caller"
  - "chassis-http: `http()` requires `auth: { audience, issuer, jwksUrl }`; every non-health route needs a valid internal token; frozen request.caller, request.correlationId, request.budgetMs"
  - "chassis:packages/chassis-testing startTestJwks, mintInternalToken, TEST_ISSUER"
affects: [02-13, 02-14, 02-15, 02-17, 02-18, 02-19, 02-30]
tech-stack:
  added: ["jose 6.2.18 (catalog ^6.2.16)"]
  patterns: [one TypeBox claims schema shared by verifier and edge-auth minter, caller built from verified claims only]
key-files:
  created:
    - "chassis:packages/chassis-http/src/auth/claims.ts"
    - "chassis:packages/chassis-http/src/auth/verify.ts"
    - "chassis:packages/chassis-http/test/auth.test.ts"
    - "chassis:packages/chassis-http/test/helpers.ts"
    - "chassis:packages/chassis-testing/src/minter.ts"
    - "chassis:packages/chassis-testing/src/jwks.ts"
    - "chassis:packages/chassis-testing/test/minter.test.ts"
    - "chassis:.changeset/internal-token-verification.md"
  modified:
    - "chassis:packages/chassis-http/src/http.ts, index.ts, routes.ts"
    - "chassis:packages/chassis-http/test/http.test.ts, problem.test.ts, health-drain.test.ts, fixtures/slow-svc.ts"
    - "chassis:packages/chassis-http/etc/chassis-http.api.md, chassis:packages/chassis-testing/etc/chassis-testing.api.md"
    - "chassis:.github/workflows/ci.yml, pnpm-workspace.yaml, pnpm-lock.yaml, package.json of both packages"
decisions:
  - "ENV NAMES (binding for 02-08, 02-17, 02-30): `auth.issuer` and `auth.jwksUrl` load from exactly `AUTH__ISSUER` and `AUTH__JWKS_URL`, by 02-04's rule with no aliases. `CHASSIS_AUTH_ISSUER` and `CHASSIS_AUTH_JWKS_URL` named in the plan are NOT used. This matches what 02-08 generates for services. A service puts `auth: AuthSettings` in its config schema; defaults are `http://edge-auth:8080` and `http://edge-auth:8080/.well-known/jwks.json`"
  - "`http()` takes `auth: { audience, issuer, jwksUrl }` as a required option (audience is the service's own name); there is no way to omit it"
  - "401 Problem code `unauthenticated` (detail is the jose error code, never the token); 503 code `unavailable` with retryable true when keys cannot be fetched, timed out or the JWKS is invalid"
  - "Unknown paths (Fastify 404) skip verification and stay 404; every matched route except /livez and /readyz is verified"
  - "request.caller is `{ sub, client_id, tenant, scope, jti }` frozen; tenant must be a UUID; `x-chassis-correlation-id` (1 to 128 of A-Za-z0-9._-) and `x-chassis-budget-ms` (positive integer) are read only after verification and exposed as request.correlationId and request.budgetMs (02-13 enforces the budget)"
  - "mintInternalToken(claims, { jwks, typ?, alg?, aud?, omit?, expiresIn? }): the key pair comes from the TestJwks passed in options"
  - "A route object with `public` other than false is refused by checkRoutes"
metrics:
  tasks: 3
  completed: 2026-12-01
status: complete
plan_head_before: 7a9d2051a747ddfacfcaeba17099eb9b584bf550
plan_head_after: a8a6f79033a2ac5c737c156c93b6cbe8cd91d8f5
actuals:
  tokens: 15000
  tasks: 3
  commits: 3
---

# Phase 2 Plan 12: Internal-token verification and the test token minter Summary

Every `chassis-http` route except the health routes now needs an EdDSA `at+jwt` internal token from `http://edge-auth:8080` addressed to the service, and `chassis-testing` mints good and bad tokens against a local JWKS server with no edge-auth running.

## Chassis delivery (Outer-Pale/chassis)

- Branch `claude/02-12-internal-token`, PR #10, squash-merged as `a8a6f79033a2ac5c737c156c93b6cbe8cd91d8f5`. CI (`ci`, `lint-workflows`) was green on the branch head `7c46799`. Main had moved to `5b2659d` (plan 02-03) meanwhile; GitHub merged cleanly.
- Branch commits (the `actuals.commits` count): `6406df6` (Task 1, tracer), `bd73abc` (Task 2, refusal table and CI check), `7c46799` (Task 3, API reports and changeset).
- No version bump: 0.1.2 is cut by plan 02-14. A patch changeset is queued.

## Checks run

- `pnpm test` in `packages/chassis-http`: 31 tests passed in 4 files (18 in `auth.test.ts`); in `packages/chassis-testing`: 2 passed. `pnpm check` (publint, attw, API Extractor) passed after the reports were refreshed; `chassis-testing.api.md` lists `mintInternalToken` and `startTestJwks`.
- Refusal table, one named case each: no token, `typ JWT`, another `aud`, HS256 signed with the public key, no `jti`, expired, wrong `iss` all give 401 `unauthenticated`; a tenant that is not a UUID or is missing also gives 401.
- Forged `x-user-id` does not change `request.caller`; `request.caller` is frozen (assignment throws TypeError); a correlation header on a refused request is neither used nor logged; `/livez` 200 and `/readyz` need no token; the no-token 401 holds with six disabling-looking env vars set; a closed JWKS port gives 503 with `retryable: true`; `public: true` is refused at registration; `Authorization`, `Cookie` and the token never appear in log lines (checked on 200, 500 and 401 requests).
- Config: with no override `auth` resolves to the default issuer and JWKS URL; with `AUTH__ISSUER` and `AUTH__JWKS_URL` set through `loadConfig` the service fetches keys from the test server (it records exactly one request) and accepts only the new issuer.
- CI step "No option or environment variable can turn token verification off" greps `packages/*/src`; it finds nothing now and I checked the pattern matches `CHASSIS_AUTH_DISABLED` and `skipAuth`.
- Acceptance grep `algorithms: \['EdDSA'\]` prints `0`: the repo's style is double quotes, so the source reads `algorithms: ["EdDSA"]` (1 match). Intent met.
- `jit:run`: triage said run; skipped by decision (the new tests pin each refusal; the generator agent is not available in this run); recorded in the PR body.

## Checkpoints auto-resolved (D-14)

- Package legitimacy for `jose` (the plan 02-01 clearance list names it): approved. `npm view jose` shows repository `panva/jose`, latest 6.2.19 published 2026-11-30; pnpm resolved 6.2.18 (older than the 3-day `minimumReleaseAge`), reported "Lockfile passes supply-chain policies" and no install script outside `allowBuilds`.

## Deviations from Plan

**1. [Rule 3 - Blocking] Env names.** The plan said `CHASSIS_AUTH_ISSUER` and `CHASSIS_AUTH_JWKS_URL`; per the orchestrator note and 02-04's rule they are `AUTH__ISSUER` and `AUTH__JWKS_URL` (see decisions).

**2. [Rule 3 - Blocking] `http()` needs `auth`.** The plan says `http()` calls the verifier "with the two config values" but `http()` has no config, so it takes `auth: { audience, issuer, jwksUrl }`. Existing 02-10 and 02-11 tests (and the `slow-svc` fixture) were updated to pass it and a valid token; they share `test/helpers.ts`.

**3. [Rule 3] `AuthSettings` has `default: {}`.** Without it, a config file with no `auth` section failed with "/auth: is required".

**4. [Rule 3] chassis-testing got `types: ["node"]`, a `test` script, vitest and `@types/node`.** It had no tests before.

**5. TDD order.** Tasks 1 and 2 were committed as tracer then table; the table cases passed on first run because the verifier was complete after the tracer, so they did not start red.

## Pending

- Services built from the template (02-15, 02-17) must pass `auth` to `http()` and put `AuthSettings` under `auth` in their config; edge-auth (02-18, 02-19) must sign with `InternalTokenClaims` and `typ at+jwt`, `iss` `http://edge-auth:8080`.
- Host evidence (Kong to sample with a real token) is 02-24 and 02-25.

## Known Stubs

None.

## Threat Flags

None. T-02-34 to T-02-38 each have a passing test; T-02-SC: only `jose`, cleared above.

## Self-Check: PASSED

Chassis commits `6406df6`, `bd73abc`, `7c46799` are on the merged PR branch and `a8a6f79` is on chassis `main`; `verify.ts`, `claims.ts`, `minter.ts` and `jwks.ts` exist in the chassis tree.
