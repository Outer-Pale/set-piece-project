# Phase 3: Tenant-scoped data - Research

**Researched:** 2026-12-01
**Domain:** Postgres 18 per-service databases, row-level security, SQL migrations (node-pg-migrate 9), Kysely, optimistic concurrency (`ETag`/`If-Match`), idempotency keys, Compose one-shot containers, in the `Outer-Pale/chassis` and `Outer-Pale/set-piece-project` repositories
**Confidence:** HIGH on tooling, versions and Postgres behaviour (run or read this session); MEDIUM on the cross-package seams for idempotency and the migrate CLI (design choices, flagged); the Phase 1 and Phase 2 hand-offs are assumed (see Assumptions Log)

<user_constraints>
## User Constraints (from CONTEXT.md)

Copied from `/home/user/set-piece-project/.planning/phases/03-tenant-scoped-data/03-CONTEXT.md`. The decisions are locked. Harry's ruling of 1 Dec 2026 ("infer, don't ask; assume earlier phases are fine and we can rectify later") applies.

### Locked Decisions

**Building on Phases 1 and 2**
- **D-01:** Assume Phase 1 passes and owns the base stack as E03 defines it: `compose.base.yaml` with one `postgres:18` by digest (`wal_level=logical`, the slot constants), `pg-init` running `pg/init.base.sql`, the base `pg_hba.conf` ending `include_dir 'hba.d'` with `pg/hba.d/.gitkeep`, the §4.12 networks, `scripts/up`, `scripts/compose` and `scripts/secrets-init` (reads `platform/secrets.base.yaml` and `contracts/*/declarations.json`). Phase 3 extends these files; it never writes its own copies. Source: ROADMAP Phase 1; `epics/E03-prove-the-host/notes/spec.md`; design-checkpoint §4.3, §4.10. If Phase 1 lands a different shape (names, paths, whether `max_connections` is set), the Phase 3 plans that touch these files reconcile, the way Phase 2's plan 02-21 does.
- **D-02:** Assume Phase 2 passes, with the interfaces its SUMMARYs record: chassis 0.1.3 (eight `@outer-pale/chassis-*` packages, `chassis-db` published empty); `http({ routes, logger, auth, lifecycle })` with `request.caller = { sub, client_id, tenant, scope, jti }` (tenant a UUID, from the verified internal token only); `requestSignal(request)` and the request deadline (02-13); `defineService` and `chassis declarations export` (02-09); declarations schema v1 (02-04); the env override rule `a.bC` to `A__B_C` (02-04); secrets at `/run/secrets/chassis/<name>` (Phase 2 D-10); `conformance(service, { routes })` (02-14); `mintInternalToken` and `mintAccessToken` (02-12, 02-16); template v1/v2 via Copier with `.copier-answers.<name>.yml` at the workspace root (02-15); `platform/generate/compose.ts` with the `setpiece.config-hash` label (02-08). Plans 02-17 to 02-31 (`sample`, `edge-auth`, host runs) are not done yet; Phase 3 builds on their planned outputs. If a Phase 2 interface changes before Phase 3 executes, the planner uses the merged one; the decisions below hold as behaviour, not as signatures.
- **D-03 (spec OQ-6):** CI-provable work first, host work last. Testcontainers tests (`postgres:18`, real `<db>_owner` and `<db>_app` roles; a missing runtime fails, never skips, C0010 10.8) run in GitHub Actions for both repositories; the cloud session has no Docker, so an executor proves them by pushing and reading CI. `harry-msi-server` runs only what needs the platform on Compose: the through-Kong 404 (success criterion 2), the migrate container ordering and readiness (criterion 5), and K6-1. Source: E06 plan "Starts when"; CLAUDE.md "Where work happens".

**Database access (`chassis-db`)**
- **D-04:** `db.tx(ctx, fn)` takes its tenant only from `request.caller.tenant` (verified token, 02-12) and its `statement_timeout` from the request's remaining deadline (02-13). It refuses a missing or empty tenant before taking a connection (DB-2). Package direction: `chassis-db` depends on `chassis-core` only; `chassis-http` takes `chassis-db` as an **optional peer dependency**, so `edge-auth` stays free of `pg` and there is no workspace cycle (02-14 hit `ERR_PNPM_TASK_CYCLE` once). Source: E06 spec DB-1, DB-2; C0010 10.7. Reversibility: costly.
- **D-05:** Tenant-owned tables use `tenant_id text not null`, leading the primary key and every unique key, with RLS and a policy `tenant_id = current_setting('chassis.tenant_id')` in the same migration that creates the table. The value is the tenant UUID string from `deploy/tenants.yaml`. Source: E06 spec TN-1; design-checkpoint §4.5 SQL (`tenant_id text`); M0021; R-1. Reversibility: one-way.
- **D-06:** Connection settings: host `postgres`, port 5432, database `<db>` (service name with `-` replaced by `_`, PG-2). The service connects as `<db>_app`, the migrate container as `<db>_owner`. Both containers read the password from the **same path**, `/run/secrets/chassis/db-password`; Compose maps a different host file to it in each (`<db>_app` in the service, `<db>_owner` in `<svc>-migrate`), so PG-6 holds and the code has one path. Settings `db.host`, `db.port`, `db.poolMax` load from `DB__HOST`, `DB__PORT`, `DB__POOL_MAX` by 02-04's rule. Pool: connect timeout, `idle_in_transaction_session_timeout`, `application_name = <svc>`, configured maximum; no pooler (DB-4; §4.3 "No pooler"). Source: design-checkpoint §4.3; Phase 2 D-10. If Phase 2's secret path changes, this follows it.

**Declarations hand-off (chassis to generator)**
- **D-07:** Declarations v1 gains one **optional, additive** field: `database: { poolMax: integer }`. Its presence means "this service has a database". The generator reads it to write `pg/init.sql`, `pg/hba.d/services.conf`, `<svc>-migrate` and the pool-sum check; `secrets-init` reads it to write the `<db>_owner`, `_app` and `_cdc` passwords. Because v1 has `additionalProperties: false`, the generator's copy of the schema accepts the field before any service exports it (plan order). `schemaVersion` stays 1. Source: E06 spec PG-7, DB-4; design-checkpoint §4.10 (`secrets-init` reads the declarations); 02-04 (schema). If Phase 2's schema has moved on, add the field to whatever v1 is then. Reversibility: costly.
- **D-08 (ID-8):** `RouteDeclaration.idempotent` becomes `'required' | 'optional' | 'none'`; a POST, PUT, PATCH or DELETE route without one is refused at start-up. `'none'` is accepted only on a `none-internal` route (only `edge-auth`, 02-16) or in a service named `permissions` (owner ruling D-005; tested with a `permissions`-named fixture until Phase 5 builds the service). The declarations field stays `idempotent: boolean` (true unless `'none'`), so v1 does not change for it. Consequence for Phase 2's `edge-auth`: its POST routes must declare `idempotent: 'none'` when it moves to the Phase 3 chassis. Source: E06 spec ID-8; M0023 "Safe retries".

**Migrations and readiness**
- **D-09:** `chassis migrate` runs node-pg-migrate twice in one `<svc>-migrate` container as `<db>_owner`: the chassis track (`chassis_migrations`, files shipped inside `chassis-db`) then the service track (`pgmigrations`, `migrations/`), then revokes writes on both tracking tables from `<db>_app`, guarded by `to_regclass`, on every run. Ahead is accepted (exit 0), behind is applied, diverged exits non-zero. The **expected version** of each track is the last file shipped in the image; `/readyz` reads both tables as `<db>_app` and fails while either is behind, or while the database is unreachable (recovering without a restart). Services never migrate on start-up. Source: E06 spec MG-1 to MG-7; design-checkpoint §4.3, §4.7; R-6.
- **D-10:** Migration file rules as E06 MG-4: numbered `.sql`, immutable once released, additive-only within an API major; each in its own transaction with `lock_timeout = '5s'` and a `statement_timeout`; `-- chassis:no-transaction` runs alone; squawk in template CI with `require-concurrent-index-creation`, `require-timeout-settings`, `constraint-missing-not-valid`, `adding-not-nullable-field`; each gate proven red by a failing fixture. Ids default to Postgres 18's `uuidv7()`. Source: C0010 10.6, 10.7; E06 spec MG-4, DB-5.

