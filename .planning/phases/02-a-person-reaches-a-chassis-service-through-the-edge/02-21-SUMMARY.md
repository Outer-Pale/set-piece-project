---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 21
subsystem: platform
tags: [compose, keycloak, keycloak-config-cli, generator, reconcile]
requires: ["02-07", "02-08", "02-27"]
provides:
  - "compose.base.yaml: keycloak-init and keycloak-init-check; no stub edge-auth"
  - "platform/services.txt, generated from the base file and compose.services.yaml"
affects: ["02-22", "02-24", "02-25"]
key-files:
  created:
    - platform/generate/services-txt.ts
    - platform/services.txt
    - keycloak/init/import.sh
    - keycloak/init/check-organizations.mjs
  modified:
    - compose.base.yaml
    - compose.services.yaml
    - platform/generate/main.ts
    - platform/generate/compose.ts
    - platform/generate/platform-services.ts
    - platform/secrets.base.yaml
    - .github/workflows/compose.yml
    - .github/workflows/realm.yml
    - scripts/up
    - scripts/spike-check
    - scripts/edge-check
    - spike/compose.spike.yaml
    - spike/tests/k4.sh
status: complete
completed: 2026-12-08
---

# Phase 2 Plan 21: Reconcile with Phase 1's base stack Summary

Delivered on PR #37 into the Phase 1 branch (`claude/out-194-phase-1`), not on the Phase 2 branch: Phase 2 had already merged to `main` (#22), and the Phase 1 thread asked for the reconcile on its branch so gate G1's evidence stays green.

## What was built

- The generator reads the real `compose.base.yaml` and writes `platform/services.txt`: the long-running services of both files (one-shots, `restart: "no"`, and anything waited on as `service_completed_successfully` are left out). `compose-config` CI merges the real base with the generated file and diffs against `services.txt`.
- `keycloak-init` (keycloak-config-cli 6.6.0-26.8.1 by digest) applies exactly one realm file, `realm.test.json` when `SEED_TEST_USERS=true`, else `realm.json`. `keycloak-init-check` (Node, uid 65532) then fails loudly if an organization from `deploy/tenants.yaml` is missing or has the wrong `tenant_id`. The config-cli image has no jq or Node, so the check is `check-organizations.mjs` in its own container, not a shell step in `import.sh`.
- The real `edge-auth` waits on `keycloak-init-check`. `scripts/up` runs the realm step explicitly, because in base-only mode nothing depends on it; it prints `keycloak-init`'s logs when the import fails.
- The stub `edge-auth` and Phase 1's hand-written Kong routes moved to the spike overlay (`spike/compose.spike.yaml`, `kong/kong.spike.yaml`); `keycloak/realm.spike.json` is deleted. K-4 now takes its token from the generated test realm and reads `organization[alias].tenant_id[0]`.
- Secrets: `keycloak_admin_password`, `keycloak_test_user_password` and `edge_auth_signing_key` are in `platform/secrets.base.yaml`, so `secrets-init` writes them before any container starts.
- Generated services log to `tcp://127.0.0.1:${FLUENT_PORT:-24224}`, the same address as the base file.

## Checks

- `node --test` / `vitest` in `platform/generate`: 100 passed; `node platform/generate/main.ts --check`: current.
- `scripts/spike-check static up-twice net secrets k4` in a cloud session: 67 PASS, 0 FAIL.
- PR #37 `stack` workflow on 59b752a: every check passed. On 8c1315f it failed one check (I-3 Loki retention) from a pipefail race in the test; fixed in ce4ffd1 (plan 02-22's commit).
- Agent review: four findings, all fixed in 8c1315f (spike-check refuses a deployed host; generated log address; realm failure logs; `edge-check` default secret paths).

## Deviations

- `check-organizations.sh` became `check-organizations.mjs` in a separate one-shot (no jq in the config-cli or Node images).
- The `up-twice` check (A-2) does not include `compose.services.yaml`, so the second-run check over the generated services first runs in plan 02-24.
