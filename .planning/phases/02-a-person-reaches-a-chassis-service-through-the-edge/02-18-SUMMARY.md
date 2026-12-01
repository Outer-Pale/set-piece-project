---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 18
subsystem: edge-auth
tags: [edge-auth, jose, tenant, internal-token, contract-test, refusals]
requires: ["02-17", "02-16", "02-05"]
provides:
  - "services/edge-auth and contracts/edge-auth (@outer-pale/edge-auth-contract) from the chassis template"
  - "authorize(input, deps): Keycloak access token to a 60 s EdDSA internal token, or a Refusal with a Problem"
  - "resolveTenant(organization, tenants) and mintInternalToken(input, signer, cfg, nowMs)"
  - "authorizeConfig() defaults and DEFAULT_EDGE_ISSUER in src/config.ts"
affects: [02-19, 02-21, 02-23, 02-30]
tech-stack:
  added: []
  patterns: ["pure function with injected deps over an HTTP adapter (RESEARCH Pattern 1)", "claims checked against chassis-http's InternalTokenClaims before signing"]
key-files:
  created:
    - "services/edge-auth/ (src/authorize.ts, tenant.ts, mint.ts, types.ts, config.ts, routes/index.ts, test/, Dockerfile, package.json)"
    - "services/edge-auth/test/fixtures/keycloak.ts, test/authorize.test.ts, test/mint-contract.test.ts"
    - "contracts/edge-auth/package.json"
    - ".copier-answers.edge-auth.yml"
key-decisions:
  - "authorize returns a discriminated result ({ ok: true, internalToken, correlationId, budgetMs } or { ok: false, status, problem }), never throws for a bad request"
  - "Refusal problem codes: unauthenticated (401), forbidden (403), bad_request (400), unavailable (503, retryable). detail is a short reason code (jose error code or tenant reason), not a message"
  - "Check order: route in clients.json (403), method (400), bearer header (401), token (401/503), tenant (403), callers (403), mint"
  - "Settings of authorize are an AuthorizeConfig (keycloakIssuer, edgeClientId setpiece-edge, keycloakAlgs RS256, edgeIssuer http://edge-auth:8080); 02-19 wires them from env and the mounts"
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
plan_head_before: 2a1597dc09484dba3a510fc7fef4e08e66fed9a2
plan_head_after: 1ebfe3f538b4539dbcfe8da80ab81556fdd07266
actuals:
  tokens: 14000
  tasks: 2
  commits: 2
---

# Phase 2 Plan 18: edge-auth's token exchange, as a pure function Summary

`authorize()` verifies a Keycloak access token (typ `at+jwt`, RS256, exact public `iss`, `aud` `setpiece-edge`, required claims, 30 s tolerance), resolves exactly one listed tenant from the nested `organization` claim, and mints a 60 s EdDSA internal token addressed to the route's service. chassis-http's own verifier accepts it, and every IDN-02 refusal on the edge side has a named test.

## Commits (Setpiece, branch claude/out-195-phase-2, pushed)

- `67819d2` feat(02): edge-auth token exchange: Keycloak token to 60 s internal token (Task 1, tracer)
- `1ebfe3f` test(02): edge-auth refusal table for IDN-02, edge side (Task 2)

## Evidence

- `pnpm --filter edge-auth test` (hermetic, local chassis 0.1.3 tarballs): 2 files, 29 passed, 6 skipped (the conformance checks, skipped by design). `authorize.test.ts` alone: 26 passed, listed by name: 401 for no header, non-bearer, malformed, expired, `typ JWT`, HS256 with the public key, `alg none`, `aud` without the edge client, wrong `iss`, missing `client_id`; 403 for unknown alias, nil tenant `00000000-0000-0000-0000-000000000000`, no organization, two organizations, two `tenant_id` values, alias listed with another id, organization not an object, `tenant_id` a string, `callers: service`, route not in clients.json, route key `constructor`; 400 for a method mismatch; 503 with `retryable: true` when Keycloak's key set is unreachable; and three positive cases.
- Contract test (`mint-contract.test.ts`) verifies `authorize`'s output with `createInternalTokenVerifier` from `@outer-pale/chassis-http` (audience `sample`, issuer `http://edge-auth:8080`, the edge's key set served by a test server): `exp - iat === 60`, `aud` `sample`, `tenant` the dev id, `kid` the key's thumbprint, header `EdDSA` / `at+jwt`, no `act`. The same token is refused by a verifier for audience `permissions`.
- `tsc --noEmit` and `eslint .` in `services/edge-auth`: clean. `pnpm test` (turbo) 2 tasks successful. `pnpm platform:generate --check`: current (5).
- Acceptance greps: `jq -r .name contracts/edge-auth/package.json` is `@outer-pale/edge-auth-contract`; `grep -c services/sample` on the contract test is 0; `http://edge-auth:8080` appears in `src/config.ts` (the `edgeIssuer` default).
- Setpiece workflows on `1ebfe3f`: compose, repo-checks, kong, generate, realm all success.

