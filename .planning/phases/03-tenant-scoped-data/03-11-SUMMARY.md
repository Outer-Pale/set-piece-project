---
phase: 03-tenant-scoped-data
plan: 11
subsystem: platform-generator
tags: [compose, postgres, migrations, generator, hardening]
requires: ["03-05", "03-07"]
provides:
  - "compose.ts: <svc>-migrate and pg-init-services entries, top-level per-database secrets"
  - "platform-services.ts: POSTGRES_IMAGE, PG_SUPERUSER_SECRET, PG_INIT_SERVICES"
  - "compose CI: data-network and no-pooler checks"
affects: [03-13, 03-14, 03-20, 03-21]
key-files:
  created:
    - platform/generate/test/compose-services.test.ts
    - platform/generate/test/fixtures/compose-db/
  modified:
    - platform/generate/compose.ts
    - platform/generate/platform-services.ts
    - platform/generate/test/compose.test.ts
    - platform/generate/test/golden/compose.services.yaml
    - platform/generate/test/fixtures/compose.base.fixture.yaml
    - .github/workflows/compose.yml
key-decisions:
  - "Postgres image digest: postgres:18@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328 (Docker Hub multi-arch index, 1 Dec 2026)"
  - "Superuser secret name assumed: postgres_password (defined by the base file; plan 03-13 reconciles with Phase 1)"
  - "Migrate command: entrypoint /nodejs/bin/node, command /app/node_modules/@outer-pale/chassis-core/bin/chassis.js migrate --service /app/src/main.ts --dir /app (the template image runs src/main.ts type-stripped; no DB__* env needed, host defaults to postgres)"
requirements-completed: [DATA-05, DATA-01]
status: complete
commits: 3
plan_head_before: be38d41
actuals:
  tokens: 9000
  tasks: 3
  commits: 3
---

# Phase 3 Plan 11: Compose entries for pg-init-services and migrate containers Summary

Every service with a `database` declaration now gets a hardened one-shot `<svc>-migrate` running `chassis migrate` as `<db>_owner`, the service waits for it with `service_completed_successfully`, and one `pg-init-services` one-shot runs `pg/init.sql` from the mounted verifiers; compose CI refuses a generated container on `data` and any pooler image.

## Commits (branch claude/out-196-phase-3)

- e1eace1 feat(03): generate a migrate one-shot per database service (Task 1, tracer)
- a88877e feat(03): generate pg-init-services with the owner secret held only by migrate (Task 2)
- dd45b04 ci(03): fail a generated container on the data network or a pooler image (Task 3)

## Checks run

- `pnpm --dir platform/generate test`: 126 pass (12 new in `compose-services.test.ts`: tracer, PG-6 across every service-image container, CP-1, CP-2 label changes with the SQL, hardening on each one-shot, no secrets block for a fleet without a database).
- `node platform/generate/main.ts --check`: "Generated files are current (7)". `compose.services.yaml` is unchanged (no committed service declares `database` until plan 03-20).
- `docker compose config --quiet` on the committed and golden file against the base fixture: exit 0 locally (docker CLI present, no daemon needed).
- CI `compose` run 46583168835 on dd45b04: success. Steps "no generated container joins the data network (CP-1)" and "no pooler image anywhere in the merged config (DB-4)" both ran green.
- Other runs on dd45b04: kong, repo-checks, edge-check-lint success; `services` fails with the known "workflow file issue" (chassis tags missing, not this plan). `generate` and `realm` were still running when this was written (see "Pending").

## Deviations from Plan

**1. [Rule 3 - Blocking] Base fixture gained `postgres` and `postgres_password`.** `pg-init-services` depends on `postgres` and mounts the superuser secret; `docker compose config` fails without both in the base. Added to `compose.base.fixture.yaml` (a stand-in; plan 03-13 reconciles with the real base file).

**2. Acceptance count.** `grep -c "sample-peer-migrate:" golden` prints 2, not 1: the service key and the `depends_on` line of `sample-peer` both match. Both are required by the plan's own behaviour. The `^  (postgres|openfga|pg-init):` grep prints nothing, as required.

**3. CI hardening loop split.** The existing loop required a health check and 30 s drain on every generated service; one-shots (`restart: "no"`) now must have no health check instead, and non-one-shots keep both requirements. Hardening keys (read_only, cap_drop, user, tmpfs, limits, fluentd) still apply to every entry.

**4. Golden test fixtures.** The golden test now reads `fixtures/compose-db/` (edge-auth, sample, sample-peer with `database`), because the golden must show `sample-peer-migrate`; other compose tests still use `fixtures/declarations/`.

**5. `restart: "no"` is quoted** in the output so no YAML 1.1 reader reads it as a boolean.

## Design notes

- `pg-init-services` runs as `65532:65532` like every other generated container, with `entrypoint: [sh, -c]` and `PGPASSWORD="$$(cat /run/secrets/postgres_password)" exec psql ...`; the password never enters the file or environment (T-03-43).
- Top-level secrets are defined only for files a generated container mounts: `<db>_owner`, `<db>_app` and the three `.scram` verifiers per database. `<db>_cdc`'s password is left for Phase 4's connector.
- Migrate and pg-init-services log through fluentd like services, so a failed migration is visible in the store.

## Checkpoints auto-resolved (D-14)

None.

## Pending (needs the host or later plans)

- The migrate ordering and readiness on a real Compose stack, and K6-1: plan 03-21 on `harry-msi-server` (no Docker daemon here).
- Plan 03-13 makes `POSTGRES_IMAGE` and `PG_SUPERUSER_SECRET` equal Phase 1's `compose.base.yaml` values.
- Whether the secret files are readable by uid 65532 depends on `secrets-init` file modes (Phase 1 / plan 03-13).
- CI run for `generate` and `realm` on dd45b04 was still in progress at hand-off; the orchestrator should confirm.

## Needs Harry: tags

None.

## Known Stubs

None.

## Threat Flags

None.

## Self-Check: PASSED

Commits e1eace1, a88877e, dd45b04 are ancestors of HEAD; `compose-services.test.ts` and `compose-db/` exist.
