---
phase: 04-events-through-the-outbox
plan: 01
subsystem: chassis-db
tags: [outbox, postgres, migration, debezium, chassis-testing]
requires: []
provides:
  - "chassis migration 0002_events.sql: the five event tables, version index, publication, cdc grants, app revokes"
  - "startTestPostgres({ logical }) and a <db>_cdc role per test service"
  - "CHASSIS_GLOBAL_TABLES names the five event tables"
affects: [04-05, 04-09, 04-10, 04-13, 04-16, 04-26]
key-files:
  created:
    - "chassis:packages/chassis-db/migrations/0002_events.sql"
    - "chassis:packages/chassis-db/test/events-tables.test.ts"
    - "chassis:packages/chassis-db/test/fixtures/events-tables.snapshot.json"
    - "chassis:.changeset/04-01-events-tables.md"
  modified:
    - "chassis:packages/chassis-testing/src/postgres.ts"
    - "chassis:packages/chassis-testing/src/conformance-tenancy.ts"
    - "chassis:packages/chassis-testing/etc/chassis-testing.api.md"
    - "chassis:packages/chassis-db/test/migrate.test.ts"
    - "chassis:packages/chassis-http/test/conformance-tenancy.test.ts"
decisions:
  - "The <db>_cdc role is created for every test service, not only when logical is true: 0002_events.sql grants to it, so a non-logical test database would otherwise fail to migrate"
  - "Snapshot columns are compared as name, data_type, nullable, default and identity flag"
status: complete
commits: 0
plan_head_before: n/a
plan_head_after: n/a
actuals:
  tokens: 15000
  tasks: 3
  commits: 3
requirements-completed: [EVT-01, EVT-02, EVT-05]
---

# Phase 4 Plan 01: Chassis event tables Summary

`0002_events.sql` puts every event table on the chassis migration track, and `startTestPostgres` can run Postgres with logical decoding. All work is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 0` counts Setpiece commits).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/33 (Linear OUT-254), squash-merged
- Merge SHA: 0dc083153a77feb91ab9444544bba07523b240cf
- CI run on the merged head (after merging origin/main, which had moved to 9b20eff): 46603281953, success. First run on the branch: 46602952100, success.
- CI log: `test/events-tables.test.ts (9 tests)`, `test/migrate.test.ts (11 tests)`, chassis-http `test/conformance-tenancy.test.ts (29 tests)` all pass.
- Branch commits before squash: 16b29ba, 8aa64ba, merge 327ad8d. Worktree removed.
- Local: build and `check` green for chassis-db and chassis-testing; `migrationGates` on the migrations directory returns no findings. Testcontainers suites ran only in CI (no Docker here).
- JiT: skipped (every meaningful test needs Postgres in Docker, which this environment lacks).

## Column lists (plans 04-05, 04-09, 04-10, 04-13 read these; the outbox names are the connector's contract)

`chassis_outbox` (20): `seq bigint generated always as identity pk`, `id uuid not null unique`, `kind text not null check in (event, command, audit)`, `topic text not null`, `aggregatetype text`, `aggregateid text not null`, `type text not null`, `payload jsonb not null`, `ce_subject text not null`, `ce_time timestamptz not null default now()`, `ce_dataschema text not null`, `ce_tenantid text not null`, `ce_aggregateversion bigint`, `ce_correlationid text`, `ce_causationid text`, `ce_traceparent text`, `ce_authtype text not null`, `ce_authid text not null`, `ce_authclaims text`, `ce_specversion text not null default '1.0'`. No `ce_source`, no `content_type`.
Index `chassis_outbox_version` unique on `(ce_tenantid, aggregatetype, aggregateid, ce_aggregateversion) where kind = 'event'`.

`chassis_heartbeat`: `id int pk`, `at timestamptz not null`.
`chassis_inbox`: `subscriber text`, `source text`, `id text`, `received_at timestamptz not null default now()`; pk `(subscriber, source, id)`.
`chassis_parked`: `subscriber text`, `partition_key text`, `topic text`, `kafka_partition int`, `kafka_offset bigint` (all not null), `headers jsonb not null`, `body jsonb not null`, `attempts int not null`, `last_error text`, `parked_at timestamptz not null default now()`; pk `(subscriber, partition_key, topic, kafka_partition, kafka_offset)`.
`chassis_delivery`: `subscriber text`, `topic text`, `kafka_partition int`, `kafka_offset bigint`, `deliveries int not null`; pk `(subscriber, topic, kafka_partition, kafka_offset)`.

Publication `chassis_outbox_pub` covers `chassis_outbox` and `chassis_heartbeat` with `publish = 'insert, update'`. `<db>_cdc`: select on both, insert and update on the heartbeat. `<db>_app`: update, delete, truncate revoked on `chassis_outbox`. No row-level security on any of the five (`-- chassis:global`). `0001_idempotency.sql` untouched.

## Interfaces for later plans

- `startTestPostgres({ services, logical? })`; each `TestPostgresService` gains `cdc` (`<db>_cdc`, login replication, same password). `connect` is granted on the database.
- `CHASSIS_GLOBAL_TABLES` has the five new names; `markedGlobalTables` on the chassis migrations dir returns six tables.
- The chassis track now applies `["0001_idempotency", "0002_events"]`; any test that counts `chassis_migrations` rows sees 2.

## Deviations from Plan

**1. [Rule 3 - Blocking] `<db>_cdc` is created always, not only with `logical: true`.** The migration grants to `<db>_cdc`; every existing test that migrates a non-logical test database would fail without the role. Role creation costs nothing without `wal_level=logical`. Found during: Task 1. Commit 16b29ba.

**2. [Rule 1 - Bug] Existing assertions updated for the second chassis migration.** `migrate.test.ts` (applied list, `chassis_migrations` count) and chassis-http `conformance-tenancy.test.ts` (marked and committed global lists). Commits 16b29ba, 8aa64ba.

**3. Merge of origin/main.** main moved to 9b20eff (04-03, 04-02) before merge; merged into the branch and re-ran CI as instructed.

## Checkpoints auto-resolved (D-14)

None; the plan had no checkpoint tasks.

## Pending

Nothing for Harry. Host evidence is not needed by this plan.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register: T-04-01 and T-04-02 mitigated by the app-role revokes and the cdc grants, both asserted in `events-tables.test.ts`.

## Self-Check: PASSED

- 0002_events.sql, events-tables.test.ts and the snapshot fixture are on chassis main at 0dc0831.
- PR 33 merged; CI runs 46602952100 and 46603281953 success.
