---
phase: 03-tenant-scoped-data
plan: 13
subsystem: platform
tags: [compose, secrets, postgres, hash-labels, kong]
requires: ["03-11", "03-04", "03-07"]
provides:
  - "scripts/secrets-init writes every database service's password and .scram files (via scripts/db-secrets.mjs)"
  - "compose.base.yaml caps max_connections, Keycloak's and OpenFGA's pools at the generator's constants, checked by base-consistency.test.ts"
  - "setpiece.config-hash labels on every hashed bind mount in compose.base.yaml, set only by scripts/compose; checked by hash-labels.test.ts and compose.yml"
  - "pg-init-services on the base file's Postgres digest and superuser secret"
affects: [03-21, 03-22, 04-28, 04-29, 05-31]
key-files:
  created:
    - scripts/compose
    - platform/hash-exempt.txt
    - platform/generate/test/base-consistency.test.ts
    - platform/generate/test/hash-labels.test.ts
  modified:
    - compose.base.yaml, compose.services.yaml (regenerated)
    - scripts/secrets-init, scripts/db-secrets.mjs, scripts/up, scripts/down, scripts/service-check, spike/lib.sh, spike/tests/static.sh
    - platform/generate/{compose,main,platform-services}.ts and their tests
    - .github/workflows/{compose,edge,stack}.yml
decisions:
  - "Every docker compose call on the base file goes through scripts/compose (sourced or run); a bare call fails with 'use scripts/compose'"
  - "Kong re-resolves upstream names every 5 s (KONG_DNS_VALID_TTL), found by the edge Q5 check"
status: complete
completed: 2026-12-08
actuals:
  commits: 8
---

# Phase 3 Plan 13: reconcile with Phase 1's base stack

Phase 1's `compose.base.yaml` now carries what Phase 3's database services need: the database secrets exist before any container starts, Postgres and the two off-the-shelf pools are capped at the numbers the generator budgets, and every container whose mounted config can change carries a content hash label, so `scripts/up` recreates it when its config changes.

## Commits (claude/out-196-phase-3)

- `2745981` secrets-init writes the database secrets, and the base caps match the generator
- `153b7ac` the compose test matches the base Postgres image; compose.base.yaml is read only when present
- `c753dd7` hash labels on the base file's config mounts, set only by scripts/compose
- `218ff01` Kong re-resolves upstream names every 5 s (see Deviations 6)

## Checks

- `node --test platform/generate/test/` in `generate.yml` (installed): base-consistency and hash-labels pass.
- `compose.yml`: "a bare config of compose.base.yaml fails" passes (prints `use scripts/compose`).
- `stack` on `218ff01`: success (run 48036495906's sibling, job 147374487908). `edge` on `026edae`: success, run 48040443781 (57 PASS lines, no FAIL).

## Deviations from Plan

1. **secrets-init needs node.** It runs `node scripts/db-secrets.mjs`, so its header says so. Node is on every runner and the host.
2. **db-secrets.mjs no longer imports `platform/generate/inputs.ts`.** That pulled `typebox`, which `repo-checks` (no install) lacks; it reads `contracts/*/declarations.json` itself.
3. **No Grafana provisioning mount** exists in the base file, so `hash-exempt.txt` lists only `pg/hba.d`.
4. **The label checks run in `generate.yml`** (the tests) and `compose.yml` (the bare-config refusal), not as one new compose.yml step.
5. **`POSTGRES_IMAGE` is `postgres@sha256:…`**, the base file's form, not `postgres:18@sha256:…`.
6. **[Rule 1] `KONG_DNS_VALID_TTL: "5"` in the base file.** Not in the plan. After 03-13, edge's Q5 ("passive health takes a stopped sample out") failed 3 of 3: the Collector-down check restarts sample, which came back on a new address, and Kong kept the old one for Docker DNS's 600 s TTL. Reproduced with Kong 3.9.5 alone (an upstream moved to a new IP: 503 for the whole minute without the setting, back in 4 s with it). This may also be Phase 1's open "target not in the list" K-2 finding (01-03-SUMMARY).

## Known flake

"sample started with the Collector down still gets its lines to Loki" failed on both attempts of `218ff01` (run 48036495906) and passed on `026edae` with nothing changed but extra diagnostics. It passed in every earlier edge run. If it recurs, the check now prints sample's own start-up lines and the Collector's last lines.