**Roles, secrets and `pg-init-services`**
- **D-11 (spec OQ-5, adopted in E06 plan):** `scripts/secrets-init` writes a client-computed `SCRAM-SHA-256$…` verifier file `<role>.scram` beside each Postgres password file; `pg-init-services` (a `postgres:18` container, no Node) reads only the verifiers, so no plain password reaches the server log or `pg_stat_activity` (P-15). The generator cannot compute them (committed output, random salt, R-5). Source: E06 spec PG-3, OQ-5; design-checkpoint §4.17 P-15. If Phase 1's `secrets-init` is a shell script, the verifier is computed by a small Node helper it calls (Node is on the host for `pnpm`); the researcher confirms.
- **D-12:** The generator writes `pg/init.sql` (§4.3's SQL per service, `\gexec`, safe to run twice), `pg/hba.d/services.conf` (one line per database and role pair, no `host replication all`), and in `compose.services.yaml` the `pg-init-services` one-shot plus a `<svc>-migrate` one-shot per database service: on `services` only, the 4.12b hardening, the service depending on its completion, and never overriding `postgres`, `openfga` or `pg-init`. CI diffs the committed output (existing `--check`). Source: E06 spec PG-1 to PG-7, CP-1; design-checkpoint §4.3, §4.12, §4.12b.
- **D-13 (DB-4 sum):** The generator fails when the services' `poolMax` values plus a fixed reservation for the base products (Keycloak, OpenFGA, `pg-init`, `monitor`, superuser) reach Postgres's `max_connections`. It reads `max_connections` from the `postgres` command in `compose.base.yaml`; the reservation lives in `platform/generate/platform-services.ts`. If Phase 1 does not set `max_connections`, Phase 3 sets it explicitly in `compose.base.yaml` (default 100 is assumed until then). Source: design-checkpoint §4.3 "No pooler"; E06 spec DB-4.
- **D-14 (P-4, CP-2):** Hash labels keep Phase 2's label name `setpiece.config-hash`, written as literal values in generated files (02-08). In the hand-written `compose.base.yaml` each hashed bind mount's label is `${X_HASH:?use scripts/compose}`, set by `scripts/up` and `scripts/compose`; reloaded directories (`pg/hba.d`, Grafana provisioning) are exempt and listed in a committed file; CI checks every other bind mount carries a label, and a bare `docker compose -f compose.base.yaml config` fails. Source: design-checkpoint §4.17 P-4, §4.6; E06 spec CP-2.

**Aggregates, `ETag` and `If-Match`**
- **D-15 (spec OQ-1):** `trx.change` does **not** enforce C0023 A-6 (commit fails if no event) in Phase 3; Phase 4 turns it on when `trx.publish` exists. Source: E06 plan "Open questions carried". If Phase 4 is reshaped, A-6 must still land with `trx.publish`.
- **D-16 (spec OQ-2):** The data-migration helper (§3.3; C0023 A-7: bump the version and publish) moves to Phase 4, with its event. Source: E06 plan.
- **D-17 (spec OQ-3):** A second aggregate in one transaction needs an explicit option `trx.change(agg, id, version, fn, { reason: string })`; without it the second call fails (AG-4). Source: E06 plan issue 5; C0023 A-5.
- **D-18:** Version check and increment are one SQL statement; the losing concurrent change gets a retryable conflict mapped to 412. Reads send a strong `ETag: "n"`; a change or delete without `If-Match` gets 428, a mismatch 412. A delete takes the next version (AG-3). Problem codes are new published names: `precondition-required` (428), `precondition-failed` (412), `idempotency-key-required` (400), `idempotency-in-progress` (409), `idempotency-key-reused` (422), under Phase 2's D-09 base. Source: E06 spec AG-1 to AG-5; M0023; C0009 9.4. Reversibility: one-way (Problem `type` URIs).

**Idempotency**
- **D-19:** `chassis_idempotency` exactly as design-checkpoint §4.5, in the chassis track, `-- chassis:global`. Scope columns come from `request.caller`: `caller_sub = sub`, `client_id = client_id` (`svc:<name>` for both in a service context), `tenant_id = tenant`; `route` is the declared `METHOD /path/template`, not the raw URL. The request hash is SHA-256 over canonical JSON (sorted keys) of `{ method, route, params, query, body }`. Short read first (replay status, body, `ETag`, `Location`, `Content-Type`; 422 on a different hash); then inside the transaction `set local lock_timeout = '100ms'`, insert, reset (409 on timeout; on `23505` re-read in a new transaction and replay or 422); only 2xx stored; any error rolls back and frees the key; `trx.afterCommit(fn)` runs after commit and before the response. Source: design-checkpoint §4.5; R-13; E06 spec ID-1 to ID-7.

**Template v3, `sample` and checks**
- **D-20:** Template v3 adds `migrations/0001_init.sql` with one aggregate table (`examples`: `tenant_id` leading, `id uuid default uuidv7()`, `version bigint not null`, RLS), and example routes that read with `ETag`, update through `trx.change` with `If-Match`, and create with `idempotent: 'required'`; plus the `kysely-types` CI job (regenerate and `git diff --exit-code`). `sample` moves to v3 by `copier update`. Source: E06 spec TP-1, DB-5; design-checkpoint §3.4.
- **D-21:** `conformance()` gains the tenancy checks (TN-1 to TN-3: global markers read from migration files, keys/RLS/policies read from the migrated database, the committed global list includes `chassis_idempotency`, `chassis_migrations`, `pgmigrations`), the `ETag`/`If-Match` check and the route declaration check, each with a passing and a broken fixture. Source: E06 spec TN-1 to TN-3, AG-5, ID-8; design-checkpoint §4.14.
- **D-22 (success criterion 2):** The through-Kong cross-tenant check needs a row in a second tenant. The host check script inserts it directly (as the Postgres superuser through `scripts/compose exec`) under a fixed test tenant UUID, then reads it through Kong with the `test-dev` user's token (tenant `dev`, 02-27) and expects 404. No change to `deploy/tenants.yaml` or the test realm. Source: S1 "SELECT under RLS (another tenant's row -> 404)"; 02-27 SUMMARY. If Phase 2's test realm gains a second tenant user, the check may use it instead.
- **D-23 (K6-1):** `scripts/k6-check` as the E06 spec writes it: for each service, probe Connect port 8083 by name and by IP from a real `<svc>-migrate` container started with `scripts/compose run`, using the node binary path read from the image's entrypoint, with a positive control against `postgres:5432`. Runs on `harry-msi-server`. Source: E06 spec K6-1; §6 step 1 K-6.
- **D-24 (spec OQ-7):** The exit check is `pnpm --filter sample test:conformance` (Setpiece CI) plus `scripts/k6-check` and the host check script on `harry-msi-server`, with both outputs saved to `03-EXIT-EVIDENCE.md` in this phase folder. Source: E06 plan issue 15.

