---
phase: 03-tenant-scoped-data
plan: 17
subsystem: chassis-http
tags: [readiness, readyz, migrations, lifecycle]
requires: ["03-15", "03-05"]
provides:
  - "chassis-core: Lifecycle.addReadinessCheck / readinessChecks and the ReadinessCheck type"
  - "chassis-http: /readyz runs every registered check within 1 s each; 503 { status, failing: [names] }"
  - "chassis-db: databaseReady(db, { serviceDir, chassisDir? }) and createDb({ lifecycle, migrations: { serviceDir } }) registering the `database` check"
affects: [03-18, 03-19, 03-20]
key-files:
  created:
    - chassis:packages/chassis-db/src/ready.ts
    - chassis:packages/chassis-http/test/readiness.test.ts
    - chassis:packages/chassis-http/test/fixtures/readiness-db/migrations/0001_init.sql
    - chassis:packages/chassis-http/test/fixtures/readiness-db/migrations/0002_more.sql
    - chassis:.changeset/03-17-readiness.md
  modified:
    - chassis:packages/chassis-core/src/lifecycle/state.ts
    - chassis:packages/chassis-core/src/index.ts
    - chassis:packages/chassis-core/test/lifecycle.test.ts
    - chassis:packages/chassis-http/src/health.ts
    - chassis:packages/chassis-db/src/pool.ts
    - chassis:packages/chassis-db/src/index.ts
    - chassis:packages/chassis-core/etc/chassis-core.api.md
    - chassis:packages/chassis-db/etc/chassis-db.api.md
decisions:
  - "Graph stays acyclic: the readiness test lives in chassis-http; chassis-db imports only chassis-core types. No package.json changed."
  - "databaseReady takes only { pool }, not Db, so it type-checks against Db<DB> of any schema"
  - "Concurrent /readyz calls share one in-flight database check so a stuck database cannot take a pooled connection per call"
  - "Each check reads in a read-only transaction with statement_timeout 500 ms; a missing tracking table (42P01) counts as behind"
status: complete
commits: 1
actuals:
  tasks: 2
  commits: 1
chassis_pr: "Outer-Pale/chassis#26"
chassis_merge_sha: 5234aaa754410358534e4379265a54592aecdc0b
ci_run_id: 46586604287
---

# Phase 3 Plan 17: Readiness tracks the database and both migration tracks Summary

`/readyz` now answers 503 while the database is unreachable or either tracking table lacks a migration file shipped in the image, and recovers on its own; nothing in it writes or migrates.

## Delivery

- Chassis PR Outer-Pale/chassis#26, squash-merged as `5234aaa754410358534e4379265a54592aecdc0b` after CI run 46586604287 passed (check job success). `readiness.test.ts` passed with 8 tests; chassis-core 48, chassis-db 39, chassis-http 146 passed (6 skipped in conformance.test.ts, as before).
- Branch commits (squashed on merge): a86d657 (source and tests), fa7d8bd (API reports, changeset).
- Tasks 1 (tracer) and 2 were delivered in one PR. The tracer case is the first test in `readiness.test.ts`.

## Behaviour (test cases)

1. Tracer: delete the `0002_more` row from `pgmigrations` gives 503 with `failing: ["database"]`; `migrate()` again gives 200.
2. MG-5 chassis track: deleting the `0001_idempotency` row gives 503, restoring it 200.
3. MG-5 ahead: an extra `pgmigrations` row gives 200.
4. MG-5 role: `current_user` on the pool is `sample_app`; revoking `select` on `pgmigrations` from `sample_app` makes `/readyz` 503, granting it back 200.
5. MG-6: `docker pause` of the Postgres container gives 503 in under 3 s; unpause gives 200 with the same app and pool.
6. MG-7: an app on an empty database (roles only) gives 503 and both tracking tables stay absent.
7. A check that never resolves gives 503 within the 1 s bound, naming itself.
8. Draining still gives 503 with the minimal body.

`grep -cE "insert|create table|migrate\(" ready.ts` prints 0.

## Deviations from Plan

None in behaviour. Two small points:

- The MG-6 test finds the container with `docker ps --filter publish=<port>` because `startTestPostgres` does not expose the container handle; chassis-testing was left unchanged.
- The plan's local `check` and `lifecycle` commands ran locally; the Testcontainers suites cannot run here (no Docker), so `readiness.test.ts` was proven only in CI (D-03).

## Checkpoints auto-resolved (D-14)

None.

## JiT

Skipped: the behaviour is pinned by `readiness.test.ts`, which needs Docker; generated database tests could not run in this environment.

## Pending

- Host evidence (readiness while a real migrate container is behind) is for 03-21 on harry-msi-server.
- Nothing needs Harry; no tags in this plan (the 0.1.4 release is 03-18).

## Self-Check: PASSED

Merge SHA 5234aaa and CI run 46586604287 verified through the GitHub API; the files above exist in chassis main.
