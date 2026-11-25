# ADR 0010 · Data store, isolation, access and migrations

> **Superseded by** master ADRs 0003, 0004 and 0010, in part. Recorded 25 Nov 2026, in E01 build step 0.
>
> - **No longer stands:** CloudNativePG for databases, roles, pooling and backups, and the Kubernetes wording.
> - **Replaced by:** master ADR 0003 and master ADR 0004: a Postgres 18 container, a database per service, with init scripts. Master ADR 0010 (Debezium): logical replication on, and a replication role per database.
> - **Still stands:** `pg`, Kysely, SQL migrations with node-pg-migrate linted by squawk, and the isolation model. Ruling R-1: the `chassis` prefix. Ruling R-3: chassis tables are global and have no RLS.
> - **Read with:** the E01 design checkpoint, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, sections 1.2, 1.3 (R-1, R-3), 4.3 and 4.4. Where this record and the checkpoint differ, the checkpoint wins.

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet.
- **Flagged for rework:** 19 Nov 2026. Master ADR 0003 (`docs/adr/`) chose Docker Compose over Kubernetes. It relies on CloudNativePG for databases, roles, pooling and backups. It needs a plain Postgres container, a pooler, and scripts for those. Not yet reworked: the text below still describes Kubernetes. Also, master ADR 0010 chose Debezium: Postgres needs logical replication on and a replication role per database.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: Package names are `@outer-pale/chassis-*` (they were `@augur-chassis/*`), per ADR 0019 19.1; "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Batch:** 3 (data and events)
- **Chassis package:** `@outer-pale/chassis-db`
- **Reversal cost:**
  - **High for the store and isolation model.** Data is the hardest thing to move.
  - Medium for the query layer, which touches every repository module.
  - Low to medium for the migration tool, because migrations are plain SQL files.

## Context

The collaboration standard already fixes the rules:
- data private to each service (DB-1)
- its own credentials (DB-2)
- no cross-service database objects (DB-3)
- its own migrations (DB-4)

ADR 7 adds RLS per tenant, with a runtime role that isn't the owner. ADR 1 puts everything on Kubernetes.

This ADR picks the store, the operator that runs it on Kubernetes, the isolation unit, the driver, the query layer and the migration tooling.

Reference code to keep:
- a schema and login per service
- pool statement and connect timeouts
- advisory-lock migrations with `lock_timeout`
- squawk linting
- the additive-only migration gate

Reference code to avoid:
- TS-string migrations mixed into store files
- forced single-transaction migrations
- a pg16 (prod) and pg17 (dev) split

### Decision drivers

1. The isolation required by the collaboration standard and ADR 7 is enforced by Postgres itself
2. Runs on Kubernetes with declarative roles, backups and pooling
3. A driver and query layer that work on Node 26 under type stripping, with no code-generation step at run time
4. Migrations are SQL, lockable and linted, and can run outside a transaction when needed
5. Development, CI and production run the same Postgres major
6. Each dependency is mature and maintained

## Decision

### 10.1 Store

