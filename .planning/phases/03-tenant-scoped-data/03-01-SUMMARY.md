---
phase: 03-tenant-scoped-data
plan: 01
subsystem: chassis-db
tags: [postgres, kysely, pg, testcontainers, tenancy, rls]
requires: []
provides:
  - "chassis-db: dbName, DbSettings, DB_PASSWORD_SECRET, createDb, db.tx, NoTenantError"
  - "chassis-testing: startTestPostgres (postgres:18, <db>_owner and <db>_app)"
affects: [03-05, 03-08, 03-10, 03-12, 03-15, 03-16, 03-17]
tech-stack:
  added: [pg@8.23.1, kysely@0.29.9, "@types/pg@8.23.1", testcontainers@12.2.1, "@testcontainers/postgresql@12.2.1"]
  patterns: ["transaction-local set_config with bound parameters", "lazy dynamic import of testcontainers"]
key-files:
  created:
    - chassis:packages/chassis-db/src/settings.ts
    - chassis:packages/chassis-db/src/pool.ts
    - chassis:packages/chassis-db/src/tx.ts
    - chassis:packages/chassis-db/test/db-tx.test.ts
    - chassis:packages/chassis-testing/src/postgres.ts
    - chassis:.changeset/03-01-chassis-db.md
  modified:
    - chassis:packages/chassis-db/package.json
    - chassis:packages/chassis-db/src/index.ts
    - chassis:packages/chassis-db/etc/chassis-db.api.md
    - chassis:packages/chassis-testing/package.json
    - chassis:packages/chassis-testing/src/index.ts
    - chassis:packages/chassis-testing/etc/chassis-testing.api.md
    - chassis:pnpm-workspace.yaml
    - chassis:pnpm-lock.yaml
decisions:
  - "createDb takes the password as an argument; the service reads it with chassis-core's secret loading under DB_PASSWORD_SECRET ('db-password')"
  - "The fixture runs role SQL through psql in the container (container.exec), so chassis-testing needs no pg dependency"
  - "db.tx falls back to defaultStatementTimeoutMs when no deadline symbol is set (plan 03-06 writes it)"
duration: ~1h
completed: 2026-12-01
status: complete
actuals:
  tokens: 14000
  tasks: 3
  commits: 3
chassis_pr: "Outer-Pale/chassis#18"
chassis_merge_sha: 762fea023084e51f9b1eab919f9098cb454382c1
ci_run_id: 46581261082
---

# Phase 3 Plan 01: chassis-db foundation Summary

`db.tx(ctx, fn)` sets `chassis.tenant_id` and `statement_timeout` for one transaction from the verified caller and the request deadline, on a pooled `<db>_app` connection, proven against a real postgres:18 in chassis CI.

## Delivery

- Chassis PR Outer-Pale/chassis#18, squash-merged to main as `762fea023084e51f9b1eab919f9098cb454382c1`. Feature commit `0cc1eb8`, merge of origin/main (03-03's lint, #16) `6ef5364`.
- CI run 46581037415 (branch head) and 46581261082 (after merging origin/main) both green. The log shows `✓ test/db-tx.test.ts (12 tests)` with nothing skipped.
- `jit:run`: skipped. The change's own 12-case Testcontainers suite pins the behaviour, and no Docker is available here for generated tests.

## What was built

- `settings.ts`: `dbName()` (every `-` to `_`), `DbSettings` (host, port, poolMax, connectTimeoutMs, idleInTransactionTimeoutMs, defaultStatementTimeoutMs; env `DB__HOST`, `DB__POOL_MAX` and so on), `DB_PASSWORD_SECRET`.
- `pool.ts`: `createDb` builds a `pg.Pool` as `<db>_app` (or `_owner`), with `application_name`, connect timeout, `idle_in_transaction_session_timeout`, `max`, and an `error` listener that never throws.
- `tx.ts`: tenant read only from `ctx.caller.tenant`; `NoTenantError` before a connection is taken; one `select set_config('chassis.tenant_id', $1, true), set_config('statement_timeout', $2, true)` with bound values; remaining budget from `Symbol.for("chassis.deadline")`, at least 1 ms. No import of chassis-http.
- `startTestPostgres` in chassis-testing: postgres:18, `<db>_owner` and `<db>_app` per service as design-checkpoint 4.3, no PUBLIC access; fails with no container runtime (never skips).
- `allowBuilds`: `ssh2: false`, `cpu-features: false`.

## Checks

Test cases (12) in `db-tx.test.ts`: dbName; tenant visible inside and empty/null after on the same single connection; no caller, undefined and empty tenant each refused with `pool.totalCount` 0; statement timeout in 1..1500 ms and back to the default after, default fallback, a statement over budget is cancelled; `pg_stat_activity` shows `sample_app` and `application_name = sample`, idle timeout set, pool max 2 held; app role has no BYPASSRLS or superuser; 100 interleaved tenants on a pool of 2 against an RLS table; `sample-peer` through `sample_peer_app`. Also run locally against a PG16 stand-in (12 pass) before pushing; the chassis CI run on postgres:18 is the evidence of record.

## Checkpoints auto-resolved (D-14)

Task 1 (package legitimacy, D-26): approved on `npm view` evidence.

| Package | repository.url | time.modified | postinstall / install |
|---------|----------------|---------------|-----------------------|
| kysely@0.29.9 | git+https://github.com/kysely-org/kysely.git | 2026-11-12 | none printed |
| testcontainers@12.2.1 | git+https://github.com/testcontainers/testcontainers-node.git | 2026-11-19 | none printed |
| @testcontainers/postgresql@12.2.1 | git+https://github.com/testcontainers/testcontainers-node.git | 2026-11-19 | none printed |

pnpm install built only `protobufjs`; ssh2 and cpu-features stayed refused.

## Deviations from Plan

None in behaviour. Small points: the Postgres fixture shells out to `psql` in the container instead of using `pg`; `typebox` and `@types/node` were added to chassis-db (needed by `DbSettings` and tests); `@testcontainers/postgresql` is the optional peer (it brings `testcontainers`).

## Pending (needs the host or later plans)

- The deadline symbol is only read here; plan 03-06 writes it. Until then `db.tx` uses the default timeout.
- Nothing in this plan needed `harry-msi-server`.

## Needs Harry: tags

None. The chassis release (0.1.4) is plan 03-18.

## Known Stubs

None.

## Self-Check: PASSED

Merge SHA `762fea0` is on chassis main; CI green on postgres:18; the changeset and both API reports are in the merge.
