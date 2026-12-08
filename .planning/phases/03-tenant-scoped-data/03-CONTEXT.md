# Phase 3: Tenant-scoped data - Context

**Gathered:** 2026-12-01
**Status:** Ready for planning
**Linear:** [OUT-196](https://linear.app/outer-pale/issue/OUT-196) (parent issue; each GSD plan becomes a sub-issue of it)

<domain>
## Phase Boundary

`sample` keeps its data in its own Postgres database under its own roles, every request sees only its own tenant's rows (row-level security), aggregates are versioned with `ETag` and `If-Match`, creates are safe to retry with `Idempotency-Key`, and migrations run in their own container before the service starts. Requirements DATA-01 to DATA-05. It covers design-checkpoint §6 step 6 and the E06 spec (DB-1 to DB-5, PG-1 to PG-7, MG-1 to MG-7, TN-1 to TN-4, AG-1 to AG-5, ID-1 to ID-8, TP-1, CP-1, CP-2, K6-1).

Not in this phase (E06 spec "Out of this step"): `trx.publish`, the outbox and `<db>_cdc` replication use (Phase 4); `trx.grant` and `ctx.revoke` (Phase 5); pruning `chassis_idempotency` and `db.system` (after the skeleton); the rollback proof (Phase 7).

**Inferred, not discussed** (Harry, 1 Dec 2026): "all work according to GSD happens by inferring the result of earlier phases; assume it's fine and we can rectify later." Phases 1 and 2 are assumed to pass their success criteria. Each decision names its source and what changes if an earlier phase turns out differently.

</domain>

<decisions>
## Implementation Decisions

### Building on Phases 1 and 2
- **D-01:** Assume Phase 1 passes and owns the base stack as E03 defines it: `compose.base.yaml` with one `postgres:18` by digest (`wal_level=logical`, the slot constants), `pg-init` running `pg/init.base.sql`, the base `pg_hba.conf` ending `include_dir 'hba.d'` with `pg/hba.d/.gitkeep`, the §4.12 networks, `scripts/up`, `scripts/compose` and `scripts/secrets-init` (reads `platform/secrets.base.yaml` and `contracts/*/declarations.json`). Phase 3 extends these files; it never writes its own copies. Source: ROADMAP Phase 1; `epics/E03-prove-the-host/notes/spec.md`; design-checkpoint §4.3, §4.10. If Phase 1 lands a different shape (names, paths, whether `max_connections` is set), the Phase 3 plans that touch these files reconcile, the way Phase 2's plan 02-21 does.
- **D-02:** Assume Phase 2 passes, with the interfaces its SUMMARYs record: chassis 0.1.3 (eight `@outer-pale/chassis-*` packages, `chassis-db` published empty); `http({ routes, logger, auth, lifecycle })` with `request.caller = { sub, client_id, tenant, scope, jti }` (tenant a UUID, from the verified internal token only); `requestSignal(request)` and the request deadline (02-13); `defineService` and `chassis declarations export` (02-09); declarations schema v1 (02-04); the env override rule `a.bC` to `A__B_C` (02-04); secrets at `/run/secrets/chassis/<name>` (Phase 2 D-10); `conformance(service, { routes })` (02-14); `mintInternalToken` and `mintAccessToken` (02-12, 02-16); template v1/v2 via Copier with `.copier-answers.<name>.yml` at the workspace root (02-15); `platform/generate/compose.ts` with the `setpiece.config-hash` label (02-08). Plans 02-17 to 02-31 (`sample`, `edge-auth`, host runs) are not done yet; Phase 3 builds on their planned outputs. If a Phase 2 interface changes before Phase 3 executes, the planner uses the merged one; the decisions below hold as behaviour, not as signatures.
- **D-03 (spec OQ-6):** CI-provable work first, host work last. Testcontainers tests (`postgres:18`, real `<db>_owner` and `<db>_app` roles; a missing runtime fails, never skips, C0010 10.8) run in GitHub Actions for both repositories; the cloud session has no Docker, so an executor proves them by pushing and reading CI. `harry-msi-server` runs only what needs the platform on Compose: the through-Kong 404 (success criterion 2), the migrate container ordering and readiness (criterion 5), and K6-1. Source: E06 plan "Starts when"; CLAUDE.md "Where work happens".

### Database access (`chassis-db`)
- **D-04:** `db.tx(ctx, fn)` takes its tenant only from `request.caller.tenant` (verified token, 02-12) and its `statement_timeout` from the request's remaining deadline (02-13). It refuses a missing or empty tenant before taking a connection (DB-2). Package direction: `chassis-db` depends on `chassis-core` only; `chassis-http` takes `chassis-db` as an **optional peer dependency**, so `edge-auth` stays free of `pg` and there is no workspace cycle (02-14 hit `ERR_PNPM_TASK_CYCLE` once). Source: E06 spec DB-1, DB-2; C0010 10.7. — **Reversibility:** costly — the dependency direction is in every service's `package.json` and the template.
- **D-05:** Tenant-owned tables use `tenant_id text not null`, leading the primary key and every unique key, with RLS and a policy `tenant_id = current_setting('chassis.tenant_id')` in the same migration that creates the table. The value is the tenant UUID string from `deploy/tenants.yaml`. Source: E06 spec TN-1; design-checkpoint §4.5 SQL (`tenant_id text`); M0021; R-1. — **Reversibility:** one-way — changing the column type later needs a migration on every tenant-owned table of every service, and the template's `0001_init.sql` is released and immutable (MG-4).
- **D-06:** Connection settings: host `postgres`, port 5432, database `<db>` (service name with `-` replaced by `_`, PG-2). The service connects as `<db>_app`, the migrate container as `<db>_owner`. Both containers read the password from the **same path**, `/run/secrets/chassis/db-password`; Compose maps a different host file to it in each (`<db>_app` in the service, `<db>_owner` in `<svc>-migrate`), so PG-6 holds and the code has one path. Settings `db.host`, `db.port`, `db.poolMax` load from `DB__HOST`, `DB__PORT`, `DB__POOL_MAX` by 02-04's rule. Pool: connect timeout, `idle_in_transaction_session_timeout`, `application_name = <svc>`, configured maximum; no pooler (DB-4; §4.3 "No pooler"). Source: design-checkpoint §4.3; Phase 2 D-10. If Phase 2's secret path changes, this follows it.

### Declarations hand-off (chassis to generator)
- **D-07:** Declarations v1 gains one **optional, additive** field: `database: { poolMax: integer }`. Its presence means "this service has a database". The generator reads it to write `pg/init.sql`, `pg/hba.d/services.conf`, `<svc>-migrate` and the pool-sum check; `secrets-init` reads it to write the `<db>_owner`, `_app` and `_cdc` passwords. Because v1 has `additionalProperties: false`, the generator's copy of the schema accepts the field before any service exports it (plan order). `schemaVersion` stays 1. Source: E06 spec PG-7, DB-4; design-checkpoint §4.10 (`secrets-init` reads the declarations); 02-04 (schema). If Phase 2's schema has moved on, add the field to whatever v1 is then. — **Reversibility:** costly — the field is a contract between the chassis exporter, the generator and `secrets-init`; renaming it touches all three and every committed `declarations.json`.
- **D-08 (ID-8):** `RouteDeclaration.idempotent` becomes `'required' | 'optional' | 'none'`; a POST, PUT, PATCH or DELETE route without one is refused at start-up. `'none'` is accepted only on a `none-internal` route (only `edge-auth`, 02-16) or in a service named `permissions` (owner ruling D-005; tested with a `permissions`-named fixture until Phase 5 builds the service). The declarations field stays `idempotent: boolean` (true unless `'none'`), so v1 does not change for it. Consequence for Phase 2's `edge-auth`: its POST routes must declare `idempotent: 'none'` when it moves to the Phase 3 chassis. Source: E06 spec ID-8; M0023 "Safe retries".

### Migrations and readiness
- **D-09:** `chassis migrate` runs node-pg-migrate twice in one `<svc>-migrate` container as `<db>_owner`: the chassis track (`chassis_migrations`, files shipped inside `chassis-db`) then the service track (`pgmigrations`, `migrations/`), then revokes writes on both tracking tables from `<db>_app`, guarded by `to_regclass`, on every run. Ahead is accepted (exit 0), behind is applied, diverged exits non-zero. The **expected version** of each track is the last file shipped in the image; `/readyz` reads both tables as `<db>_app` and fails while either is behind, or while the database is unreachable (recovering without a restart). Services never migrate on start-up. Source: E06 spec MG-1 to MG-7; design-checkpoint §4.3, §4.7; R-6.
- **D-10:** Migration file rules as E06 MG-4: numbered `.sql`, immutable once released, additive-only within an API major; each in its own transaction with `lock_timeout = '5s'` and a `statement_timeout`; `-- chassis:no-transaction` runs alone; squawk in template CI with `require-concurrent-index-creation`, `require-timeout-settings`, `constraint-missing-not-valid`, `adding-not-nullable-field`; each gate proven red by a failing fixture. Ids default to Postgres 18's `uuidv7()`. Source: C0010 10.6, 10.7; E06 spec MG-4, DB-5.

### Roles, secrets and `pg-init-services`
- **D-11 (spec OQ-5, adopted in E06 plan):** `scripts/secrets-init` writes a client-computed `SCRAM-SHA-256$…` verifier file `<role>.scram` beside each Postgres password file; `pg-init-services` (a `postgres:18` container, no Node) reads only the verifiers, so no plain password reaches the server log or `pg_stat_activity` (P-15). The generator cannot compute them (committed output, random salt, R-5). Source: E06 spec PG-3, OQ-5; design-checkpoint §4.17 P-15. If Phase 1's `secrets-init` is a shell script, the verifier is computed by a small Node helper it calls (Node is on the host for `pnpm`); the researcher confirms.
- **D-12:** The generator writes `pg/init.sql` (§4.3's SQL per service, `\gexec`, safe to run twice), `pg/hba.d/services.conf` (one line per database and role pair, no `host replication all`), and in `compose.services.yaml` the `pg-init-services` one-shot plus a `<svc>-migrate` one-shot per database service: on `services` only, the 4.12b hardening, the service depending on its completion, and never overriding `postgres`, `openfga` or `pg-init`. CI diffs the committed output (existing `--check`). Source: E06 spec PG-1 to PG-7, CP-1; design-checkpoint §4.3, §4.12, §4.12b.
- **D-13 (DB-4 sum):** The generator fails when the services' `poolMax` values plus a fixed reservation for the base products (Keycloak, OpenFGA, `pg-init`, `monitor`, superuser) reach Postgres's `max_connections`. It reads `max_connections` from the `postgres` command in `compose.base.yaml`; the reservation lives in `platform/generate/platform-services.ts`. If Phase 1 does not set `max_connections`, Phase 3 sets it explicitly in `compose.base.yaml` (default 100 is assumed until then). Source: design-checkpoint §4.3 "No pooler"; E06 spec DB-4.
- **D-14 (P-4, CP-2):** Hash labels keep Phase 2's label name `setpiece.config-hash`, written as literal values in generated files (02-08). In the hand-written `compose.base.yaml` each hashed bind mount's label is `${X_HASH:?use scripts/compose}`, set by `scripts/up` and `scripts/compose`; reloaded directories (`pg/hba.d`, Grafana provisioning) are exempt and listed in a committed file; CI checks every other bind mount carries a label, and a bare `docker compose -f compose.base.yaml config` fails. Source: design-checkpoint §4.17 P-4, §4.6; E06 spec CP-2.

### Aggregates, `ETag` and `If-Match`
- **D-15 (spec OQ-1):** `trx.change` does **not** enforce C0023 A-6 (commit fails if no event) in Phase 3; Phase 4 turns it on when `trx.publish` exists. Source: E06 plan "Open questions carried". If Phase 4 is reshaped, A-6 must still land with `trx.publish`.
- **D-16 (spec OQ-2):** The data-migration helper (§3.3; C0023 A-7: bump the version and publish) moves to Phase 4, with its event. Source: E06 plan.
- **D-17 (spec OQ-3):** A second aggregate in one transaction needs an explicit option `trx.change(agg, id, version, fn, { reason: string })`; without it the second call fails (AG-4). Source: E06 plan issue 5; C0023 A-5.
- **D-18:** Version check and increment are one SQL statement; the losing concurrent change gets a retryable conflict mapped to 412. Reads send a strong `ETag: "n"`; a change or delete without `If-Match` gets 428, a mismatch 412. A delete takes the next version (AG-3). Problem codes are new published names: `precondition-required` (428), `precondition-failed` (412), `idempotency-key-required` (400), `idempotency-in-progress` (409), `idempotency-key-reused` (422), under Phase 2's D-09 base. Source: E06 spec AG-1 to AG-5; M0023; C0009 9.4. — **Reversibility:** one-way — Problem `type` URIs are matched by clients once released (as Phase 2 D-09).

### Idempotency
- **D-19:** `chassis_idempotency` exactly as design-checkpoint §4.5, in the chassis track, `-- chassis:global`. Scope columns come from `request.caller`: `caller_sub = sub`, `client_id = client_id` (`svc:<name>` for both in a service context), `tenant_id = tenant`; `route` is the declared `METHOD /path/template`, not the raw URL. The request hash is SHA-256 over canonical JSON (sorted keys) of `{ method, route, params, query, body }`. Short read first (replay status, body, `ETag`, `Location`, `Content-Type`; 422 on a different hash); then inside the transaction `set local lock_timeout = '100ms'`, insert, reset (409 on timeout; on `23505` re-read in a new transaction and replay or 422); only 2xx stored; any error rolls back and frees the key; `trx.afterCommit(fn)` runs after commit and before the response. Source: design-checkpoint §4.5; R-13; E06 spec ID-1 to ID-7.

### Template v3, `sample` and checks
- **D-20:** Template v3 adds `migrations/0001_init.sql` with one aggregate table (`examples`: `tenant_id` leading, `id uuid default uuidv7()`, `version bigint not null`, RLS), and example routes that read with `ETag`, update through `trx.change` with `If-Match`, and create with `idempotent: 'required'`; plus the `kysely-types` CI job (regenerate and `git diff --exit-code`). `sample` moves to v3 by `copier update`. Source: E06 spec TP-1, DB-5; design-checkpoint §3.4.
- **D-21:** `conformance()` gains the tenancy checks (TN-1 to TN-3: global markers read from migration files, keys/RLS/policies read from the migrated database, the committed global list includes `chassis_idempotency`, `chassis_migrations`, `pgmigrations`), the `ETag`/`If-Match` check and the route declaration check, each with a passing and a broken fixture. Source: E06 spec TN-1 to TN-3, AG-5, ID-8; design-checkpoint §4.14.
- **D-22 (success criterion 2):** The through-Kong cross-tenant check needs a row in a second tenant. The host check script inserts it directly (as the Postgres superuser through `scripts/compose exec`) under a fixed test tenant UUID, then reads it through Kong with the `test-dev` user's token (tenant `dev`, 02-27) and expects 404. No change to `deploy/tenants.yaml` or the test realm. Source: S1 "SELECT under RLS (another tenant's row -> 404)"; 02-27 SUMMARY. If Phase 2's test realm gains a second tenant user, the check may use it instead.
- **D-23 (K6-1):** `scripts/k6-check` as the E06 spec writes it: for each service, probe Connect port 8083 by name and by IP from a real `<svc>-migrate` container started with `scripts/compose run`, using the node binary path read from the image's entrypoint, with a positive control against `postgres:5432`. Runs on `harry-msi-server`. Source: E06 spec K6-1; §6 step 1 K-6.
- **D-24 (spec OQ-7):** The exit check is `pnpm --filter sample test:conformance` (Setpiece CI) plus `scripts/k6-check` and the host check script on `harry-msi-server`, with both outputs saved to `03-EXIT-EVIDENCE.md` in this phase folder. Source: E06 plan issue 15.

### Delivery
- **D-25:** Chassis releases in this phase stay on **0.1.x** (patch changesets), so Phase 7's "chassis 0.2.0 with one package change and one template change" (§6 step 9) stays a clean upgrade proof. Template v3 is tagged the way Phase 2 tagged v1/v2. **Harry to confirm** (reversible: a version number, but published versions cannot be withdrawn).
- **D-26:** As Phase 2 D-14 to D-16: unattended run; Setpiece work on branch `claude/out-196-phase-3` (cut from Phase 2's branch until it merges), titles `feat(03): … (OUT-196)` and the like, one Setpiece PR for OUT-196 at the end; chassis PRs in `Outer-Pale/chassis`, squash-merged when CI is green, `jit:run` before each. Harry-only stops: `harry-msi-server` availability for host runs (no new package grant: `chassis-db` is one of the eight packages D-13 of Phase 2 covers). The project CLAUDE.md title rule is still awaiting Harry (Phase 2 D-16).

### Claude's Discretion
- How the work splits into GSD plans. The E06 plan's 17 reviewed issues (`epics/E06-data-and-tenancy/notes/plan.md`) are the starting point, re-cut for GSD as Phase 2 did.
- The Kysely codegen tool (e.g. `kysely-codegen`) and the node-pg-migrate and squawk versions; the researcher confirms them and the package legitimacy checks.
- Validation of the `Idempotency-Key` header itself (length and character set) and its 400 detail.
- Names of internal files, test fixtures and the committed exempt-mounts and global-tables lists.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.** Authority order (`docs/process/overnight-project-instructions.md`): master ADRs, then the design checkpoint, then the scenarios, then the chassis ADRs.

### Phase scope
- `.planning/ROADMAP.md` "Phase 3" — goal, DATA-01 to DATA-05, success criteria
- `.planning/REQUIREMENTS.md` — DATA-01 to DATA-05
- `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md` — S1 (another tenant's row 404), S2 (`ETag`, idempotency), S7

### Step 6 spec and plan (reference)
- `epics/E06-data-and-tenancy/notes/spec.md` — requirements DB-1 to K6-1 with tests, traceability matrix, "Out of this step", OQ-1 to OQ-7
- `epics/E06-data-and-tenancy/notes/plan.md` — 17 reviewed issues in dependency order; OQ answers (OQ-1, OQ-2 deferred to step 7; OQ-3, OQ-5, OQ-7 adopted)
- `epics/E06-data-and-tenancy/notes/reviews/` — spec and plan review rounds

### Design checkpoint (`epics/E01-design-the-service-chassis/notes/design-checkpoint.md`)
- §4.3 — Postgres on Compose: `pg-init-services` SQL, tracking tables, two `pg-init` containers, `pg_hba` allowlist, ahead/behind, no pooler
- §4.4 — tenancy, the reserved tenant, `-- chassis:global`
- §4.5 — idempotency table and flow, `trx.afterCommit`
- §4.6, §4.7, §4.10 (`secrets-init`), §4.12, §4.12b, §4.14, §4.17 (P-4, P-15)
- §1.3 — rulings R-1, R-3, R-6, R-13
- §3.3, §3.4 — package split, template v3 files
- §6 step 6 — "What" and "Done when"

### Master ADRs (locked)
- `docs/adr/0004-postgres-database-per-service.md`, `docs/adr/0013-configuration-and-secrets.md`, `docs/adr/0021-tenancy.md`, `docs/adr/0023-rest-api-style.md`, `docs/adr/0026-testing-strategy.md`, `docs/adr/0027-release-and-versioning.md`, `docs/adr/0028-health-checks-and-graceful-shutdown.md`

### Chassis ADRs (Proposed; the checkpoint wins; read with their "Superseded by" blocks)
- `docs/chassis/adr/0007-tenancy-model.md`, `docs/chassis/adr/0009-sync-api-conventions.md` (9.3, 9.4), `docs/chassis/adr/0010-data-store-access-and-migrations.md`, `docs/chassis/adr/0018-testing-conformance-and-fitness.md`, `docs/chassis/adr/0023-aggregates-and-views.md` (23.1)

### Earlier phases (consumed, not rebuilt)
- `epics/E03-prove-the-host/notes/spec.md` — Phase 1's base stack, `secrets-init`, `pg-init`, `pg_hba`
- `.planning/phases/02-a-person-reaches-a-chassis-service-through-the-edge/02-CONTEXT.md` — D-01 to D-16
- `.planning/phases/02-a-person-reaches-a-chassis-service-through-the-edge/02-04-SUMMARY.md`, `02-08-SUMMARY.md`, `02-09-SUMMARY.md`, `02-10-SUMMARY.md`, `02-12-SUMMARY.md`, `02-13-SUMMARY.md`, `02-14-SUMMARY.md`, `02-15-SUMMARY.md`, `02-16-SUMMARY.md`, `02-27-SUMMARY.md` — the chassis and generator interfaces Phase 3 extends

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `chassis:packages/chassis-db` — published empty at 0.1.x; Phase 3 fills it.
- `chassis:packages/chassis-core/src/declarations/schema.ts` — declarations v1 (`additionalProperties: false`; route `idempotent: boolean`); D-07 adds `database`.
- `chassis:packages/chassis-http/src/routes.ts` — `RouteDeclaration`, `checkRoutes(routes, service)`, `NONE_INTERNAL_SERVICE`; D-08 adds the three-value `idempotent` check here.
- `chassis:packages/chassis-testing` — `conformance()`, minters, test JWKS; D-21 adds tenancy checks.
- `chassis:template/` — Copier template v1/v2 and `template-check.yml`; D-20 adds v3.
- `platform/generate/` (Setpiece) — `generate(inputs) -> Map<path,string>` with `--check`; `compose.ts` (`buildCompose`, `HASH_LABEL`), `platform-services.ts`; D-12 to D-14 extend it.
- `services/sample/` — generated from template v2; moves to v3 by `copier update`.

### Established Patterns
- Golden files plus `--check` for every generated file; `docker compose config` in CI (02-08).
- Gates proven red on broken fixtures for the named reason (02-14).
- API reports (`etc/*.api.md`) updated with each package change; changesets for releases.
- Every requirement cites a file and section; a punch-list item applies only in the build step it names.

### Integration Points
- Two repositories: chassis work in `Outer-Pale/chassis`, platform work here.
- Phase 1's `compose.base.yaml`, `pg/init.base.sql`, `pg/hba.d/`, `scripts/up`, `scripts/compose`, `scripts/secrets-init` (D-01, D-11, D-13, D-14).
- Phase 2's `edge-auth` must declare `idempotent: 'none'` on its POST routes once it takes the Phase 3 chassis (D-08).

</code_context>

<specifics>
## Specific Ideas

- Harry, 1 Dec 2026: "all work according to GSD happens by inferring the result of earlier phases; assume it's fine and we can rectify later."
- The exit criterion is §6 step 6 "Done when", word for word: tenancy conformance passes; K-6 repeated from a real migrate container; a concurrent change at the same version gets 412 from `trx.change`; `If-Match` gives 412 and 428; idempotency replays with headers, returns 422, 409 and 400, and scopes keys per caller; readiness fails when either migration track is behind; a hyphenated service name maps to valid identifiers.

</specifics>

<deferred>
## Deferred Ideas

- C0023 A-6 (commit fails without an event) and the data-migration helper: Phase 4, with `trx.publish` (D-15, D-16).
- `trx.grant`, `ctx.revoke` and the revoke's version rules in §4.5: Phase 5.
- Pruning `chassis_idempotency` after 24 h and `db.system`: after the skeleton.
- Rollback proof (deploy N-1 after a migration) and C0010 D-4 expand-then-contract: Phase 7.
- A note on M0004 that the skeleton has no pooler: at milestone close.
- If Phase 1's base files differ from E03's shape: reconcile in the plans that touch them (D-01).

</deferred>

---

*Phase: 03-tenant-scoped-data*
*Context gathered: 2026-12-01*
