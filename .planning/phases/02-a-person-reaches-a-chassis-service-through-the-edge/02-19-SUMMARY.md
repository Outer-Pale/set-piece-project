---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 19
subsystem: edge-auth
tags: [edge-auth, http, jwks, ed25519, none-internal, startup-validation, logging]
requires: ["02-18", "02-16", "02-08", "02-12"]
provides:
  - "POST /v1/authorize and GET /.well-known/jwks.json on edge-auth, both none-internal"
  - "loadSigningKey (Ed25519 PKCS#8, RFC 7638 kid) and loadInputs (tenants.yaml, clients.json, key; every error listed)"
  - "contracts/edge-auth/declarations.json and openapi.yaml; edge-auth in the generated compose.services.yaml"
affects: [02-21, 02-23, 02-30]
tech-stack:
  added: ["yaml ^2.9.1 as a direct dependency of edge-auth (already cleared and used by platform/generate)"]
  patterns: ["routes built from a Runtime (createRoutes) with a static unwired list for exporters", "test-only --signing-key-path argument, no env or setting for a secret"]
key-files:
  created:
    - "services/edge-auth/src/keys.ts, inputs.ts, routes/authorize.ts, routes/jwks.ts"
    - "services/edge-auth/test/http.test.ts, startup.test.ts, logging.test.ts, fixtures/app.ts"
    - "contracts/edge-auth/declarations.json, contracts/edge-auth/openapi.yaml"
  modified:
    - "services/edge-auth/src/main.ts, config.ts, routes/index.ts, config/config.yaml, package.json"
    - "services/edge-auth/test/conformance.test.ts"
    - "compose.services.yaml"
key-decisions:
  - "Setting `edgeAuthIssuer` (not `edgeIssuer`) so the loader's rule gives EDGE_AUTH_ISSUER, which 02-08's Compose entry sets"
  - "Signing key: secret `edge_auth_signing_key` declared in config.secrets (so it is in the declarations and a missing file is a listed start-up error); with --signing-key-path the secret list is empty and the key is read from that file; no env or setting names the key"
  - "keycloakIssuer defaults to http://localhost:8080/realms/setpiece (CI's KC_HOSTNAME); 02-21 sets the real value when Phase 1's base stack is reconciled"
  - "Both routes: callers service, timeoutMs 2000, authorize idempotent false, jwks idempotent true (matches the generator fixture)"
metrics:
  tasks: 3
  completed: 2026-12-01
status: complete
plan_head_before: 40325e2bf4d27fc305ba880eedfa6f9133a4ffa8
plan_head_after: ace70b5a0e2cb9fe1a728d152478b4254200e5ac
actuals:
  tokens: 16000
  tasks: 3
  commits: 3
---

# Phase 2 Plan 19: edge-auth's HTTP routes, JWKS, keys and issue log Summary

