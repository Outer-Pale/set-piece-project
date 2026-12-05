---
phase: 05-permissions
plan: 20
subsystem: edge-auth
tags: [service-tokens, edge-auth, secrets, AUTHZ-02, AUTHZ-03, AUTHZ-04]
requires:
  - phase: 05-permissions
    provides: 05-19 the calls part of clients.json
provides:
  - POST /v1/service-tokens on edge-auth (none-internal, Basic with the service's client secret)
  - scripts/service-secrets.mjs (client-<svc> secret files)
affects: [05-22, 05-08]
key-files:
  created:
    - services/edge-auth/src/service-token.ts
    - services/edge-auth/src/routes/service-tokens.ts
    - services/edge-auth/test/service-token.test.ts
    - services/edge-auth/test/service-token-route.test.ts
    - scripts/service-secrets.mjs
    - scripts/test/service-secrets.test.mjs
  modified:
    - services/edge-auth/src/{authorize,config,inputs,main,types}.ts
    - services/edge-auth/src/routes/index.ts
    - services/edge-auth/test/fixtures/app.ts
    - services/edge-auth/test/startup.test.ts
    - contracts/edge-auth/declarations.json
    - contracts/edge-auth/openapi.yaml
key-decisions:
  - "Secret layout: host file secrets/client-<svc>; a service mounts its own at /run/secrets/chassis/client-secret; edge-auth mounts all at /run/secrets/chassis/clients/<svc> (new setting clientSecretsDir, default that path). 05-22 writes the Compose mounts."
  - "Service marker: sub = client_id = svc:<name>, no new claim, scope empty, no act."
  - "Throttle: in memory, 5 failed credentials per request.ip in 60 s, then 429 code rate_limited with Retry-After. Only credential failures count (not 403s)."
  - "Tenant in the body is the tenant UUID; unknown or nil UUID gives 403."
status: complete
commits: 1
plan_head_before: 2e8b5c8
plan_head_after: 8c327ca
actuals:
  tokens: 14000
  tasks: 3
  commits: 1
---

# Phase 5 Plan 20: edge-auth mints service-context tokens Summary

edge-auth now serves `POST /v1/service-tokens`: Basic credentials (service name and its own client secret) plus `{ audience, tenant }` give a 60 s EdDSA token with `sub` = `client_id` = `svc:<name>`, `aud` = audience, `tenant` = tenant. The token carries no person (AUTHZ-04). `scripts/service-secrets.mjs` writes one `client-<svc>` secret for each service that declares `calls`.

## Commit (Setpiece, branch claude/out-198-phase-5)

- 8c327ca feat(05): service-context tokens from edge-auth (OUT-198) (tasks 1 to 3 landed together: the tracer, the refusal tests and the helper share one tree and one hook run)

## Secret paths

- Host: `secrets/client-<svc>`, 32 alphanumeric characters, no trailing newline, mode 0444, never overwritten.
- In a calling service: `/run/secrets/chassis/client-secret` (its own only).
- In edge-auth: `/run/secrets/chassis/clients/<svc>`; setting `clientSecretsDir` (env `CLIENT_SECRETS_DIR`). Start-up lists and refuses a service named in `calls` with no file, an empty file, or a file ending in a newline. With empty `calls` (today's committed clients.json) no directory is needed, so existing deployments are unchanged.
- `secrets-init` (Phase 1) must call `scripts/service-secrets.mjs --secrets <dir>`; already listed in HARRY-ACTIONS "Reconcile with Phase 1".

## Verification

- `pnpm --filter edge-auth exec vitest run test/service-token.test.ts test/service-token-route.test.ts`: 2 files, 10 tests passed (7 pure-function cases named as in the plan, plus route cases "sample gets a token for permissions", "service-token-log-no-secret", "a refusal is a Problem", and "service-token-slowdown" with Retry-After).
- Full edge-auth suite: 7 files passed, 1 skipped; 59 passed, 6 skipped (the skips were already there). `tsc --noEmit` and `eslint .` clean.
- `node --test scripts/test/`: 42 tests, 0 failed (5 new service-secrets cases).
- `jq -e` on `contracts/edge-auth/declarations.json` for the `/v1/service-tokens` none-internal route: true; the path is in openapi.yaml. `node platform/generate/main.ts --check`: "Generated files are current (11)".
- `grep -c timingSafeEqual services/edge-auth/src/service-token.ts` is at least 1.
- Local pnpm prints a 401 from the GitHub registry on the pre-script install check (D-15); tests ran regardless with `npm_config_verify_deps_before_run=false`.

## Deviations from Plan

**1. [Rule 2 - Missing] Start-up refusal tests added** (`client-secrets-missing`, `-newline`, `-ok` in startup.test.ts) for the loader the plan required; and `edgeAuth` Config gained `clientSecretsDir`, which the plan implied but did not name.

**2. Single commit** for the three tasks instead of one per task (all in one working pass; one hook run).

**3. [Note] `refuse` exported** from authorize.ts with a narrower return type so the new route reuses it; no behaviour change.

## Pending

- Compose mounts of the secrets (05-22) and the `secrets-init` call (Phase 1) are not done here. The 429 code `rate_limited` is a new Problem code; not yet published in a problems page.
- Nothing needs the host.

## Checkpoints auto-resolved (D-14)

None.

## Known Stubs

None.

## Self-Check: PASSED
