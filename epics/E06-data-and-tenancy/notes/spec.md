# E06 · Data and tenancy · Spec (build step 6)

- **Epic:** E06 · Data and tenancy. Linear: https://linear.app/outer-pale/project/e06-data-and-tenancy-e65cb5cff244
- **Build step:** 6, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` §6 (called "the checkpoint" below).
- **Blocked by:** E04 (steps 2 to 4), per the kickoff table, and in substance E05 (step 5) too: CP-1, CP-2, PG-6, PG-7 extend step 5's generator, and K6-1 needs step 5's platform on Compose (§6 "No step needs a later one"). Neither is met on 25 Nov 2026. Harry ruled that this spec may be written and reviewed ahead of it (D-001, quoted below).
- **Status:** revision 3, after review rounds 1 to 3 (`reviews/spec-r1.md` to `spec-r3.md`), passed in round 4 (`reviews/spec-r4.md`, minors applied). Harry's rulings, quoted from the run's decision log: D-001 (25 Nov 23:52) "use the deeper skills work thoughout to start the spec review and implementation work"; D-005 (26 Nov 00:07) "dont ask me keep going", applied as the `idempotent: 'none'` exemption in ID-8.

## How this spec was built (deeper framing)

- **What a top professional adds:** every requirement is pinned to the raw record line it comes from, has a command or test that fails today and passes when done, and the boundary with steps 3, 4, 5, 7 and 8 is drawn explicitly so nothing leaks in.
- **Raw material used:** the master records M0004, M0021, M0023; chassis records C0007, C0009 (9.3, 9.4), C0010, C0023 (23.1), read with their "Superseded by" blocks; checkpoint §1.3 (R-1, R-3, R-13), §3.3, §3.4, §4.3, §4.4, §4.5, §4.6 (`scripts/compose`), §4.7, §4.12, §4.12b, §4.17 (P-4, P-15), §5, §6; scenario S1 and S2 in `checkpoint-scenarios.md`. Not the Linear project text or the epic index.
- **Methods:** Given / When / Then, one test per requirement against a real Postgres 18 (Testcontainers, C0010 10.8), a traceability matrix built by searching every source for "step 6" and for the records §6 names, and an explicit out-of-step list.
- **What shows it is right, other than the author:** a fresh-context reviewer with the stage 2 rubric; `node scripts/adr-check.mjs` in CI; and, at close, the exit criterion run as a command on the target host.

## Outcome

A service generated from template v3 keeps its data in its own Postgres database, under its own roles, with row-level security per tenant, versioned aggregates with `ETag` and `If-Match`, and safe retries through `Idempotency-Key`, all run through `chassis-db` and `chassis-http`.

## Exit criterion (checkpoint §6, step 6, "Done when", word for word)

> Tenancy conformance passes. K-6 is repeated from a real migrate container. A concurrent change at the same version gets 412 from `trx.change`. `If-Match` gives 412 and 428. Idempotency replays with headers, returns 422, 409 and 400, and scopes keys per caller. Readiness fails when either migration track is behind. A hyphenated service name maps to valid identifiers

Run at stage 6 as one command (OQ-7 names it): the `sample` integration and conformance tests in Setpiece CI, plus the K-6 probe on Compose on `harry-msi-server`.

## Where the work lands

| Repository | What |
|---|---|
| `Outer-Pale/chassis` | `chassis-db` (new), idempotency in `chassis-http`, tenancy checks in `chassis-testing`'s `conformance()`, template v3 in `create-service` |
| `Outer-Pale/set-piece-project` | `sample` updated to template v3; `pg/init.sql` and `pg/hba.d/services.conf` from `platform/generate/`; `<svc>-migrate` and `pg-init-services` in the generated `compose.services.yaml`; hash labels (P-4) in `compose.base.yaml`, the generated files, `scripts/up` and `scripts/compose` |

## Requirements

Each requirement names its source and the test that proves it. "Postgres" means a `postgres:18` Testcontainer with the real `<db>_owner` and `<db>_app` roles (C0010 10.8). A missing container runtime fails the test run; it never skips (C0010 10.8).

### A · Database access (`chassis-db`)

**DB-1 · `db.tx` is the only way to query, and it sets the tenant for one transaction.**
Given a `ctx` whose tenant is T, when a handler calls `db.tx(ctx, fn)`, then the transaction runs `set_config('chassis.tenant_id', T, true)` before `fn`, sets `statement_timeout` from the request's remaining deadline, commits, and gives `fn` the Kysely transaction; and a later transaction on the same pooled connection sees no tenant (`current_setting('chassis.tenant_id', true)` returns `''` or null). A policy query outside `db.tx` errors (fresh connection) or matches no rows (reused connection, setting `''`), and never leaks, which DB-2 and DB-3 make unreachable from service code.
Source: C0010 10.7 (still stands, per its "Superseded by" block); C0007 "Database enforcement"; R-1 (`chassis.tenant_id`).
Test: `chassis-db` integration test `db-tx.test.ts`: tenant set inside, `''` or null in the next transaction on the same connection (read with `current_setting(…, true)`); `statement_timeout` equals the remaining budget.

**DB-2 · `db.tx` refuses a context with no tenant.**
Given a `ctx` with no tenant or an empty-string tenant, when `db.tx` is called, then it throws before taking a connection.
Source: M0021 "Three later rulings": "The tenant is never optional".
Test: unit test in `db-tx.test.ts`, one case each for missing and `''`.

**DB-3 · No other path to the database.**
When code outside `@outer-pale/chassis-db` uses `new Pool`, imports `pg`, or calls `sql.raw`, then lint fails.
Source: C0010 10.7, last bullet.
Test: `chassis-eslint-config` fixture test, one failing fixture per pattern.

**DB-4 · Pool settings, and no pooler.**
Given a service config, when the pool starts, then it sets a connect timeout, `idle_in_transaction_session_timeout`, `application_name = <svc>` and a configured maximum; there is no PgBouncer.
Source: C0010 10.7 "Pool defaults"; checkpoint §4.3 "No pooler" (a recorded deviation from M0004's consequences).
The pool maximums of every service, plus the base products' connections, add up to less than `max_connections`, and the generator fails otherwise (a design choice of this spec, mirroring §4.3's rule for the slot settings).
Source (sum): checkpoint §4.3 "No pooler" ("The pool maximums add up to less than `max_connections`").
Test: `pool.test.ts` reads `pg_stat_activity.application_name` and the session settings; a generator unit test with pool sizes over the limit fails; a CI check over `docker compose config` finds no pooler image (PgBouncer, pgcat, Odyssey).

**DB-5 · Ids default to `uuidv7()`, and Kysely types are checked.**
Given a template migration, then primary keys default to `uuidv7()`; where the app needs an id before insert it uses the `uuid` package's v7. CI runs the migrations on a test container, regenerates the Kysely types and fails if they differ from the committed file.
Source: C0010 10.7 "Ids"; C0010 10.5 (both still stand: "`pg`, Kysely, SQL migrations").
Test: template CI job `kysely-types` (regenerate and `git diff --exit-code`); `change.test.ts` checks the default.

### B · Roles and `pg-init-services`

**PG-1 · `pg-init-services` is safe to run any number of times.**
Given a Postgres with no service objects, when the generated `pg/init.sql` runs twice, then both runs exit 0 and `pg_roles`, `pg_database` and the grants are the same after the second run as after the first.
Source: checkpoint §4.3 "`pg-init` is safe to run any number of times" (R3-3) and its SQL.
Test: `setpiece` integration test `pg-init.test.ts`: snapshot of `pg_roles`, `pg_database`, `information_schema.role_table_grants` and default ACLs, compared after run 1 and run 2.

**PG-2 · A hyphenated service name maps to valid identifiers.**
Given a service named `sample-peer`, when `pg/init.sql` is generated and run, then it creates `sample_peer`, `sample_peer_owner`, `sample_peer_app` and `sample_peer_cdc`, and `chassis migrate` and `db.tx` connect with those names.
Source: checkpoint §4.3 ("`<db>` is the service name with `-` replaced by `_`"); §6 step 6 "Done when".
Test: generator unit test plus a run of `pg-init.test.ts` with a hyphenated fixture service.

**PG-3 · Passwords are sent as SCRAM verifiers, never plain text.**
Given secret files written by `scripts/secrets-init`, when `pg-init-services` sets the three passwords, then each `alter role … password` carries a client-computed `SCRAM-SHA-256$…` verifier, and with `log_statement = 'all'` no plain password appears in the server log or `pg_stat_activity`.
Source: checkpoint §4.17 P-15 (settle in step 6).
Test: `pg-init.test.ts` greps the container log for each secret value (must be absent) and checks `pg_authid.rolpassword` starts with `SCRAM-SHA-256$`.

**PG-4 · The runtime role cannot own, bypass or reach out.**
Given the roles from PG-1, then `<db>_app` owns nothing, has neither `BYPASSRLS` nor superuser, gets `select, insert, update, delete` on tables and `usage, select` on sequences that `<db>_owner` creates, cannot run DDL, and cannot connect to another service's database; `PUBLIC` has no rights on the database or schema `public`.
Source: M0004 "Each service has its own database, with its own roles"; M0021 "Database roles"; C0010 10.3 "Roles per service"; checkpoint §4.3 SQL.
Test: `pg-init.test.ts` with two fixture services: `create table` as `_app` fails; connecting as `a_app` to database `b` fails; queries on `pg_roles` and `has_*_privilege`.

**PG-5 · `pg_hba` admits each pair to its own database only.**
Given two services, when the generator writes `pg/hba.d/services.conf` and `pg-init-services` runs `select pg_reload_conf()`, then each `<db>_owner`, `<db>_app` and `<db>_cdc` can connect to `<db>` only, there is no `host replication all` line, and a new service's roles work without restarting Postgres.
Source: checkpoint §4.3 "`pg_hba.conf` is an allowlist".
Test: generator snapshot test of `services.conf`; `pg-init.test.ts` adds a second service to a running container and connects without a restart.

**PG-6 · Only the migrate container holds the owner password.**
When `compose.services.yaml` is generated, then, of the containers built from a service image, only `<svc>-migrate` mounts `<db>_owner`'s secret file; `pg-init-services` also mounts it, to set the password; the service container mounts only `<db>_app`'s.
Source: checkpoint §4.3, last bullet, and "Two `pg-init` containers" ("with every service's secrets mounted").
Test: generator snapshot test over `compose.services.yaml` secrets.

**PG-7 · The generator writes the Postgres files.**
When `pnpm platform:generate` runs, then `platform/generate/` writes `pg/init.sql` (4.3's SQL per service) and `pg/hba.d/services.conf` (one line per database and role pair), and CI fails if the committed files differ.
Source: checkpoint §3.3 "The release generator lives in Setpiece, at `platform/generate/`"; §4.3 ("the generated `pg/init.sql`", "The generator writes `pg/hba.d/services.conf`"); `checkpoint-scenarios.md` S7 (`pnpm platform:generate`); §6 step 5 "Generated files match in CI".
Test: generator snapshot tests; the CI diff job.

### C · Migrations (`chassis migrate`)

**MG-1 · Two tracks, chassis first.**
Given a service with its own migrations, when `<svc>-migrate` runs `chassis migrate` as `<db>_owner`, then node-pg-migrate applies the chassis's own files tracked in `chassis_migrations`, then the service's files tracked in `pgmigrations`, in that order, in one container.
Source: checkpoint §4.3 "Tracking tables" and "The chassis's own migrations".
Test: `chassis-db` integration test `migrate.test.ts`: both tables exist, and `chassis_migrations` rows predate `pgmigrations` rows.

**MG-2 · The runtime role cannot write the tracking tables.**
When both tracks finish, then `insert`, `update`, `delete` and `truncate` on `chassis_migrations` and `pgmigrations` are revoked from `<db>_app`, guarded by `to_regclass`, on every run; `select` stays.
Source: checkpoint §4.3 "Tracking tables" (R4-1, R4-2).
Test: `migrate.test.ts`: as `_app`, `select` works and `insert` fails; a second run exits 0.

**MG-3 · A database that is ahead is accepted; behind or diverged is not.**
Given a database migrated by a newer image, when an older image's `chassis migrate` runs, then it accepts the unknown later migrations and exits 0. Given a history that differs from the code's, it exits non-zero.
Source: checkpoint §4.3 "The migrate container tolerates a database that is ahead" (R3 design M-5).
Given a database that is behind the code, `chassis migrate` applies the missing files and exits 0, and `/readyz` stays failing until it has (MG-5).
Test: `migrate.test.ts` with three fixture sets: ahead (exit 0, nothing changed), diverged (exit non-zero, nothing changed), behind (`/readyz` fails before the run, exit 0 and `/readyz` passes after).

**MG-4 · Migration file rules.**
Given a migration in `migrations/`, then it is a numbered `.sql` file, immutable once released and additive-only within an API major (CI compares released files against git); it runs in its own transaction with `lock_timeout = '5s'` and a `statement_timeout`; a file marked `-- chassis:no-transaction` runs alone, outside a transaction, so `create index concurrently` works; squawk lints every migration in CI with `require-concurrent-index-creation`, `require-timeout-settings`, `constraint-missing-not-valid` and `adding-not-nullable-field` on.
Source: C0010 10.6 D-1, D-2, D-5 (still stands: "SQL migrations with node-pg-migrate linted by squawk"); R-1 for the `chassis` marker prefix.
Test: `migrate.test.ts` runs a no-transaction fixture with `create index concurrently`, and reads `current_setting('lock_timeout')` and `statement_timeout` from inside a fixture migration; the template's CI runs squawk, and failing fixtures prove squawk, the changed-released-file gate and the non-additive gate each fail.

**MG-5 · Readiness fails when either track is behind.**
Given a running service whose code expects chassis version c and service version s, when either `chassis_migrations` is below c or `pgmigrations` is below s, then `/readyz` fails; when both are at or above, the migration part passes. It reads the versions as `<db>_app`.
Source: §6 step 6 "Done when"; checkpoint §4.3 (R2-R3); §4.7 "`/readyz` fails on"; R-6.
Test: `chassis-db` integration test `readiness.test.ts`, one case per track.

**MG-6 · Readiness fails when the service's own database is unreachable.**
Given a running service, when its database cannot be reached, then `/readyz` fails; when it returns, `/readyz` passes again without a restart. Until this step `/readyz` checks only the process and draining.
Source: §6 step 3 "Done when" ("`/readyz` checks only the process and draining until step 6"); §4.7 "`/readyz` fails on"; R-6; `checkpoint-scenarios.md` S5 "Postgres down".
Test: `readiness.test.ts`, pausing and unpausing the Postgres container.

**MG-7 · Services never migrate on start-up.**
When a service starts, then it runs no migration; only `<svc>-migrate`, as `<db>_owner`, runs `chassis migrate`.
Source: C0010 10.6 D-3 (its Kubernetes Job wording superseded; checkpoint §4.3 "Only the `<svc>-migrate` container gets the owner's password").
Test: `readiness.test.ts` starts the service on an empty database and asserts `pgmigrations` does not exist and `/readyz` fails.

### D · Tenancy

**TN-1 · Every tenant-owned table has the tenant first and RLS on.**
Given a service's migrated database, then every table not marked `-- chassis:global` has `tenant_id text not null` leading its primary key and every unique key, row-level security enabled, and a policy `tenant_id = current_setting('chassis.tenant_id')`, created in the same migration that creates the table; every chassis table is marked `-- chassis:global` and has no RLS; the marked global tables equal a committed list. Because a `--` comment does not reach the catalog, the check reads the marker from the migration files (the service's `migrations/` and `chassis-db`'s own), and reads keys, RLS and policies from the migrated database. The tracking tables `chassis_migrations` and `pgmigrations`, which node-pg-migrate creates in its own shape (§4.3), are in the committed list by name.
Source: M0021 "Tables" and "The database"; C0007 "Where the tenant id goes" (Tables row: global tables "are listed") and "Conformance checks" 1; C0010 10.6 D-6; R-3; checkpoint §4.4 last bullet; §4.3 "Tracking tables".
Test: a tenancy check added to `conformance()` in `chassis-testing` (checkpoint §4.14, "`conformance()` grows one step at a time"), run by `sample`'s `test/conformance.test.ts`.

**TN-2 · The service role is not the owner and cannot bypass RLS.**
Then the role the service connects as is not the owner of any tenant-owned table and has no `BYPASSRLS`.
Source: C0007 "Conformance checks" 2; M0021 "Database roles".
Test: tenancy check in `conformance()`.

**TN-3 · A query that forgets the tenant sees only the current tenant.**
Given rows for tenants A and B, when a transaction for A runs a query with no `where` clause, then only A's rows return; and a `GET` by id of B's row, as A, gets 404.
Source: C0007 "Conformance checks" 3; M0021 "The database"; S1 step "SELECT under RLS (another tenant's row -> 404)".
Test: tenancy check in `conformance()`, plus `sample` route test.

**TN-4 · Concurrent tenants never see each other's setting.**
Given two transactions for A and B running at once on the same pool, then neither reads the other's `chassis.tenant_id` or rows.
Source: C0010 "Confirm in the walking skeleton" 4, applied without a pooler (checkpoint §4.3 "No pooler").
Test: `db-tx.test.ts`, 100 interleaved transactions on a pool of 2.

### E · Aggregates (`trx.change`)

**AG-1 · An aggregate is one root table with a version.**
Given an aggregate declared to the chassis with its type name, then its root row carries `version bigint not null`, starting at 1 on create.
Source: C0023 23.1 A-1 (still stands: "`trx.change` … version numbering").
Test: `chassis-db` integration test `change.test.ts`.

**AG-2 · A concurrent change at the same version gets 412 from `trx.change`.**
Given an aggregate at version n, when two transactions call `trx.change(aggregate, id, n, fn)` at once, then exactly one succeeds with version n+1 and the other fails with a retryable conflict, which the HTTP layer returns as 412. The check and the increment are one SQL statement.
Source: §6 step 6 "Done when"; C0023 23.1 A-2; C0009 9.4 C-2; C0023 "Confirm in the walking skeleton" 1.
Test: `change.test.ts` with two connections and a barrier; `sample` route test for the 412.

**AG-3 · A delete is a change.**
When an aggregate is deleted, then the delete takes the next version.
Source: C0023 23.1 A-4.
Test: `change.test.ts`.

**AG-4 · One aggregate per transaction, unless a reason is given.**
When a transaction calls `trx.change` on a second aggregate without a stated reason, then it fails.
Source: C0023 23.1 A-5. The mechanism for the "written reason" is OQ-3.
Test: `change.test.ts`.

**AG-5 · `ETag` and `If-Match`.**
Given an aggregate at version n, when a client reads it, then the response has `ETag: "n"`. When a client updates or deletes it with no `If-Match`, then 428; with `If-Match` other than `"n"`, then 412.
Source: §6 step 6 "Done when"; M0023 "Concurrent edits"; C0009 9.4 C-1 and C-2.
Test: `sample` route tests `examples.test.ts`; a check in `conformance()`.

### F · Idempotency (`chassis-http`, table in the chassis track)

**ID-1 · The idempotency table.**
When the chassis track runs, then it creates `chassis_idempotency` exactly as checkpoint §4.5's SQL, marked `-- chassis:global`.
Source: checkpoint §4.5; R-3.
Test: `migrate.test.ts` compares the table's columns and primary key.

**ID-2 · Keys are scoped per caller.**
Given a completed request with key k from person P with client C on route r in tenant T, when a request with key k arrives from another person, another client, another route or another tenant, then it is treated as a new key. For a service-context caller both `caller_sub` and `client_id` are `svc:<name>`.
Source: §6 step 6 "Done when" ("scopes keys per caller"); checkpoint §4.5 first bullet.
Test: `chassis-http` integration test `idempotency.test.ts`, one case per scope column, with tokens from `chassis-testing`'s minter.

**ID-3 · A completed key replays with its headers; a different request gets 422.**
Given a stored 2xx response for a key, when the same key and the same request hash arrive, then the short read, before anything else runs, replays the stored status, body, `ETag`, `Location` and `Content-Type`, and the handler does not run. With a different hash, then 422.
Source: §6 step 6 "Done when"; checkpoint §4.5 second bullet and "Only a 2xx response is stored"; C0009 9.3 R-3.
Test: `idempotency.test.ts`: the handler's call count stays 1; headers compared.

**ID-4 · A running twin gets 409; a twin that finished first is replayed.**
Given a request holding key k inside its transaction, when a twin with k arrives, then the twin's insert runs with `lock_timeout = '100ms'`, times out and gets 409, and `lock_timeout` is then reset for the handler's own locks. Given a twin that commits between the short read and the insert, then the unique violation (`23505`) aborts the transaction, and the chassis re-reads in a new transaction, checks the hash (422 on mismatch) and replays.
Source: §6 step 6 "Done when"; checkpoint §4.5 "Inside the handler's transaction" (R2-R9).
Test: `idempotency.test.ts` with a handler that waits on a barrier.

**ID-5 · Only 2xx is stored; an error leaves the key free.**
When the handler returns a non-2xx response or throws, then the transaction rolls back and the key can be used again.
Source: R-13 (amends C0009 R-3); checkpoint §4.5.
Test: `idempotency.test.ts`: 4xx then 2xx with the same key.

**ID-6 · A required key that is missing gets 400.**
Given a route declared `idempotent: 'required'`, when a request has no `Idempotency-Key`, then 400. A route declared `'optional'` runs without one.
Source: §6 step 6 "Done when"; C0009 9.3 R-1 and R-3; checkpoint §4.5.
Test: `idempotency.test.ts`.

**ID-7 · After-commit work runs before the response.**
When a handler registers `trx.afterCommit(fn)`, then `fn` runs after commit and before the response is sent, and does not run on rollback.
Source: checkpoint §4.5 "The handler builds its response inside the `db.tx` callback" (R3 readiness M5).
Test: `idempotency.test.ts` or `db-tx.test.ts`.

**ID-8 · Every create or change route accepts a key.**
When a POST, PUT, PATCH or DELETE route is registered without `idempotent: 'required'`, `'optional'` or `'none'`, then registration fails at start-up. `'none'` is accepted only on a `none-internal` route (which exists only in `edge-auth`, §4.6) or in the `permissions` service, and refused everywhere else. This narrows M0023 "Safe retries" for these two cases, by owner ruling D-005; the `permissions` ground follows §4.5b as proposed for OUT-5, backed by S2. Its grounds: `edge-auth` is stateless and its `POST /v1/authorize` and `POST /v1/service-tokens` store nothing (§6 step 5, §4.6); `permissions`' own routes do not use chassis idempotency because its version rule makes a repeat harmless (§4.5b; S2).
Source: M0023 "Safe retries" ("Every request that creates or changes something"), which is wider than C0009 9.3 R-1's "POST or PATCH" and wins over it; C0023 A-4 ("A delete is a change").
Test: `chassis-http` fixture test: one case per method without a declaration (refused); `'none'` on a `none-internal` route (accepted), on a `permissions` route (accepted) and on an ordinary route (refused); a check in `conformance()`.

### G · Template v3, `sample` and Compose

**TP-1 · Template v3 adds a migration and an aggregate.**
When a service is generated from template v3, then it has `migrations/0001_init.sql` with one aggregate table, `tenant_id` leading, `version`, and RLS, and an example route that reads with `ETag`, updates through `trx.change` with `If-Match`, and creates with `idempotent: 'required'`. `sample` is updated to v3 by `copier update`.
Source: §6 step 6 "What"; checkpoint §3.4 (`migrations/0001_init.sql` "from step 6").
Test: the template's own CI generates a service and runs its tests; `sample`'s CI is green after `copier update`.

**CP-1 · A migrate container per service, on `services` only, hardened.**
When `compose.services.yaml` is generated, then each service has a `<svc>-migrate` one-shot that depends on `pg-init-services`; `<svc>-migrate` and `pg-init-services` sit on `services` only (never `data`) and carry the 4.12b settings (`cap_drop: [ALL]`, `no-new-privileges`, non-root `user`, `read_only` with `tmpfs /tmp`, `mem_limit`, `pids_limit`), and the service depends on it completing; the file never overrides `postgres`, `openfga` or `pg-init`.
Source: checkpoint §4.3 "Two `pg-init` containers" and "`compose.services.yaml` never overrides…" (R5-R4); §4.12 `services` and `data` rows; §4.12b; §4.7 "Start order".
Test: generator snapshot test, and a CI check that no generated service or migrate container joins `data`.

**CP-2 · Hash labels, and reloaded directories exempt (P-4).**
In the hand-written `compose.base.yaml`, every hashed bind mount's label is written as `${X_HASH:?use scripts/compose}`, and `scripts/up` and `scripts/compose` set the variables; in the generated files the generator writes each mounted file's content hash as a literal label; directory mounts that are reloaded, not recreated (`pg/hba.d`, Grafana provisioning), are exempt and listed; a bare `docker compose up` fails instead of recreating Postgres or Kafka; CI checks every other bind mount carries a label.
Source: checkpoint §4.17 P-4 (settle in step 6); §4.6 "Reloading configuration" (R12-R1 for generated files; the `compose.base.yaml` and `scripts/compose` bullets).
Test: CI check over `docker compose config`; a test that `docker compose -f compose.base.yaml config` without the variables exits non-zero.

**K6-1 · K-6 repeated from a real migrate container.**
Given the platform up on Compose, when a probe runs from a real `<svc>-migrate` container started with `scripts/compose run`, then it cannot open a TCP connection to Kafka Connect on port 8083, by name or by IP.
Source: §6 step 6 "Done when"; §6 step 1 K-6 ("repeated in step 6 with a real migrate container"); §4.12 Connect "sits on `data` only".
Test: `scripts/k6-check`, run on `harry-msi-server` after `scripts/up` (needs Docker, OQ-6). For each service it runs, once with the host `connect` and once with Connect's IP on `data` (read by `docker inspect`):
`scripts/compose run --rm --no-deps --entrypoint <node> <svc>-migrate -e "const s=require('node:net').connect({host:process.argv[1],port:8083,timeout:3000});s.on('connect',()=>process.exit(1));s.on('timeout',()=>process.exit(0));s.on('error',()=>process.exit(0))" <host>`
Pass: every run exits 0 (no connection). Any exit 1 fails the check. Positive control in the same run: the same probe against `postgres` port 5432 must connect (inverted exit codes); if it does not, the check fails, because the probe proved nothing. The image is distroless, so the probe has no shell: `<node>` is the node binary path that `k6-check` reads from the image with `docker inspect --format '{{json .Config.Entrypoint}}'` (step 2's base image).

## Out of this step (named so they stay out)

| Item | Where it belongs | Source |
|---|---|---|
| C0023 A-3 (`trx.publish` takes `trx.change`'s value) and A-6 (commit fails if no event) | Step 7 (`chassis-events`) | §6 step 7; see OQ-1 |
| `chassis_outbox`, publications, `<db>_cdc` replication use, connectors; §5 row 16's "unique index" for two outbox writers | Step 7 | §6 step 7 |
| `trx.grant`, `ctx.revoke`, the revoke's version and key rules in §4.5 | Step 8 | §6 step 8; §5 row 8 |
| `db.system`, pruning `chassis_idempotency` after 24 h | After the skeleton | §3.3 `chassis-db` row; §4.5 table comment; R-3 |
| Tenant from the token (§5 row 4), `deploy/tenants.yaml`, the reserved tenant at the edge | Steps 4 and 5 | §6 steps 4, 5; §4.4 |
| `pg-init` base (Keycloak, OpenFGA, `monitor`) and `pg/hba.d/.gitkeep` | Step 1 | §6 step 1; §4.3 (R11-R M7) |
| Rollback proof (deploy N−1 after a migration) | Step 9 | §4.3; §6 step 9 |
| C0010 Barman Cloud restore check | Superseded | C0010 "Superseded by" block |
| C0010 D-4, expand then contract | Step 9 (rollback test) | §4.3 "The migrate container tolerates a database that is ahead"; §6 step 9 |
| A note on M0004 that the skeleton has no pooler | At close (§4.3 and §4.16 already record it) | §4.3 "No pooler" |
| M0021 "Work across tenants runs once per tenant through a chassis helper" | After the skeleton, with jobs and S3 | §6 "After the skeleton" item 1; `checkpoint-scenarios.md` S3 |

## Traceability matrix

Every item §5 and §6 give step 6, and every ruling, punch-list or K-item that names step 6.

| Item | What it asks | Requirement(s) |
|---|---|---|
| M0004 | Postgres, a database per service, own roles, one server | PG-1, PG-4, PG-5, PG-7, DB-4 |
| M0021 | Tenant from the token, tenant first in keys, RLS, non-owner role, never optional | DB-1, DB-2, TN-1, TN-2, TN-3, TN-4 |
| C0007 | Tenancy model and its four conformance checks (the event check is step 7) | DB-1, TN-1, TN-2, TN-3 |
| C0010 | Driver, Kysely, `db.tx`, ids, roles, migrations, lint, tests (as amended) | DB-1, DB-3, DB-4, DB-5, PG-4, MG-1 to MG-4, MG-7, TN-1, TN-4 |
| C0023 23.1 | Aggregate version, `trx.change`, delete is a change, one aggregate per transaction | AG-1, AG-2, AG-3, AG-4 (A-3, A-6, A-7: OQ-1, OQ-2) |
| Checkpoint 4.5 | Idempotency (chassis part) | ID-1 to ID-7 |
| M0023 | `Idempotency-Key` on every create or change; `ETag`, `If-Match` | ID-1 to ID-8, AG-5 |
| §5 row 5 | RLS on tenant tables; a runtime role that does not own them | TN-1, TN-2, PG-4 |
| §5 row 16 | Versions without gaps; a second writer is refused (`trx.change` part) | AG-2 |
| §5 row 23 | `Idempotency-Key` | ID-1 to ID-6, ID-8 |
| §5 row 26 | Ready, alive and drain (database part) | MG-5, MG-6 |
| §5 row 24 | `ETag` and `If-Match` | AG-5 |
| R-1 | `chassis` prefix in table names, setting and markers | DB-1, MG-4, TN-1, ID-1 |
| R-3 | Chassis tables global, no RLS | TN-1, ID-1 |
| R-6 | `/readyz` fails on its own database and the migration version | MG-5, MG-6 |
| R-13 | Store 2xx only | ID-3, ID-5 |
| P-4 | Hash labels; reloaded mounts exempt | CP-2 |
| P-15 | SCRAM verifiers, never plain text | PG-3 |
| K-6 (step 6 repeat) | No migrate container reaches Connect's REST API | K6-1 |
| §6 "Done when": hyphenated name | Valid identifiers | PG-2 |
| §6 "Done when": readiness | Either track behind fails `/readyz` | MG-5 |
| §3.4 template v3 | Migration and aggregate in the template | TP-1 |
| §4.3 Compose rules, §4.12, §4.12b | Migrate and `pg-init-services` placement and hardening; secrets | CP-1, PG-6 |
| §4.3, §3.3 generator | `pg/init.sql`, `pg/hba.d/services.conf` generated | PG-7, PG-5 |
| §6 step 3 hand-off | `/readyz` database check arrives in step 6 | MG-6 |

No row is unmapped. R-6 is listed because §4.3, §4.7 and §6 step 3 apply its database and migration clauses here; R-6 itself is ruled for step 3.

## Open questions (the sources don't answer them)

- **OQ-1 · A-6 before events exist.** C0023 A-6 fails a commit in which `trx.change` ran and no event was published, but `trx.publish` arrives in step 7. Does step 6's `trx.change` skip A-6 until step 7 (proposed), or does step 6 need a stub publisher?
- **OQ-2 · The data-migration helper.** §3.3 lists "the data-migration helper" in `chassis-db`, and C0023 A-7 says it bumps the version **and publishes the event**. Publishing is step 7. Build it in step 6 without the event, or move it to step 7 (proposed)?
- **OQ-3 · A-5's "written reason".** C0023 A-5 allows a second aggregate per transaction "only with a written reason". The sources don't say how: an option on `trx.change` (proposed: `{ reason: string }`), a code comment checked by lint, or a review rule.
- OQ-4 was answered by the sources in review round 1 and is now PG-7.
- **OQ-5 · Client-side SCRAM.** P-15 needs a client-computed verifier. psql has `\password`, which is interactive; the sources don't name the tool. It can't be computed in the generator, because `pg/init.sql` is committed and diffed in CI, secrets are never built in CI (R-5), and each verifier has a random salt. `pg-init-services` runs `postgres:18`, which has no Node. Proposed: `scripts/secrets-init` writes a `<role>.scram` verifier file beside each password file on the host, and `pg-init-services` reads only the verifier.
- **OQ-6 · Where the build and the K-6 check run.** E06 "needs Docker"; this cloud environment has none (run log D-002: `docker info` finds no `/var/run/docker.sock`). Testcontainers tests and K6-1 run on `harry-msi-server` or in GitHub Actions. Which one for local runs?
- **OQ-7 · The exit command.** §6 gives a list, not a command. Proposed: `pnpm --filter sample test:conformance` in Setpiece CI for the database checks, plus `scripts/k6-check` on Compose, with both outputs saved to `exit-evidence.md`.