**Delivery**
- **D-25:** Chassis releases in this phase stay on **0.1.x** (patch changesets), so Phase 7's "chassis 0.2.0 with one package change and one template change" (§6 step 9) stays a clean upgrade proof. Template v3 is tagged the way Phase 2 tagged v1/v2. **Harry to confirm** (reversible: a version number, but published versions cannot be withdrawn).
- **D-26:** As Phase 2 D-14 to D-16: unattended run; Setpiece work on branch `claude/out-196-phase-3` (cut from Phase 2's branch until it merges), titles `feat(03): … (OUT-196)` and the like, one Setpiece PR for OUT-196 at the end; chassis PRs in `Outer-Pale/chassis`, squash-merged when CI is green, `jit:run` before each. Harry-only stops: `harry-msi-server` availability for host runs (no new package grant: `chassis-db` is one of the eight packages D-13 of Phase 2 covers). The project CLAUDE.md title rule is still awaiting Harry (Phase 2 D-16).

### Claude's Discretion
- How the work splits into GSD plans. The E06 plan's 17 reviewed issues (`epics/E06-data-and-tenancy/notes/plan.md`) are the starting point, re-cut for GSD as Phase 2 did.
- The Kysely codegen tool (e.g. `kysely-codegen`) and the node-pg-migrate and squawk versions; the researcher confirms them and the package legitimacy checks.
- Validation of the `Idempotency-Key` header itself (length and character set) and its 400 detail.
- Names of internal files, test fixtures and the committed exempt-mounts and global-tables lists.

### Deferred Ideas (OUT OF SCOPE)
- C0023 A-6 (commit fails without an event) and the data-migration helper: Phase 4, with `trx.publish` (D-15, D-16).
- `trx.grant`, `ctx.revoke` and the revoke's version rules in §4.5: Phase 5.
- Pruning `chassis_idempotency` after 24 h and `db.system`: after the skeleton.
- Rollback proof (deploy N-1 after a migration) and C0010 D-4 expand-then-contract: Phase 7.
- A note on M0004 that the skeleton has no pooler: at milestone close.
- If Phase 1's base files differ from E03's shape: reconcile in the plans that touch them (D-01).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| DATA-01 | Each service has its own database and roles; a role can connect only to its own database (M0004) | Generated `pg/init.sql` (design-checkpoint §4.3 SQL), `pg/hba.d/services.conf` with `include_dir` (PG18 pg_hba doc), SCRAM verifier hand-off (verified algorithm), `pg-init-services` Testcontainers test, hyphen mapping, pool-sum rule, Keycloak default pool 100 finding |
| DATA-02 | A request sees only its own tenant's rows; another tenant's row answers 404 (S1; M0021) | `db.tx` with `set_config('chassis.tenant_id', T, true)`, RLS owner-bypass and default-deny semantics (PG18 docs), non-owner `_app` role, conformance tenancy checks, host through-Kong check (D-22) |
| DATA-03 | Reads return an `ETag`; stale change 412; change without `If-Match` 428 (S2; M0023) | Single-statement `update ... where version = $n returning`, READ COMMITTED re-check behaviour, Problem codes already in `error-handler.ts` CODES table, `ETag` strong form |
| DATA-04 | Retried create with same `Idempotency-Key` replays; running twin 409; changed body 422 (S2; M0023) | `chassis_idempotency` flow (§4.5), `lock_timeout` 100 ms on the unique-key wait, `23505` re-read, hook order in `http.ts`, canonical hash, replay storage caveats |
| DATA-05 | Migrations run in their own container before the service; service not ready while either track is behind (S7; M0028) | node-pg-migrate 9.0.0 runner behaviour read from source (checkOrder, singleTransaction, custom SQL loader), `chassis migrate` CLI seam, readiness as set-containment, Compose `service_completed_successfully` ordering |
</phase_requirements>

## Summary

This phase is mostly established technology (Postgres RLS, `pg`, Kysely, node-pg-migrate, squawk) but eight facts verified this session change how the E06 spec and CONTEXT should be executed. The most important: **node-pg-migrate 9.0.0 cannot mark an `.sql` migration as no-transaction**, so `-- chassis:no-transaction` needs a custom `migrationLoaderStrategies` loader (and a one-statement-per-file rule); **squawk's `require-timeout-settings` is a deprecated alias** that must be satisfied by `set [local] lock_timeout`/`statement_timeout` lines written *in the migration file* (a runner that injects timeouts does not satisfy it), and squawk's default rule set is noisy enough (`prefer-robust-stmts`, `prefer-bigint-over-int`) that a bare `squawk migrations/*.sql` fails the template's own good migration; **Node 26.14 has `crypto.randomUUIDv7()`**, so the `uuid` package is unnecessary; **testcontainers under the chassis pnpm policy needs `allowBuilds` entries** for `ssh2` and `cpu-features` (set to `false`) or install fails with `ERR_PNPM_IGNORED_BUILDS`; and **Keycloak's connection pool defaults to 100**, equal to Postgres's default `max_connections`, so D-13's pool-sum check is only meaningful if the base file caps Keycloak and OpenFGA pools.

The SCRAM approach in D-11 is confirmed: Postgres stores a pre-formed `SCRAM-SHA-256$…` string as is, and a 25-line Node function computes it; I checked it against the RFC 7677 test vector (client proof and server signature both match). It needs no new dependency, so `secrets-init` can call a Node helper (the host already needs Node 26 for `pnpm platform:generate`).

The work splits cleanly into a chassis track (`chassis-db`, `chassis-http`, `chassis-testing`, `chassis-eslint-config`, template v3, release 0.1.4) and a Setpiece track (SCRAM helper, generator, pg-init test, labels). The Setpiece generator side does not need a chassis release; only "`sample` on template v3 plus the catalog bump" does, and that is the single join point before host checks.

**Primary recommendation:** Build `chassis-db` first (pool, `db.tx`, Postgres 18 Testcontainers fixture) because every other chassis plan tests against it; run the generator/SCRAM/pg-init work in parallel in Setpiece; implement `chassis migrate` with node-pg-migrate's programmatic `runner` and a chassis SQL loader; gate everything on Testcontainers in CI, and leave the host for the 404, migrate ordering and K6-1 checks.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Tenant taken from verified token into `ctx` | API / Backend (`chassis-http`) | — | Phase 2 `request.caller.tenant`; `db.tx` never accepts a tenant argument |
| Tenant isolation (RLS policy, `_app` non-owner) | Database / Storage | API / Backend (`db.tx` sets the GUC) | Postgres enforces; the chassis only supplies the setting (M0021) |
| Roles, databases, `pg_hba` allowlist | Database / Storage (init SQL) | Platform generator | Generated from declarations, applied by `pg-init-services` |
| SCRAM verifier computation | Host (`secrets-init`) | — | Random salt, never committed, never in CI (R-5) |
| Migrations | Database one-shot container (`<svc>-migrate`) | `chassis-db` runner | Owner credential held only by migrate (PG-6) |
| Migration readiness | API / Backend (`/readyz`) | Database (tracking tables, `select` as `_app`) | R-6 |
| Version check, `ETag`, `If-Match` | API / Backend (`chassis-http` + `chassis-db` `trx.change`) | Database (single `update ... where version`) | Atomic check lives in SQL; HTTP mapping in `chassis-http` |
| Idempotency | API / Backend (`chassis-http` protocol) | Database (`chassis_idempotency`, same transaction) | Key row must commit with the change |
| Pool-sum check, hash labels, Compose entries | Platform generator (Setpiece) | Hand-written `compose.base.yaml` | Only the generator knows every service |
| Cross-tenant 404 proof | Frontend/gateway path (Kong to `sample`) | Database | Host check through Kong (S1) |

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `pg` | 8.23.1 | Postgres driver | C0010 10.4 decision; verified `ClientConfig` supports `application_name`, `idle_in_transaction_session_timeout`, `statement_timeout`, `lock_timeout`, `connectionTimeoutMillis` [VERIFIED: pg@8.23.1 `lib/connection-parameters.js:119-129`, read in a pnpm install this session] |
| `kysely` | 0.29.9 (0.28.20 is the older line) | Typed SQL builder | C0010 10.5. 0.29 `PostgresDialectConfig` has `pool`, `onCreateConnection`, `onReserveConnection`, `controlClient`, `cursor`; operations accept an `AbortSignal` [VERIFIED: `dist/dialect/postgres/postgres-dialect-config.d.ts`, `util/abort.d.ts`] |
| `node-pg-migrate` | 9.0.0 | SQL migration runner | C0010 10.6. Use the programmatic `runner`, not the CLI [VERIFIED: source read, see Architecture] |
| `kysely-codegen` | 0.20.0 | Generates `db.d.ts` from the migrated database; `--verify` checks the committed file | C0010 10.5 [VERIFIED: README `--verify`, `--exclude-pattern`, `--out-file`] |
| `squawk-cli` | 2.73.0 (2.74.0 is 8 days old) | Migration lint | C0010 10.6 D-5 names 2.73. Binary arrives via `@squawk-cli/linux-x64` optional dep, no install script [VERIFIED: ran it] |
| `testcontainers`, `@testcontainers/postgresql` | 12.2.1 | Real Postgres 18 in tests | C0010 10.8 names 12.2. Engines `>= 22.22` [VERIFIED: npm view] |
| `vitest` | ^5.1.2 (catalog) | Test runner | Already the chassis catalog |
| Node `node:crypto` | built in (26.14.0) | `randomUUIDv7()`, PBKDF2, HMAC, SHA-256 | Replaces the `uuid` package; SCRAM needs no library |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@types/pg` | 8.23.1 | Types for `pg` | `chassis-db` dev dependency |
| `typebox` | ^1.4.7 (catalog) | `DbSettings` schema, route schemas | Config and routes already use it |
| ESLint 10 `no-restricted-imports` / `no-restricted-syntax` | catalog | DB-3 lint (no `pg` import, `new Pool`, `sql.raw` outside `chassis-db`) | `chassis-eslint-config` |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `uuid` package v14.0.3 (C0010 10.7) | `crypto.randomUUIDv7()` | Recommended: Node 26.14.0 prints a valid v7 [VERIFIED: ran `node:crypto` here]; the ADR text "Node core has only v4" is stale. Removes a dependency. Not guaranteed monotonic within a millisecond (secondary source, see Assumptions A5) |
| `git diff --exit-code` for Kysely types (D-20) | `kysely-codegen --verify` | `--verify` is built in and prints no diff; either works, keep `git diff` for the readable output and add `--verify` locally |
| `--exclude` list for squawk | `squawk --reporter json` filtered to the four enforced rules | JSON has `rule_name` per finding [VERIFIED]; filtering is robust to new default rules on a squawk bump |

**Installation:**
```bash
# chassis-db (runtime)
pnpm --filter @outer-pale/chassis-db add pg@8.23.1 kysely@0.29.9 node-pg-migrate@9.0.0
# chassis-db / chassis-testing (dev)
pnpm --filter @outer-pale/chassis-db add -D @types/pg@8.23.1 testcontainers@12.2.1 @testcontainers/postgresql@12.2.1
# template CI and Setpiece generator tests
pnpm add -D kysely-codegen@0.20.0 squawk-cli@2.73.0
```

Add to **both** repositories' `pnpm-workspace.yaml` (verified: without these, `pnpm install` fails with `ERR_PNPM_IGNORED_BUILDS: cpu-features@0.0.10, protobufjs@7.6.6, ssh2@1.17.0`; with them it passes "supply-chain policies"):
```yaml
allowBuilds:
  protobufjs: true      # already present
  ssh2: false           # optional native crypto; testcontainers falls back
  cpu-features: false   # optional native accelerator
```

**Version verification** (`npm view`, 2026-12-01): kysely 0.29.9 (2026-11-12), kysely-codegen 0.20.0 (2026-02-16), node-pg-migrate 9.0.0, pg 8.23.1 (2026-09-30), @types/pg 8.23.1, squawk-cli 2.74.0 latest (2026-11-23; 2.73.0 on 2026-11-15), testcontainers 12.2.2 latest (2026-11-19; 12.2.1 on 2026-10-13), uuid 14.0.3. All installed together under chassis' pnpm 12.25.1 with `minimumReleaseAge: 4320`, `trustPolicy: no-downgrade`, `strictDepBuilds: true` in a scratch directory [VERIFIED: ran].

## Package Legitimacy Audit

Run with `gsd-tools query package-legitimacy check --ecosystem npm ...` this session.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| pg | npm | years | 96.9M/wk | github.com/brianc/node-postgres | OK | Approved |
| @types/pg | npm | years | 95.1M/wk | DefinitelyTyped | OK | Approved |
| node-pg-migrate | npm | years | 1.34M/wk | github.com/salsita/node-pg-migrate | OK | Approved |
| kysely-codegen | npm | years | 2.53M/wk | github.com/RobinBlomberg/kysely-codegen | OK | Approved |
| uuid | npm | years | n/a | github.com/uuidjs/uuid | OK | Not needed (see Alternatives); do not add |
| kysely | npm | years | 29.98M/wk | github.com/kysely-org/kysely | SUS (`too-new`: version 0.29.9 is 19 days old) | Flagged. The package is long-established; the flag is version recency. Repo URL matches the expected org. Auto-resolved as in Phase 2 D-14: pin 0.29.9 |
| squawk-cli | npm | years | 2.03M/wk | github.com/sbdchd/squawk (`git+ssh://git@github.com/sbdchd/squawk.git`) | SUS (`too-new`: 2.74.0 is 8 days old) | Flagged. Pin **2.73.0** (16 days; the version I ran). No postinstall; platform binaries are optional deps `@squawk-cli/*` |
| testcontainers / @testcontainers/postgresql | npm | years | n/a | github.com/testcontainers/testcontainers-node | SUS (`too-new`: 12.2.2 is 12 days old) | Flagged. Pin **12.2.1** (Oct 13). Transitive install scripts `ssh2`, `cpu-features` denied via `allowBuilds: false` |

**Packages removed due to SLOP verdict:** none
**Packages flagged SUS:** kysely, squawk-cli, testcontainers, @testcontainers/postgresql. All four are well-known packages flagged only for recent versions. Each is tagged `[ASSUMED]` as a *name* until the planner confirms the repository URL in the plan's checkpoint, which Phase 2's pattern auto-resolves (`npm view` repository field, recorded in the SUMMARY) under Harry's unattended ruling. No postinstall scripts on any direct dependency (`postinstall: null` in the seam output).

## Architecture Patterns

### System Architecture Diagram

```
 deploy-time (host)                          build-time (chassis CI)               request-time (service)
 ------------------                          -----------------------               ----------------------
 contracts/<svc>/declarations.json                                                  Kong -> sample (token verified,
   |  (database: {poolMax}, secrets:[db-password])                                    request.caller.tenant)
   v                                                                                          |
 scripts/secrets-init --(Node helper)--> secrets/<db>_{owner,app,cdc} + <role>.scram          v
   |                                                                          chassis-http hook order (onRequest ->
   v                                                                            preHandler):
 pnpm platform:generate --> pg/init.sql, pg/hba.d/services.conf,                 1 validate 2 Idempotency-Key
   compose.services.yaml (pg-init-services, <svc>-migrate, pool-sum check)       3 short read -> replay/422
   |                                                                                          |
   v                                                                                          v
 scripts/up: postgres (base) -> pg-init-services (psql, \gexec,              db.tx(request, fn)  [chassis-db]
   reads only .scram) -> pg_reload_conf()                                      BEGIN; set_config(tenant,true);
   |                                                                            set_config(statement_timeout,true);
   v                                                                            [lock_timeout 100ms; insert key row]
 <svc>-migrate (as <db>_owner, same image):                                     trx.change(agg,id,version) one UPDATE
   chassis track (chassis_migrations) -> service track (pgmigrations)           ... response built inside callback
   -> revoke writes on both tables from <db>_app                                store 2xx under key; COMMIT; afterCommit
   |  exit 0                                                                                  |
   v                                                                                          v
 <svc> starts (depends_on service_completed_successfully);            /readyz: select name from chassis_migrations,
   connects as <db>_app (RLS applies; not owner)                        pgmigrations (as _app); not ready if behind
```

### Recommended Project Structure

```
chassis/packages/chassis-db/
├── src/
│   ├── index.ts            # db, DbSettings, dbName(), defineAggregate
│   ├── pool.ts             # pg.Pool + Kysely; pool.on('error')
│   ├── tx.ts               # db.tx, trx.change, trx.afterCommit, tenant/timeout GUCs
│   ├── migrate/
│   │   ├── run.ts          # two tracks, revokes, exit codes
│   │   ├── sql-loader.ts   # chassis MigrationLoader for .sql
│   │   └── ready.ts        # expected-vs-run names (set containment)
│   └── chassis-migrations/ # 0001_idempotency.sql (shipped in the package, files: ["dist","migrations"])
├── test/ (db-tx, pool, migrate, readiness, change .test.ts, Testcontainers)
chassis/packages/chassis-http/src/ etag.ts, idempotency.ts (protocol), routes.ts (3-value idempotent)
chassis/packages/chassis-testing/src/ postgres.ts (lazy dynamic import of testcontainers), conformance tenancy
chassis/packages/chassis-eslint-config/index.js + test/no-raw-db.test.ts
chassis/template/services/{{name}}/migrations/0001_init.sql, src/db.ts, src/routes/examples.ts, test/*, .squawk.toml
set-piece-project/platform/generate/{pg.ts, compose.ts, platform-services.ts}, schema/declarations.v1.json
set-piece-project/scripts/{secrets-init (Phase 1), scram.mjs, k6-check, data-check}
set-piece-project/pg/{init.sql, hba.d/services.conf}   # generated, committed
```

### Pattern 1: `db.tx` sets tenant and timeout for one transaction

**What:** one transaction per request unit of work; settings are transaction-local so a pooled connection never carries a tenant to the next user.
**When to use:** every query. Lint (DB-3) removes every other path.
```typescript
// Source: PG18 docs (set_config is_local=true; SET LOCAL) https://www.postgresql.org/docs/18/functions-admin.html
// kysely 0.29 API: dist/kysely.d.ts TransactionBuilder.execute
import { sql } from "kysely";
export async function tx<T>(ctx: TxContext, fn: (trx: Transaction<DB>) => Promise<T>): Promise<T> {
  const tenant = ctx.caller?.tenant;
  if (typeof tenant !== "string" || tenant === "") throw new Error("db.tx: no tenant"); // before taking a connection (DB-2)
  const ms = Math.max(1, Math.floor(ctx.remainingMs()));
  return kysely.transaction().execute(async (trx) => {
    await sql`select set_config('chassis.tenant_id', ${tenant}, true), set_config('statement_timeout', ${String(ms)}, true)`.execute(trx);
    return fn(trx);
  });
}
```

### Pattern 2: node-pg-migrate through its programmatic runner with a chassis SQL loader

**What:** run each track with `runner({ migrationsTable, dir, direction: "up", singleTransaction: false, checkOrder: true, advisoryLockMode: "wait", migrationLoaderStrategies: [{ extensions: [".sql"], loader }], dbClient })`.
**Facts from source** (`node-pg-migrate@9.0.0` `dist/bundle/index.js`; lines cited):
- `runner` does not apply the documented `singleTransaction` default (`@default true` in the d.ts); it uses `options.singleTransaction` as passed (3587). Set `false` explicitly. With `false`, each migration runs as `BEGIN; <sql>; INSERT INTO "<table>"…; COMMIT;`, each step a separate `db.query` (2657-2666).
- `checkOrder(runNames, migrations)` compares only the first `min(len)` names (3534-3541). So a database **ahead** (more rows than files, common prefix equal) passes and "No migrations to run!" (3584); a **diverged** history throws `Not run migration X is preceding already run migration Y`; **behind** applies the missing files. This is exactly MG-3 with no extra code.
- `.sql` files run through `pgm.sql(upSql)` only; `noTransaction()` exists on the builder (2515) but no SQL file can call it. Hence `-- chassis:no-transaction` needs a custom loader returning `{ id, filePaths, actions: { up: (pgm) => { pgm.noTransaction(); pgm.sql(prefix + body) }, down: false } }` per file.
- `pgm.sql(text)` with no mapping does not rewrite `{…}` in your SQL (276-281).
- A multi-statement string is one simple-query `db.query`, executed in one implicit transaction, so `create index concurrently` fails inside it. A no-transaction file must hold **one statement** (enforce in the loader and in the template gate).
- The migration table is created by the runner as the connected role (`<db>_owner`) (3486-3501); default privileges then grant `<db>_app` DML on it, which is why the revoke step exists.

### Pattern 3: SCRAM verifier written once by `secrets-init`

```javascript
// Source: PG18 pg_authid rolpassword format https://www.postgresql.org/docs/18/catalog-pg-authid.html ;
// derivation RFC 5802/7677. Verified here against the RFC 7677 vector (ClientProof and ServerSignature both matched).
import { pbkdf2Sync, createHmac, createHash, randomBytes } from "node:crypto";
const hmac = (k, d) => createHmac("sha256", k).update(d).digest();
export function scramVerifier(password, salt = randomBytes(16), iterations = 4096) {
  const salted = pbkdf2Sync(password.normalize("NFKC"), salt, iterations, 32, "sha256");
  const storedKey = createHash("sha256").update(hmac(salted, "Client Key")).digest();
  const serverKey = hmac(salted, "Server Key");
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}`;
}
```
Postgres stores a pre-formed SCRAM string as is, regardless of `password_encryption` [CITED: postgresql.org/docs/18/sql-createrole.html]. Passwords are alphanumeric (E03 B-2), so SASLprep is the identity. 4096 is the usual default iteration count (`scram_iterations`) [ASSUMED from memory; the docs page I fetched did not state it; any positive count is valid]. Write the `.scram` file with no trailing newline, mode 0444 like the other secrets (checkpoint §4.12b).

In `pg-init-services` (psql, `postgres:18` image):
```sql
\set owner_scram `cat /run/secrets/sample_owner.scram`
select format('alter role %I password %L', 'sample_owner', :'owner_scram') \gexec
```
`log_statement='all'` would log the verifier, never the password. The verifier is what Postgres stores in `pg_authid` anyway; document that it is crackable offline only with effort and equals what a catalog read would give.

### Pattern 4: Idempotent write path across packages (recommendation; this seam is the plan-time design decision)

- `chassis-http` owns the protocol: parse and validate `Idempotency-Key` (recommend `^[A-Za-z0-9_-]{16,128}$`, 400 `idempotency-key-required` when missing and required, 400 `bad-request` style when malformed), canonical hash, replay writer, 409/422 mapping. It runs in `preHandler` (after schema validation so `params/query/body` are final, after the token hook, after `installDeadline`), per the existing order in `http.ts` (`onRequest` token hook then `installDeadline`).
- `chassis-db` owns storage: `readKey(scope)` (short read, a plain pooled read of a global table), and inside `db.tx` the `set local lock_timeout='100ms'` insert and restore.
- The two meet through a **structural interface** declared in `chassis-http` (`TransactionRunner`), implemented by `chassis-db`, passed as `http({ …, db })`. Do not `import "@outer-pale/chassis-db"` at runtime from `chassis-http`: with an optional peer that import throws in `edge-auth`. Type-only imports are fine. This satisfies D-04 and keeps `edge-auth` free of `pg`.
- Make the in-transaction part a **single `db.tx` per idempotent request** (a second `db.tx(request, …)` on the same request throws). `db.tx` consults a well-known symbol on the request (`Symbol.for("chassis.tx.hooks")`) set by the `preHandler`: `before(trx)` (lock_timeout, insert, restore) and `after(trx, result)` (store 2xx response, with `reply.statusCode` and `ETag`/`Location`/`Content-Type`). A symbol protocol avoids a package cycle.
- Restore `lock_timeout` by reading `current_setting('lock_timeout')` before the `set_config(..., true)` and writing it back after the insert, instead of hard-coding `'5s'`.
- A lock timeout surfaces as SQLSTATE `55P03`; a duplicate as `23505`. After either, the transaction is aborted: roll back and retry only the `23505` path in a *new* transaction.
- Stored `response_body jsonb` replays semantically equal JSON, not byte-identical (key order and number formatting are normalised by jsonb). State this in the API docs; clients that compare bytes will see differences.

### Pattern 5: Tenant policy and tracking tables

Template migration (passes squawk with the settings below; verified):
```sql
-- migrations/0001_init.sql  (runs inside the runner's own BEGIN/COMMIT)
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table examples (
  tenant_id text not null,
  id uuid not null default uuidv7(),
  version bigint not null default 1,
  name text not null,
  primary key (tenant_id, id)
);
alter table examples enable row level security;
create policy tenant_isolation on examples
  using (tenant_id = current_setting('chassis.tenant_id'))
  with check (tenant_id = current_setting('chassis.tenant_id'));
```
`uuidv7()` is built in to Postgres 18 [VERIFIED: postgresql.org/docs/18/functions-uuid.html, `uuidv7 ( [ shift interval ] ) → uuid`]. `current_setting` without `missing_ok` raises an error on a never-set parameter, which is the intended loud failure on a fresh connection; on a reused connection it returns `''` and the policy matches no rows [CITED: functions-admin page; the `''` after-reuse behaviour is [ASSUMED], proven by `db-tx.test.ts`].

### Anti-Patterns to Avoid

- **Importing `@outer-pale/chassis-db` from `chassis-http` at runtime.** Breaks `edge-auth`; use a structural interface or type-only import.
- **A catch-all `host all all ... scram-sha-256` in the base `pg_hba.conf` above `include_dir`.** `pg_hba` is first-match; the per-service lines would never be consulted. `include_dir` takes `*.conf` files not starting with `.`, in C-locale file-name order [CITED: postgresql.org/docs/18/auth-pg-hba-conf.html].
- **Git-ignoring `pg/hba.d/*.conf`.** E03 spec line 288 says its spike file is "git-ignored there". `services.conf` is generated and committed (CI diff). Only the spike file name may be ignored.
- **Trusting FORCE-less RLS for the owner.** The table owner bypasses RLS unless `FORCE ROW LEVEL SECURITY` [CITED: ddl-rowsecurity]. Safe here because `_owner` is used only by migrate and `_app` is never the owner (TN-2). Do not run the service as `_owner`.
- **Relying on RLS for uniqueness or FK checks.** Referential and unique checks bypass RLS [CITED: ddl-rowsecurity]. Keeping `tenant_id` leading every key and composite FK keeps this safe.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Ahead/behind/diverged migration detection | A history comparer | `node-pg-migrate` `runner` with `checkOrder` | Source shows the exact semantics MG-3 needs |
| Migration locking | Own advisory lock | runner's `pg_advisory_lock` (`advisoryLockMode: "wait"`) | Built in (3474-3484) |
| Typed table definitions | Hand-written interfaces | `kysely-codegen` (`--verify`) | Drift check built in |
| UUID v7 in app code | Own generator or `uuid` dependency | `crypto.randomUUIDv7()` (Node 26.14) | Built in |
| SCRAM-SHA-256 verifier | A SCRAM library | the 10-line function above | Algorithm is fixed by RFC; verified against the RFC vector |
| Postgres in tests | PGlite or mocks | Testcontainers `postgres:18` | C0010 10.8: RLS for non-owner roles unverified in PGlite |
| Migration lint | Regex checks | squawk, filtered to the four rules | Parser based |
| JWT or request tenancy | Custom parsing | Phase 2 `request.caller` | Already verified |

**Key insight:** every hand-rolled alternative here moves a safety property out of Postgres or a mature tool and into code that must be re-proven; each one in the list has a built-in or one-function equivalent that was verified this session.

## Runtime State Inventory

Not a rename or migration phase. **Omitted.** One adjacent note: `sample` currently has `idempotent: true` on its GET route (`services/sample/src/routes/example.ts:10`), and `contracts/sample/declarations.json` records `chassisVersion: "0.1.0"`; both are regenerated by the plan that bumps the catalog to 0.1.4.

## Common Pitfalls

### Pitfall 1: squawk fails the template's own good migration
**What goes wrong:** `squawk 0001_init.sql` exits 1 on `prefer-robust-stmts` (wants `if not exists` and an explicit transaction) and `prefer-bigint-over-int`, even for a correct file [VERIFIED: ran squawk 2.73.0].
**Why:** the default rule set is wider than the four rules D-10 names; `prefer-robust-stmts` contradicts the runner's own `BEGIN/COMMIT`.
**How to avoid:** CI runs `squawk --reporter json` and fails only on findings whose `rule_name` is one of `require-concurrent-index-creation`, `require-lock-timeout`, `require-statement-timeout` (the split of `require-timeout-settings`, which "still works as an alias"), `constraint-missing-not-valid`, `adding-not-nullable-field`. Lint transactional files with `--assume-in-transaction` (so indexes on tables created in the same file are exempt) and no-transaction files without it.
**Warning signs:** a green local run but a red CI on a template bump.

### Pitfall 2: Runner-injected timeouts do not satisfy squawk
**What goes wrong:** the rule wants `set lock_timeout` / `set statement_timeout` in the file. `set local …` and plain `set …` pass; `select set_config('lock_timeout','5s',true)` does **not** [VERIFIED: ran four variants].
**How to avoid:** template migrations start with the two `set local` lines (above). The runner also prepends `set local lock_timeout = '5s'; set local statement_timeout = '<n>'` to every transactional migration, so a file that omits them is still bounded at run time (MG-4 test reads `current_setting`). A no-transaction file uses plain `set` and resets after.

### Pitfall 3: `pool.on('error')` missing
**What goes wrong:** when Postgres restarts or a backend is terminated, an idle pooled client emits `error`; with no listener "node will emit an uncaught error and potentially crash your node process" [CITED: node-postgres.com/apis/pool]. MG-6 ("readiness recovers without a restart") then fails in the worst way.
**How to avoid:** `pool.on("error", log)` in `pool.ts`; set `connectionTimeoutMillis` explicitly (default 0 means no timeout); readiness issues a bounded `select 1`-class query with its own short timeout.

### Pitfall 4: Keycloak's pool can eat all of Postgres
**What goes wrong:** Keycloak's `db-pool-max-size` defaults to 100 [CITED: keycloak.org/server/all-config]; Postgres's default `max_connections` is 100 [ASSUMED from PG docs, not re-fetched]. D-13's "fixed reservation" is then fiction.
**How to avoid:** the plan that touches `compose.base.yaml` sets `KC_DB_POOL_MAX_SIZE`, OpenFGA's max-open-connections, and `max_connections` explicitly, and `platform-services.ts` holds the same numbers as constants with a test that diffs them against the base file. OpenFGA's default was not found in docs (the page fetched did not list it): [ASSUMED] 30.

### Pitfall 5: Hyphenated service names
`-` to `_` mapping must exist in one function (`dbName`) used by `chassis-db`, `chassis migrate`, the generator and `secrets-init`. Quote identifiers with `%I`/`format` in SQL. Test with `sample-peer` (PG-2).

### Pitfall 6: `ssh2` and `cpu-features` build scripts
Covered in Installation; the CI "unlisted install script is refused" check in `ci.yml` stays valid because the two packages are listed (as `false`).

### Pitfall 7: Fixed version group
`.changeset/config.json` fixes all eight packages to one version, so any change bumps all to 0.1.4; the catalog in Setpiece (`pnpm-workspace.yaml`) names 0.1.3 for five packages and must move together. `chassis-db` has no `test` script yet, and `chassis-eslint-config` has no tests; add `"test": "tsc -p tsconfig.json && vitest run"` as `chassis-http` does, or root `pnpm test` (`pnpm -r --if-present test`) will silently skip them.

### Pitfall 8: `RouteDeclaration.idempotent` type change breaks callers
`routeMeta()` (`chassis-http/src/routes.ts:88`) copies `r.idempotent` into `RouteMeta`, whose type is the declarations boolean. Map `'required'|'optional'` to `true` and `'none'` to `false` there. `sample`'s route (`idempotent: true`) and Phase 2's `edge-auth` routes break at the type level when the catalog moves to 0.1.4; do the catalog bump, `sample` v3 and `edge-auth` `'none'` in one Setpiece plan.

### Pitfall 9: `psql` verifier line and `\c`
`\set var \`cat file\`` strips one trailing newline; keep the `.scram` file newline-free anyway. After `\c <db>` psql reuses the password for the same user and host [ASSUMED]; if `pg-init-services` is run through a differently-authenticated path, add `PGPASSFILE`.

### Pitfall 10: Superuser access for the D-22 host check
The base `pg_hba.conf` per E03 C-3 holds `host all postgres samenet scram-sha-256` and no `local` line is mentioned. `scripts/compose exec postgres psql -U postgres` over the socket may then fail. Use `-h 127.0.0.1` or the container's own address (matches `samenet`) with `PGPASSWORD` read from the secret file [ASSUMED; check Phase 1's actual file].

### Pitfall 11: Tracking-table privileges between runs
After a failed second track the revoke does not run, leaving `<db>_app` with DML on `chassis_migrations`/`pgmigrations`. The service does not start (it depends on completion), and the next good run revokes. Accept; document.

## Code Examples

### Single-statement version check (AG-2)

```typescript
// Source: design-checkpoint 4.5/C0023 23.1 A-2; READ COMMITTED re-evaluates the WHERE after the other
// writer commits, so the loser matches zero rows. Under REPEATABLE READ expect SQLSTATE 40001: map both to 412.
const r = await sql<{ version: string }>`
  update ${sql.table(table)} set version = version + 1, ${set}
  where tenant_id = current_setting('chassis.tenant_id') and id = ${id} and version = ${n}
  returning version`.execute(trx);
if (r.rows.length === 0) {
  const exists = await sql`select 1 from ${sql.table(table)} where id = ${id}`.execute(trx); // RLS-filtered
  throw exists.rows.length === 0 ? notFound() : versionConflict(); // 404 vs retryable 412
}
```

### `ETag` and `If-Match` mapping (AG-5)

`reply.header("etag", `"${version}"`)`; `If-Match` must equal `"n"` (strong); a missing header on PATCH/PUT/DELETE gives 428 `precondition-required`; a weak validator (`W/"n"`) or any other value gives 412 `precondition-failed`. `error-handler.ts` `CODES` already maps 412 to `precondition-failed`, 428 to `precondition-required`, 409 to `conflict`, 422 to `unprocessable` as fallbacks; D-18's `idempotency-*` codes are thrown as `ProblemException(problem("idempotency-key-reused", 422))`.

### Chassis migrate loader sketch

```typescript
// Source: node-pg-migrate@9.0.0 dist/bundle/index.d.ts (MigrationLoader, MigrationUnit) and src/sqlMigration
const loader: MigrationLoader = async (paths) =>
  Promise.all(paths.map(async (path) => {
    const text = await readFile(path, "utf8");
    const noTx = /^\s*--\s*chassis:no-transaction\b/m.test(text);
    if (noTx && statementCount(text) !== 1) throw new Error(`${path}: a no-transaction file holds exactly one statement`);
    return { id: path, filePaths: [path], actions: {
      up: (pgm) => { if (noTx) pgm.noTransaction(); else pgm.sql("set local lock_timeout = '5s'; set local statement_timeout = '60s';"); pgm.sql(text); },
      down: false } };
  }));
```
The `statement_timeout` value and a `statementCount` that strips comments and string literals are plan-time details (use a conservative tokenizer or require the marker file to contain no `;` except the last).

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `uuid` package v7 (C0010 10.7) | `crypto.randomUUIDv7()` | Node 24.16.0 per secondary sources; present in 26.14.0 (ran it) | Drop the dependency |
| squawk `require-timeout-settings` | split into `require-lock-timeout` and `require-statement-timeout` (alias kept) | squawk 2.x, before 2.73 | Use the new names in CI filters |
| node-pg-migrate CLI | programmatic `runner` + `migrationLoaderStrategies` | v9 | Needed for `-- chassis:no-transaction` |
| Kysely 0.28 | 0.29 (abortable operations, `onReserveConnection`) | 2026 | Write against 0.29 types; `kysely-codegen` accepts `>=0.27 <1.0` |

**Deprecated/outdated:** the CloudNativePG, Pooler and Kubernetes Job wording in chassis ADR 0010 (superseded by the checkpoint). ADR 10.7's "Node core has only v4" is stale.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Phase 1 delivers `compose.base.yaml`, `pg/hba.d/`, `scripts/secrets-init`, `scripts/up`, `scripts/compose` as E03 specifies; none exist in the repo today (`ls` of `pg`, `scripts` showed only the ADR scripts) | Summary, Plan shape | Plans touching base files must reconcile (D-01); S-A, S-E and S-G slip, generator work is unaffected |
| A2 | Secret file names are `<db>_owner`, `<db>_app`, `<db>_cdc` and `<role>.scram` in `./secrets` | Pattern 3, generator | Rename in `secrets-init` and generator only; low |
| A3 | Testcontainers 12.2.1 works on Node 26 with `ssh2` and `cpu-features` disabled | Standard Stack | Chassis CI red on first push; fallback: allow the two builds (reviewed) |
| A4 | A Postgres session whose `chassis.tenant_id` was set locally returns `''` afterwards, so policy matches nothing | Pattern 5 | `db-tx.test.ts` fails; policy still never leaks (error or empty) |
| A5 | `crypto.randomUUIDv7()` need not be strictly monotonic here | Alternatives | Ids still unique; ordering only approximate |
| A6 | `lock_timeout` applies to waiting on another transaction's uncommitted unique key, raising `55P03` | Pattern 4 | ID-4 test fails; fall back to `insert ... on conflict do nothing returning` plus status read |
| A7 | OpenFGA's default max open connections is 30 and Postgres's default `max_connections` is 100 | Pitfall 4 | Reservation constant wrong; fixed by setting both explicitly |
| A8 | `psql \c` reuses the password; `samenet` matches in-container addresses | Pitfalls 9, 10 | `pg-init-services` or host check cannot authenticate; use `PGPASSFILE` or `-h` |
| A9 | `pg_hba` relative `include_dir 'hba.d'` resolves against the directory of the including file (the docs page does not state it) | Anti-patterns | Phase 1 mount layout must put `hba.d` beside `pg_hba.conf`; spike checks `pg_hba_file_rules` |
| A10 | SCRAM default iteration count 4096 | Pattern 3 | None functionally; any count is accepted |
| A11 | Setpiece CI will gain a Docker-capable job (ubuntu-latest) | Validation | Current `ci.yml` has only `adr-check`; Phase 2 adds more |
| A12 | The `chassis` CLI can load `@outer-pale/chassis-db` the way `loadExporter` loads `chassis-http` (`createRequire(...).resolve`) | Plan shape | Alternative: ship a second bin in `chassis-db` |
| A13 | `idempotency` Problem codes and header validation (`^[A-Za-z0-9_-]{16,128}$`) are acceptable to Harry (CONTEXT lists header validation as discretion) | Pattern 4 | Rename in one place before release; Problem URIs are one-way once published |

## Open Questions

1. **How does `chassis migrate` get its settings?**
   - Known: it needs `<db>` from the service name, host/port, the `db-password` secret at `/run/secrets/chassis/db-password` (D-06), and runs as `_owner`.
   - Unclear: whether it loads the service's whole `config.yaml` through `loadConfig` (validates all settings) or a minimal `DbSettings`-only schema.
   - Recommendation: export `DbSettings` (TypeBox) from `chassis-db`; `chassis migrate` captures the definition (as `declarations export` does) for the name, then loads only `db` settings from env/file; role = `<db>_owner` selected by a `--role owner` flag defaulting to owner in the migrate container.
2. **Timeout for migrations.** `statement_timeout` default in the runner prefix and in template files. Recommendation: 60 s for the runner prefix, 30 s in the template file (the file's `set local` runs after and wins).
3. **Tracking-table revoke on failure.** See Pitfall 11. Recommendation: accept.
4. **FORCE RLS.** Not in the spec. Recommendation: do not add; TN-2 checks the role instead. Revisit if a future service connects as owner.
5. **Template tests need Postgres.** `template-check.yml` builds a scratch workspace; its DB tests need Docker or a `services: postgres:18` container. Recommendation: Testcontainers, same as packages (ubuntu-latest has Docker).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | all | yes (cloud) | 26.14.0 | — |
| pnpm | all | yes | 12.25.1 | — |
| Docker daemon | Testcontainers, Compose | **no** in the cloud session (client 29.9.3 only; per CLAUDE.md no daemon) | — | Chassis CI and Setpiece CI (GitHub Actions) for Testcontainers; `harry-msi-server` for Compose |
| `psql` client | local SQL snippets | yes | 16 | — |
| Postgres server | local DB checks | no | — | Testcontainers in CI |
| read:packages token | install chassis 0.1.3/0.1.4 in the cloud session | no | — | Setpiece CI uses `GITHUB_TOKEN` (Phase 2 SVC-04) |
| git tags | chassis release | cannot create here | — | Chassis `publish.yml` publishes on push to `main` for versions not yet on the registry (no tag in that workflow); tag-dependent steps wait for Harry |
| `harry-msi-server` | K6-1, through-Kong 404, migrate ordering | assumed available per Phase 2 D-13 | — | Gate: list as pending in `03-EXIT-EVIDENCE.md` |

**Missing with no fallback:** none blocks authoring. Host evidence cannot be produced in this session.
**Missing with fallback:** all Docker-dependent checks, via CI.

## Validation Architecture

> `workflow.nyquist_validation` is `true` in `.planning/config.json`.

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest ^5.1.2 (chassis catalog); Testcontainers 12.2.1 with `postgres:18` |
| Config file | chassis root `vitest.config.ts` (projects `packages/*`); Setpiece per package. Wave 0 adds `test` scripts to `chassis-db`, `chassis-eslint-config` |
| Quick run command | `pnpm --filter @outer-pale/chassis-db test` (chassis); `pnpm --dir platform/generate test` (Setpiece, no containers) |
| Full suite command | `pnpm -r test && pnpm platform:generate --check` in each repo, in CI |

Where checks run: **C** chassis CI, **S** Setpiece CI, **H** `harry-msi-server`.

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | Where | File Exists? |
|--------|----------|-----------|-------------------|-------|--------------|
| DATA-01 | Roles, own DB, hba allowlist, hyphen names, SCRAM, idempotent init | integration + snapshot | `pnpm --dir platform/generate test -- pg` (snapshots); `… -- pg-init` (Testcontainers runs `pg/init.sql` twice, `has_database_privilege`, connect-as tests) | S | no, Wave 0 |
| DATA-01 | Pool settings, `application_name`, tenant GUC reset | integration | `pnpm --filter @outer-pale/chassis-db test -- pool db-tx` | C | no, Wave 0 |
| DATA-01 | K-6 from a real migrate container | host | `scripts/k6-check` | H | no |
| DATA-02 | Tenancy conformance (keys, RLS, policy, non-owner, forgetful query) | integration | `pnpm --filter @outer-pale/chassis-testing test -- conformance-tenancy`; `pnpm --filter sample test:conformance` | C, S | no |
| DATA-02 | Another tenant's row via Kong gives 404 | host | `scripts/data-check tenant` (inserts second-tenant row as superuser, reads with `test-dev` token) | H | no |
| DATA-03 | 412 on stale version, 428 without `If-Match`, concurrent change one winner | integration | `… chassis-db test -- change`; `… chassis-http test -- etag`; `pnpm --filter sample test -- examples` | C, S | no |
| DATA-03 | Same, through Kong | host | `scripts/data-check etag` | H | no |
| DATA-04 | Replay, 422, 409, 400, per-caller scope, afterCommit order | integration | `… chassis-http test -- idempotency-read idempotency-write` (barrier handler for 409) | C | no |
| DATA-04 | Same through Kong | host | `scripts/data-check idempotency` | H | no |
| DATA-05 | Two tracks, revokes, ahead/diverged/behind, no-transaction file, timeouts | integration | `… chassis-db test -- migrate` | C | no |
| DATA-05 | `/readyz` fails per track behind, DB down then up, no migrate on start | integration | `… chassis-db test -- readiness` (pause/unpause container) | C | no |
| DATA-05 | `<svc>-migrate` completes before the service; `service_completed_successfully`; hardening; not on `data` | snapshot + CI | `pnpm --dir platform/generate test -- compose-services`; `docker compose config` job | S | no |
| DATA-05 | Not ready on host when a track is behind | host | `scripts/data-check readiness` (delete last tracking row as superuser, run `node health.js`, expect non-zero) | H | no |
| (DB-3) | No `pg`/`new Pool`/`sql.raw` outside chassis-db | lint fixtures | `pnpm --filter @outer-pale/chassis-eslint-config test` | C | no |
| (MG-4) | squawk four-rule gates, released-file gate, additive-only gate, each red on a bad fixture | CI | template-check job fixtures `migrations-gates.test.ts` | C | no |
| (CP-2) | Hash labels, bare `docker compose -f compose.base.yaml config` exits non-zero | CI | `test/hash-labels.test.ts` + `docker compose config` | S | no |

### Sampling Rate
- **Per task commit:** the owning package's quick test (no container where possible).
- **Per wave merge:** `pnpm -r test` in the changed repo plus touched CI jobs; Testcontainers suites run only in CI.
- **Phase gate:** both repos green, host outputs saved to `03-EXIT-EVIDENCE.md` (D-24) or listed pending.

### Wave 0 Gaps
- [ ] `chassis-db` `test` script, `vitest` config, `postgres.ts` fixture in `chassis-testing` (container, `<db>_owner` and `<db>_app` per §4.3 SQL, template database snapshot)
- [ ] `chassis-eslint-config` test harness using the ESLint API on fixture files
- [ ] `allowBuilds` lines in both `pnpm-workspace.yaml` files
- [ ] Docker-capable job in Setpiece CI (`pg-init`, sample conformance)
- [ ] `.squawk.toml` or the JSON-filter wrapper, and failing fixtures for each gate

## Security Domain

> `security_enforcement` is on, `security_asvs_level` 1, `security_block_on` high.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | partly | Database logins use SCRAM-SHA-256 (verifier, `scram-sha-256` in `pg_hba`); person authentication is Phase 2 |
| V3 Session Management | no | Stateless services; idempotency rows are not sessions |
| V4 Access Control | **yes** | RLS with a non-owner, non-`BYPASSRLS` role; `db.tx` is the only query path (lint); `pg_hba` allowlist; connect revoked from `PUBLIC` |
| V5 Input Validation | **yes** | TypeBox schemas (existing); `Idempotency-Key` and `If-Match` parsed strictly; Kysely parameters, `sql.raw` banned |
| V6 Cryptography | yes | Node `node:crypto` for PBKDF2, HMAC, SHA-256 and `randomUUIDv7`; no custom primitives beyond the RFC 5802 composition checked against RFC 7677 |
| V7 Error handling and logging | yes | Problem responses carry no detail on 500 (existing); the service role never sees plain passwords in logs; 409/412/422/428 are stable codes |
| V8 Data protection | yes | Secrets as files only (`/run/secrets/chassis/db-password`), 0444 on a 0700 directory; `chassis_idempotency` stores response bodies (PII possible) |
| V9 Communications | note | Postgres traffic on the Docker `services` network is not TLS; ASVS L1 would expect TLS for sensitive data in transit. Recorded as an accepted skeleton risk [ASSUMED: no ADR found that states it for the DB hop]; Phase 6/7 or Harry decides |
| V14 Configuration | yes | Pinned images by digest; `allowBuilds` reviewed; migrate and `pg-init-services` hardened per §4.12b |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Cross-tenant read by a query that forgets the tenant | Information disclosure | RLS default-deny plus policy; `db.tx` sets the GUC; conformance TN-3 |
| Tenant GUC leaking across pooled connections | Elevation of privilege | `set_config(..., true)` (transaction-local); TN-4 interleaving test, 100 transactions on a pool of 2 |
| Service runs as table owner (RLS bypass) | Elevation of privilege | `_app` owns nothing, no `BYPASSRLS`; TN-2; separate `_owner` only in migrate |
| Cross-database connection by a leaked role | Elevation of privilege | `revoke connect from public`; per-role hba lines; test connecting `a_app` to `b` fails |
| Plain passwords in server log or `pg_stat_activity` | Information disclosure | `alter role … password '<SCRAM verifier>'`; PG-3 test greps log |
| `_cdc` password used for a physical base backup | Information disclosure | no `host replication all` line; test `pg_hba_file_rules` |
| Idempotency key replay across callers or tenants | Spoofing/Information disclosure | key scoped by tenant, `sub`, `client_id`, route; ID-2 one case per column |
| `chassis_idempotency` read cross-tenant (global table, no RLS) | Information disclosure | accepted by R-3; only chassis code touches it; scope tests; **retention gap**: pruning is deferred, so stored bodies accumulate |
| Lost update or forged version | Tampering | single-statement check; version from DB never client; 412/428 |
| Covert channel via unique or FK checks | Information disclosure | `tenant_id` leading every key; RLS bypass noted in docs |
| Migrate container reaching Kafka Connect | Elevation of privilege | `services` network only; K6-1 |
| SQL injection | Tampering | Kysely parameters; `sql.raw` lint; identifiers via `%I` and `dbName` |
| Supply chain (new deps, install scripts) | Tampering | `minimumReleaseAge`, `trustPolicy`, `strictDepBuilds`, `allowBuilds` false for `ssh2`/`cpu-features`; pinned versions |

## Sources

### Primary (HIGH confidence)
- Run this session: `npm view`, `gsd-tools query package-legitimacy`, `pnpm install` under the chassis policies, squawk 2.73.0 on fixture migrations, `node:crypto` `randomUUIDv7()` on Node 26.14.0, SCRAM derivation against RFC 7677 vector
- `node-pg-migrate@9.0.0` and `kysely@0.29.9`, `kysely-codegen@0.20.0` tarballs (source and README read)
- https://www.postgresql.org/docs/18/functions-uuid.html (`uuidv7`), /functions-admin.html (`set_config`, `current_setting`), /sql-set.html, /ddl-rowsecurity.html, /auth-pg-hba-conf.html (`include_dir`), /catalog-pg-authid.html (SCRAM format), /sql-createrole.html (stored as-is)
- https://node-postgres.com/apis/pool (error event, defaults)
- https://www.keycloak.org/server/all-config (`db-pool-max-size` default 100)
- Repository files: `epics/E06-data-and-tenancy/notes/spec.md` (DB-1 to K6-1) and `plan.md`; `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` §4.3 (lines 441-492), §4.4, §4.5 (507-537), §4.12/4.12b (786-815); `checkpoint-scenarios.md` S1 and S2; `docs/chassis/adr/0010-data-store-access-and-migrations.md` §10.5-10.8; chassis `packages/chassis-http/src/{http,routes,error-handler,deadline,health}.ts`, `chassis-core/src/{define-service,declarations/schema,cli/main,config/secrets}.ts`, `chassis-testing/src/conformance.ts`, `.changeset/config.json`, `pnpm-workspace.yaml`; Setpiece `platform/generate/{compose,platform-services,inputs}.ts`, `pnpm-workspace.yaml`, `.github/workflows/ci.yml`

### Secondary (MEDIUM confidence)
- https://squawkhq.com docs via `raw.githubusercontent.com/sbdchd/squawk/v2.74.0/docs` for the four rules (cross-checked by running 2.73.0)
- Web search on `randomUUIDv7` release (24.16.0, secondary blogs)

### Tertiary (LOW confidence)
- OpenFGA connection-pool defaults (not found); Postgres `max_connections` default; `psql \c` password reuse; `pg_hba` relative include resolution

## Recommended Plan Shape

Two tracks run in parallel; the only hard join is "sample on template v3". Numbering is the planner's. Plans are sized as one PR each (about 400 changed lines, as E06 plan did). Chassis plans land as PRs in `Outer-Pale/chassis` (CI green, squash-merge); Setpiece plans commit on `claude/out-196-phase-3`.

| Wave | Chassis track (C) | Setpiece track (S) |
|------|-------------------|--------------------|
| 1 | **C1** `chassis-db` foundation: `dbName`, `DbSettings`, pool with `pool.on('error')`, `db.tx`, `chassis-testing` Postgres fixture (lazy dynamic import, optional peers), `allowBuilds`, CI Docker check. Reqs: DB-1, DB-2, DB-4, TN-4, PG-2. **C2** declarations `database: { poolMax }`, route `idempotent` three-value check and `routeMeta` mapping (ID-8, D-07, D-08; no DB). **C3** no-raw-db lint (DB-3) | **S1** `scram.mjs` helper and the `secrets-init` hook for `<role>.scram` (PG-3 verifier; wire into Phase 1's script when present). **S2** generator: vendored schema `database` field, `pg/init.sql`, `pg/hba.d/services.conf`, pool-sum check, golden files (PG-1, 2, 4, 5, 7; DB-4 sum), `.gitignore` check |
| 2 | **C4** `chassis migrate`: runner, chassis SQL loader, two tracks, revokes, exit codes, `chassis` CLI subcommand (MG-1 to MG-4, ID-1 table shape) needs C1. **C5** `trx.change`, aggregates, `afterCommit` (AG-1 to AG-4, ID-7 mechanics) needs C1 | **S3** `pg-init` Testcontainers test running the generated SQL twice with real verifiers (PG-1 to PG-5) needs S1, S2. **S4** generator Compose: `pg-init-services`, `<svc>-migrate`, secret mapping to `db-password`, hardening (CP-1, PG-6) needs S2. **S5** hash labels P-4 on `compose.base.yaml` and generated files (CP-2) |
| 3 | **C6** readiness (MG-5 to MG-7) needs C4. **C7** `ETag` and `If-Match`, 412/428 mapping (AG-5) needs C5, C2 | |
| 4 | **C8** idempotency part 1 (read, replay, 422, 400; scope) needs C4, C7. | |
| 5 | **C9** idempotency part 2 (409, 23505 re-read, rollback frees key, afterCommit order) needs C8 | |
| 6 | **C10** `conformance()` tenancy, `ETag`, route checks with broken fixtures (TN-1 to TN-3, AG-5, ID-8) needs C4, C7, C8, C2. **C11** template v3 and CI gates (squawk filter, released-file and additive gates, `kysely-types` with `--verify`, expected-files list and `CHASSIS_VERSION` in `template-check.yml`) (TP-1, MG-4, DB-5) needs C5 to C9 | |
| 7 | **C12** release PR: `changeset version` to 0.1.4, API reports (`etc/*.api.md`), publish on merge (D-25) | |
| 8 | | **S6** catalog bump to 0.1.4, `copier update` sample to v3, regenerate `contracts/sample`, `compose.services.yaml`, `edge-auth` routes `'none'`, `kysely-types` job, sample conformance in CI (TP-1) needs C12, S4 |
| 9 | | **S7** host scripts: `k6-check`, `data-check` (tenant 404, etag, idempotency, readiness), run on `harry-msi-server`, `03-EXIT-EVIDENCE.md` (K6-1, D-22 to D-24) needs S6, Phase 1 and 2 host results |
| 10 | | **S8** ship: one Setpiece PR for OUT-196 |

Notes for the planner:
- Waves 1 to 2 of the Setpiece track do not wait for any chassis release; the vendored schema copy at `platform/generate/schema/declarations.v1.json` is updated by hand to match C2's output (add a test that the copy equals the chassis-published `schema/declarations.v1.json` when the packages are installed).
- C12 and everything after it depend on a push-to-main publish (no git tag needed per `publish.yml`); the session cannot create tags, so any tag-bound step (base image) is Harry-only, as in Phase 2.
- Host work (S7) is the only step that cannot be proven in CI; keep it last, scripted, and its output captured.
- Each chassis plan updates `etc/*.api.md` and adds a changeset.

## Project Constraints (from CLAUDE.md)

- Node 22 for the repo's ADR scripts; services run Node 26. `node scripts/adr-check.mjs` is the only required CI check and must pass before a PR; do not edit `docs/chassis/adr-combined.md` (generated) or `docs/adr/` (locked).
- Authority order: master ADRs, design checkpoint (rulings R-0 to R-16, punch list), scenarios, chassis ADRs; cite a file and section for every requirement or decision. Linear text and epic plans are indexes, never sources.
- Do not reuse chassis ADR number 0017.
- Anything needing Docker runs on `harry-msi-server` (cloud has no Docker daemon).
- Commit and PR titles: CONTEXT D-26 uses `feat(03): … (OUT-196)`; CLAUDE.md's `docs(<EPIC>)` rule is awaiting Harry.
- Claude may squash-merge its own PRs once CI is green; run `jit:run` before each PR.
- Planning artifacts are committed; scratch goes in `.work/`.
- Done means a check passed: each plan names the command it ran and its output.
- Surgical changes: do not refactor adjacent Phase 2 code except where D-08 forces it (`sample` route, `edge-auth` routes).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. Versions from the registry, installed together under the real pnpm policy.
- Architecture: MEDIUM. The migration runner and squawk facts are read or run; the idempotency cross-package seam and the `chassis migrate` settings path are recommendations.
- Pitfalls: HIGH for the ones marked VERIFIED, MEDIUM for those resting on assumptions A4 to A9.

**Research date:** 2026-12-01
**Valid until:** 2026-12-15 for versions (squawk and testcontainers release often); 2026-12-31 for design findings.