**PostgreSQL 18.** It became GA on 25 Sep 2025 and its end of life is 14 Nov 2030 ([versioning](https://www.postgresql.org/support/versioning/)). Relevant features ([PG 18](https://www.postgresql.org/about/news/postgresql-18-released-3142/)):

- built-in `uuidv7()`, "timestamp-ordered"
- async I/O
- virtual generated columns
- md5 deprecated in favour of SCRAM

Postgres 19 is at RC 2 and isn't GA yet. Postgres was the reference code's store, and it is required by OpenFGA (ADR 8) and Keycloak (ADR 6). No alternative store was weighed for the general case.

### 10.2 Running Postgres on Kubernetes

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. CloudNativePG** | CNCF Incubating since 2 Nov 2026 ([CNCF](https://www.cncf.io/projects/cloudnativepg/)). Apache-2.0, v1.30.2, PG 18.7 by default. Declarative `Database` and `DatabaseRole` CRDs. `DatabaseRole` can generate and rotate a password into a Secret ([roles](https://github.com/cloudnative-pg/cloudnative-pg/blob/release-1.30/docs/src/declarative_role_management.md)). Backups to object storage through the Barman Cloud plugin. A `Pooler` CRD runs PgBouncer ([pooling](https://github.com/cloudnative-pg/cloudnative-pg/blob/main/docs/src/connection_pooling.md)). Built-in Prometheus metrics | A vendor (EDB) drives most of it. The in-tree backup is being removed, so the plugin is required. The operator itself needs upgrades over time |
| B. Zalando postgres-operator | MIT, Patroni-based, long history | Fewer declarative CRDs for databases and roles |
| C. Crunchy PGO | Apache-2.0 code | Container images may come under separate terms (unverified) |
| D. StackGres | Feature-rich | AGPL-3.0 |
| E. Managed Postgres (RDS, Cloud SQL) | No operator to run | Not available to self-hosting operators |

**Decided: A, CloudNativePG.** It is the only option that is CNCF-governed and permissively licensed with declarative databases and roles, which is exactly what the per-service isolation needs. Managed Postgres stays allowed for cloud operators, behind the same connection contract.

### 10.3 Isolation unit

| Option | Benefits | Drawbacks |
|---|---|---|
| Schema per service on one database (the collaboration standard's current default) | Fewest databases and pools | `LISTEN`/`NOTIFY` channels, advisory-lock keys and extensions are **database-wide**, so the standard needs extra rules (DB-3, rule 4) to keep services apart |
| **A database per service, on one CloudNativePG cluster** | Channels, locks, extensions and `search_path` are separate by construction. CloudNativePG's `Database` CRD makes each one a few lines of YAML. It is the standard's own "next step" (rule 3) | More pools and connections. A query across services is impossible, which is the intent |
| A cluster per service | Separate failure and resource domains | Heavy for one host. Kept for services with a scaling force (ADR 3, T-2) |

**Decided: a database per service on a shared cluster.** OpenFGA and Keycloak each get their own database too, and Keycloak MAY run on its own cluster to limit the blast radius.

This updates the collaboration standard: DB-1 is unchanged, while rule 3's default moves from "schema" to "database". The database-wide channel rules still apply inside each service.

#### Roles per service (declared with `DatabaseRole`)

| Role | Can | Cannot |
|---|---|---|
| `<svc>_owner` | Owns every object. Runs migrations (a Job, before each deploy) | Isn't used by the running service |
| `<svc>_app` | `SELECT`, `INSERT`, `UPDATE` and `DELETE` on its tables, `USAGE` on its sequences | Owning anything. `BYPASSRLS`. DDL. Connecting to any other database |

Passwords live in Secrets mounted as files (ADR 14). `PUBLIC` is revoked on each database and schema.

### 10.4 Driver

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. `pg` 8.23** | ESM since 8.15, Node 26 support since 8.21, pipelining since 8.23 ([CHANGELOG](https://github.com/brianc/node-postgres/blob/master/CHANGELOG.md)). Kysely's core dialect. Instrumented by OTel (`instrumentation-pg`). Proven in augur | Callback-era API underneath, hidden by the query layer |
| B. postgres.js 4.1 | ESM only, fast, pipelining, `sql.batch()` | 4.0 was released on 29 Oct 2026 and "rewrites everything below the public API" ([releases](https://github.com/porsager/postgres/releases)), so it is three weeks old. Kysely supports it only through a community dialect. Prepared-statement defaults need care behind PgBouncer |

**Decided: A, `pg`.**

### 10.5 Query layer

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. Kysely 0.29** | A type-safe SQL builder, not an ORM. What you write is the SQL that runs. Plain functions and no decorators. ESM, `node >=22`. Actively patched ([releases](https://github.com/kysely-org/kysely/releases)). Raw `sql` templates when needed. Table types can be generated from the migrated database (`kysely-codegen`) as a checked-in file | Pre-1.0. Table types are a build-time output to keep fresh |
| B. Drizzle | Schema in TypeScript, `pgPolicy` for RLS | 1.0 is still a release candidate. Its schema-first migrations compete with SQL-first migrations, giving two sources of truth |
| C. Raw SQL (`pg` with tagged templates) | No layer at all | No types for results. Agents hand-write column lists |
| D. Prisma 7 | Popular | Still needs `prisma generate` ([v7 guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7)). An ORM model that hides SQL. Its npm `latest` tag currently points at an RC |

**Decided: A, Kysely.** The SQL migrations are the source of truth. CI runs them on a test container, then regenerates the Kysely types and fails if they differ from the committed file.

### 10.6 Migrations

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. node-pg-migrate 9** | SQL, JS or TS migrations. Advisory lock (`wait` or `fail`). One transaction per migration with `--no-single-transaction`. `pgm.noTransaction()` for `CREATE INDEX CONCURRENTLY` ([CLI](https://github.com/salsita/node-pg-migrate/blob/main/docs/src/cli.md)). Node-native | Docs on `main` may be ahead of 9.0 |
| B. graphile-migrate | Good inner loop (`current.sql`) | Stable is from 2022. 2.0 is a release candidate |
| C. dbmate | Plain SQL, simple | A Go binary in a Node toolchain |
| D. Atlas | Declarative diffing and linting | RLS, roles and linting need the paid Pro edition ([Atlas](https://atlasgo.io/features)) |

**Decided: A**, used through the chassis:

| Rule | Detail |
|---|---|
| D-1 | Migrations are **`.sql` files** in `migrations/`, numbered, immutable once released. Additive-only within an API major (kept from augur's `migrations.lock.json`) |
| D-2 | Each migration runs in its own transaction, with `lock_timeout = '5s'` and `statement_timeout` set. A file marked `-- augur:no-transaction` runs alone, for `CONCURRENTLY` |
| D-3 | Migrations run as `<svc>_owner` in a Kubernetes Job before the new pods roll out (a Helm pre-upgrade hook). Services never migrate on startup |
| D-4 | Expand, then contract: a destructive change ships in a later release than the code that stopped using it |
| D-5 | **squawk** 2.73 lints every migration in CI ([rules](https://squawkhq.com/docs/rules)), with `require-concurrent-index-creation`, `require-timeout-settings`, `constraint-missing-not-valid` and `adding-not-nullable-field` on |
| D-6 | Every tenant-owned table gets `tenant_id` leading its keys and an RLS policy in the same migration that creates it (ADR 7). A conformance check verifies it |

### 10.7 The chassis's database API

- `db.tx(ctx, async (trx) => …)` is the **only** way to query. It:
  - takes a connection
  - sets `augur.tenant_id` with `set_config(…, true)` (transaction-scoped, and safe under PgBouncer transaction pooling ([SET](https://www.postgresql.org/docs/current/sql-set.html); [PgBouncer](https://www.pgbouncer.org/features.html)))
  - sets `statement_timeout` from the request's remaining deadline (ADR 9)
  - runs the callback
  - commits
  - returns the Kysely transaction, so the outbox and inbox (ADR 12) share it
- Pool defaults: connect timeout, `idle_in_transaction_session_timeout`, `application_name = <svc>`, and max size from config.
- Connections go through the CloudNativePG `Pooler` in transaction mode. Session features (`LISTEN`, session advisory locks, SQL `PREPARE`) are not available to services. The outbox relay (ADR 12) uses a direct connection if it needs them.
- **Ids:** primary keys default to `uuidv7()` in SQL. Where the app needs an id before insert, the `uuid` package's v7 is used (Node core has only v4).
- Lint (ADR 18): no `new Pool`, no `pg` import, and no `sql.raw` outside `@outer-pale/chassis-db`.

### 10.8 Tests

- Integration tests use `@testcontainers/postgresql` 12.2 with **Postgres 18.7**, creating the real `_owner` and `_app` roles and RLS. Templates are snapshotted and restored so tests run fast.
- A missing container runtime **fails** the run. It never skips.
- PGlite is not used: whether RLS works there for non-owner roles is unverified, and it can't show PgBouncer behaviour.

## Consequences

- **Positive:**
  - Isolation is by database and role, enforced by Postgres.
  - RLS sits under every query.
  - Typed SQL with no ORM.
  - SQL migrations, linted and locked.
  - One Postgres major everywhere.
- **Negative:**
  - A database per service means more pools.
  - The Kysely types are a generated file to keep fresh.
  - CloudNativePG and its backup plugin must be upgraded and tested.
  - Session features are off-limits behind the pooler.
- **Changes the collaboration standard:** DB-1's default is now a database per service, not a schema per service.

### Confirm in the walking skeleton

- `CREATE INDEX CONCURRENTLY` runs through a no-transaction migration.
- `<svc>_app` can't read another service's database or skip RLS.
- A restore from a Barman Cloud backup brings back a working service.
- Under transaction pooling, two tenants' concurrent transactions never see each other's `augur.tenant_id`.

### Revisit when

- Postgres 19 is GA.
- Kysely or Drizzle reaches 1.0.
- A service's load justifies its own cluster (ADR 3, T-2).