`edge-auth` now answers `POST /v1/authorize` with the three `x-chassis-*` headers (or the refusal's status and a Problem body), serves its one Ed25519 key at `GET /.well-known/jwks.json` with `Cache-Control: max-age=60`, refuses to start on a bad key, tenant list or client table (every fault listed), and writes one `token.issued` line per token without ever logging a token.

## Commits (Setpiece, branch claude/out-195-phase-2, pushed)

- `22bc62c` feat(02): edge-auth HTTP routes, JWKS and signing key (Task 1, tracer; also carries `inputs.ts`, which `main.ts` and the test app need)
- `b640b46` test(02): edge-auth start-up refusals and the issue log (Task 2)
- `ace70b5` feat(02): edge-auth contract outputs and generated Compose entry (Task 3)

## Evidence

- `pnpm --filter edge-auth test` (hermetic, local 0.1.3 tarballs): 5 files passed, 44 tests passed, 6 skipped (the conformance checks on none-internal routes, skipped by design with REQ-5.12 in the name).
- `http.test.ts`: the three header names and an empty body on 200; the returned token verified with `createInternalTokenVerifier` (audience `sample`) against the service's own `GET /.well-known/jwks.json` (tenant, sub, client_id, `exp - iat` 60); JWKS has one key `OKP` / `Ed25519` / `EdDSA` / `sig`, no `d`, and `Cache-Control` exactly `max-age=60`; 401 Problem for `typ JWT`, missing Authorization; 400 for an extra body member; 413 Problem for a 17 KiB body.
- `startup.test.ts` (spawned `node --import @outer-pale/chassis-core/register src/main.ts`, keys under `.work/edge-auth-test/`): RSA key exits 1 naming the key; missing key file exits 1; no `--signing-key-path` and no mounted secret exits 1 with `secret edge_auth_signing_key: cannot read /run/secrets/chassis/edge_auth_signing_key`; tenants.yaml with a nil UUID and a duplicate alias lists exactly two errors; `schemaVersion: 2` exits 1; key, tenants and clients faults are listed together.
- `logging.test.ts`: exactly one `token.issued` line per successful authorize with `aud`, `tenant`, `sub`, `client_id`, `jti`, `lifetime_s: 60`; none for a refusal; no line matches `/eyJ[A-Za-z0-9_-]{10,}/` and none contains the access or internal token.
- `tsc --noEmit` and `eslint .` in `services/edge-auth`: clean. `grep -rn "process.env" src/keys.ts src/main.ts | grep -ci key` prints `0`.
- `pnpm platform:generate --check`: "Generated files are current (5)." `pnpm --dir platform/generate test`: 7 files, 97 passed. `jq '.uses | length' contracts/edge-auth/declarations.json` prints `0`; `grep -c IMAGE_EDGE_AUTH compose.services.yaml` prints `1`. `kong/kong.yaml` and `edge-auth/clients.json` are unchanged (kong.yaml only mentions `/v1/authorize` in its existing Lua).
- Setpiece workflows on `ace70b5`: repo-checks, compose, generate, kong success; `realm` still running at last look (this plan does not touch it).

## Checkpoints auto-resolved (D-14)

- Tracer gate after Task 1: the http suite re-ran end to end (34 tests green at that point) before Tasks 2 and 3; expanded.
- Package legitimacy: `yaml` 2.9.1 is already a dependency of `platform/generate`, on the RESEARCH clearance list; added to edge-auth at `^2.9.1` (same range). No install script, no new package to the workspace.

## Deviations from Plan

**1. [Rule 3 - Blocking] `yaml` added to edge-auth's dependencies.** The plan says "no new package", but start-up must parse `tenants.yaml` and a service may not import the generator (ADR 0002). Same package and range as the generator; dev-only install via the local pnpmfile, no lockfile committed.

**2. [Rule 3 - Blocking] Setting named `edgeAuthIssuer`, not `edgeIssuer`.** With 02-04's rule, `edgeIssuer` would read `EDGE_ISSUER`; `edgeAuthIssuer` reads `EDGE_AUTH_ISSUER`, which 02-08's generated entry sets. `authorizeConfig` still takes `edgeIssuer`.

**3. [Interpretation] Secret declaration.** The plan has the loader read the D-10 path and also lists the secret in the declarations. `main.ts` declares `edge_auth_signing_key` in `config.secrets` (so `declarations export` lists it and a missing file is a listed start-up error), and passes an empty list only when the test argument `--signing-key-path` is given. The argument is read from `process.argv` only; the config loader refuses the secret name in the environment.

**4. `routes/index.ts` exports a factory plus a static list.** Handlers need the loaded key and tables, but `chassis openapi export` and `declarations export` read a plain `routes` list. `createRoutes(runtime)` builds the served routes; `routes` is the same list with getters that throw if a handler runs before start-up (they are never called by the exporters).

**5. `inputs.ts` committed with Task 1** rather than Task 2, because `main.ts` and the tracer's test app import it. Task 2 added only its tests.

**6. Task 2 was green on first run.** Task 1's code already implemented every behavior in the list, so no red phase was observed; the cases were written against the behavior list and each asserts the specific error text, so they are not vacuous (an RSA key output names `rsa`, the two-fault file lists exactly two lines).

**7. `authorization` is optional in the body schema.** Kong may omit the header value; absent and empty both give the 401 from `authorize()`.

## Known Stubs

None.

## Pending / not proven here

- Running in the distroless image with the real mounted key, health check and SIGTERM drain: host plans 02-24 and 02-25 (no Docker here).
- `keycloakIssuer` default (`http://localhost:8080/realms/setpiece`) and `keycloakJwksUrl` default (`http://keycloak:8080/realms/setpiece/protocol/openid-connect/certs`) must match Phase 1's `KC_HOSTNAME` and Keycloak service name; plan 02-21 reconciles. No Compose setting exists for `KEYCLOAK_ISSUER` yet.
- `secrets-init` must write `edge_auth_signing_key` as a PKCS#8 Ed25519 PEM (Phase 1 / plan 02-21); the loader refuses anything else.
- `chassisVersion` in `contracts/edge-auth/declarations.json` is "0.1.0" as for sample (known export bug, fixed on chassis main).
- Phase 3 D-08 (idempotency on edge-auth's POST): declared `idempotent: false`; nothing more done.

## Threat Flags

None. T-02-55 (key only from the D-10 path, never env or logs, non-Ed25519 refused; error messages carry the path and never the file content), T-02-56 (issue line is claims only; regex and exact-token tests), T-02-58 (16 KiB body limit, `additionalProperties: false`, tested with 17 KiB and an extra member) mitigated. T-02-57 accepted as planned. T-02-SC: no package beyond `yaml` (already cleared).

## Self-Check: PASSED

`services/edge-auth/src/keys.ts`, `inputs.ts`, `routes/authorize.ts`, `routes/jwks.ts`, `test/http.test.ts`, `startup.test.ts`, `logging.test.ts`, `contracts/edge-auth/declarations.json`, `contracts/edge-auth/openapi.yaml` exist; commits `22bc62c`, `b640b46` and `ace70b5` are on `origin/claude/out-195-phase-2`.