## Checkpoints auto-resolved (D-14)

- Tracer gate after Task 1: `mint-contract` verify re-run end to end, passed; expanded.
- Package legitimacy: no new package. `jose` was already in the workspace catalog (02-17) and is on the RESEARCH clearance list.

## Deviations from Plan

**1. [Rule 3 - Blocking] Template from the local checkout, not `--vcs-ref template-v2`.** Same as 02-17: no tags exist. Ran `copier copy --defaults --data name=edge-auth --data target=platform /home/user/chassis/template .` (copier 9.19.1 via uvx). The answers file is `.copier-answers.edge-auth.yml` at the repo root.

**2. [Rule 3 - Blocking] The template's `contracts/edge-auth/declarations.json` was removed, not committed.** It declared the example route `GET /v1/examples/{id}`, which made `pnpm platform:generate` fail with "declared by more than one service" (sample owns it). edge-auth's real declarations, with its `none-internal` routes, are exported in plan 02-19. Until then `contracts/edge-auth/package.json` lists a `declarations.json` that does not exist yet.

**3. Conformance test kept, with one `none-internal` route.** With the example route gone, `routes` is empty and every conformance check would 404. The test passes `{ method: "POST", url: "/v1/authorize", auth: "none-internal" }`, so all checks register as skipped with the REQ-5.12 reason in their names. 02-19 replaces it with the real route list.

**4. Task 2 was written test-after-code in practice.** The authorize logic was written first alongside the tracer; the table was then run green on the first try, so no red phase was observed. The table was reviewed against the behavior list; the extra cases (non-bearer, missing `client_id`, `tenant_id` as string, prototype-name route, the 30 s tolerance) were added beyond the plan.

## Notes for later plans

- `src/main.ts` still has the template's `auth: AuthSettings` and `audience: "edge-auth"`. 02-19 must replace it with the real routes and build `Deps` from `/etc/edge-auth/tenants.yaml`, `/etc/edge-auth/clients.json` (02-08), `EDGE_AUTH_ISSUER` for `edgeIssuer`, a `keycloakIssuer` equal to the public `KC_HOSTNAME` URL (02-05: `http://localhost:8080/realms/setpiece` in CI) and Keycloak's certs URL for `createRemoteJWKSet`.
- Keycloak `aud` is a string for the dev user in CI; the verifier accepts a string or a list.
- Phase 3 D-08 (idempotent `none` on edge-auth's POST routes): the declarations schema field is on routes in 02-19, not here; nothing done now.
- Dev-only install: `npm_config_verify_deps_before_run=false pnpm install --no-lockfile --config.pnpmfile=.work/chassis-local.pnpmfile.cjs`. No lockfile change was committed.

## Known Stubs

None. `routes: []` in `src/routes/index.ts` is intentional until 02-19.

## Threat Flags

None. T-02-50 to T-02-53 are mitigated and tested (typ, aud and iss; algorithm pinned, HS256 and `alg none` refused; exactly one organization and one `tenant_id`, alias and id both matched, nil refused; target service, budget and callers only from `clients.json` by route key, unknown route 403). T-02-54 accepted as planned.

## Self-Check: PASSED

`services/edge-auth/src/authorize.ts`, `tenant.ts`, `mint.ts`, `types.ts`, `test/authorize.test.ts`, `test/mint-contract.test.ts`, `test/fixtures/keycloak.ts` and `contracts/edge-auth/package.json` exist; commits `67819d2` and `1ebfe3f` are on `origin/claude/out-195-phase-2`.
