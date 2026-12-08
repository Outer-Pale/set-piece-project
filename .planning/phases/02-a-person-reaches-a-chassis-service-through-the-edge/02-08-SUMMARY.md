---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 08
subsystem: platform-generator
tags: [generator, compose, edge-auth, hardening, ci]
requires: ["02-28"]
provides:
  - "buildCompose(declarations, readFile, table): compose.services.yaml text"
  - "PLATFORM_SERVICES table and the EDGE_AUTH constant (platform/generate/platform-services.ts)"
  - "compose-config CI job (compose.yml)"
affects: [02-12, 02-17, 02-19, 02-21, 02-22, 02-30]
tech-stack:
  added: []
  patterns: ["one constant for both sides of D-06", "content-hash label from the generated and deploy files", "golden file plus docker compose config in CI"]
key-files:
  created:
    - platform/generate/compose.ts
    - platform/generate/platform-services.ts
    - platform/generate/test/compose.test.ts
    - platform/generate/test/fixtures/compose.base.fixture.yaml
    - platform/generate/test/golden/compose.services.yaml
    - compose.services.yaml
    - .github/workflows/compose.yml
  modified:
    - platform/generate/main.ts
decisions:
  - "Service auth env names are AUTH__ISSUER and AUTH__JWKS_URL (02-04's override rule), not CHASSIS_AUTH_*. Plan 02-12 must align: its loader keys auth.issuer and auth.jwksUrl already map to these names by the rule, so it needs no explicit aliases. 02-17 and 02-30 use these names."
  - "edge-auth does not get AUTH__* (it issues tokens, it does not verify them); it gets EDGE_AUTH_ISSUER from the same EDGE_AUTH constant. Every other declared service gets AUTH__ISSUER and AUTH__JWKS_URL."
  - "The JWKS URL is EDGE_AUTH.issuer plus EDGE_AUTH.jwksPath; the generator throws if an edge-auth declaration lacks `GET /.well-known/jwks.json`."
  - "Hash label is `setpiece.config-hash`: sha256 over each named file's path, byte length and content. edge-auth hashes deploy/tenants.yaml and edge-auth/clients.json; a `kong` label-only override hashes kong/kong.yaml."
  - "Bind-mount targets for edge-auth are /etc/edge-auth/tenants.yaml and /etc/edge-auth/clients.json (the plan named the sources only). Plans 02-18/02-19 must read these paths."
  - "Defaults chosen where the plan was silent: mem_limit 256m, pids_limit 256, fluentd-address 127.0.0.1:24224 (the Docker daemon connects, so a host-published port), logging tag = service name. Phase 1's real values replace these in plan 02-21 if they differ."
  - "`user: \"65532:65532\"` is emitted double-quoted so no YAML 1.1 reader reads it as a base-60 number."
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
actuals:
  tokens: 14000
  tasks: 2
  commits: 2
plan_head_before: 932c1bd84b631848dc55ed3ae0a5f52073cadf16
plan_head_after: e9a5ed7710b7e08465a9c1ef86fb9739490d9602
---

# Phase 2 Plan 08: Compose service entries generated from declarations Summary

`pnpm platform:generate` now writes `compose.services.yaml`: every declared service gets a hardened entry (image `${IMAGE_<SVC>:?}`, exec-form health check, 30 s drain grace, section 4.12b hardening, non-blocking fluentd, secrets at `/run/secrets/chassis/<name>`), edge-auth gets its platform extras from a typed table, and a `compose-config` CI job merges the output with a stand-in base file.

## Commits

- `8528422` feat(02): generate hardened compose.services.yaml entries and a compose-config CI job (OUT-195) (Task 1, tracer)
- `e9a5ed7` feat(02): platform-services table for edge-auth and config-hash labels (OUT-195) (Task 2)

`actuals.commits` is 2: the measured range `932c1bd..e9a5ed7` also holds plan 02-09's summary commit, made by the other executor.

## Checks run

- `pnpm --dir platform/generate test`: 7 files, 97 passed (compose.test.ts: golden for sample plus edge-auth, sample's health check and hardening and logging, uses and secrets, edge-auth's networks, `service_completed_successfully`, read-only mounts, signing-key secret, hash label changing with one byte of clients.json, tenants.yaml or kong.yaml, issuer and JWKS URL from one constant on the declared route, refusal when the JWKS route is not declared).
- `pnpm platform:generate --check`: "Generated files are current (5)."
- CI on `8528422` and `e9a5ed7`: `compose` (job `compose-config`), `generate`, `kong`, `repo-checks` success. The job ran `docker compose config` on the committed and the golden file against the fixture base, and the `jq` hardening check on every image-bearing service in the golden file. (`realm`, plan 02-05's job, was still running at last look.)
- Tracer gate: Task 1's two verify commands (tests plus `--check`, and the `compose` run's conclusion `success`) were green before Task 2 started.

## Checkpoints auto-resolved (D-14)

None. No package added.

## Deviations from Plan

**1. [Naming, per brief] `AUTH__ISSUER` / `AUTH__JWKS_URL` instead of `CHASSIS_AUTH_ISSUER` / `CHASSIS_AUTH_JWKS_URL`.** This plan runs before 02-12, so it follows 02-04's rule as the orchestrator's brief says. 02-12 aligns to these names.

**2. [Interpretation] edge-auth excluded from AUTH__* env.** The plan says "every chassis service"; edge-auth issues tokens and does not verify them, so it gets only `EDGE_AUTH_ISSUER`. The unit test covers sample and edge-auth.

**3. `buildCompose` signature differs from the plan's `(declarations, platformServices, hashes)`.** It takes `(declarations, readFile, table = PLATFORM_SERVICES)` and computes the hashes itself, which let the test change one input byte without hand-building hashes. `main.ts` supplies `deploy/tenants.yaml` from the inputs and the other files from the generated map.

**4. [Rule 3 - Blocking] CI hardening loop skips `kong`.** The `kong` override is label-only by design and has no hardening keys. The loop reads service names from the golden file and excludes `kong`.

**5. Committed `compose.services.yaml` is only the `kong` label override today.** No `contracts/` directory exists yet (plan 02-17), so no service entries are committed; the sample and edge-auth output is proven by the golden file and its CI merge.

**6. `UPDATE_GOLDEN=1` rewrites the golden file** from the compose test, a small convenience; it is unset in CI.

## Pending / not proven here

- `docker compose config` ran only in CI against the stand-in base. The real base file arrives with Phase 1; plan 02-21 switches the job to it and reconciles network and service names (A2), the `edge_auth_signing_key` secret declaration, and the memory, pids and fluentd values. Nothing here ran on the host.
- Whether `${IMAGE_<SVC>:?}` interpolates in the real deploy flow (`scripts/up` supplying the variables) is for plans 02-21/02-22.

## Known Stubs

None.

## Threat Flags

None. T-02-24 (hardening on every entry, `jq` check in CI), T-02-25 (only declared secrets mounted, each into its own service; edge-auth's key comes only from the table), T-02-26 (`fluentd-async` and `mode: non-blocking`) are covered; T-02-SC: no package added.

## Self-Check: PASSED

All files above exist; commits `8528422` and `e9a5ed7` are on `claude/out-195-phase-2` and pushed.
