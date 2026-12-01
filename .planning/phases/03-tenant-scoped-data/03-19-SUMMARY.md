---
phase: 03-tenant-scoped-data
plan: 19
subsystem: chassis-template
tags: [template, copier, migrations, rls, etag, idempotency, kysely, chassis-0.1.5]
requires: ["03-12", "03-16", "03-17", "03-18"]
provides:
  - "chassis template v3: migrations/0001_init.sql (examples under RLS), db wiring, GET/list/POST/PATCH example routes, database tests, kysely types"
  - "chassis 0.1.5 on GitHub Packages (TxContext type fix)"
  - "template-check on 0.1.5 with Postgres 18, a migrate container, and the kysely-types job"
affects: [03-20, 03-21]
key-files:
  created:
    - chassis:template/services/{{name}}/migrations/0001_init.sql
    - chassis:template/services/{{name}}/src/db.ts
    - chassis:template/services/{{name}}/src/db-types.ts
    - chassis:template/services/{{name}}/test/migrations.test.ts.jinja
    - chassis:.github/scripts/scratch-workspace.sh
  modified:
    - chassis:template/services/{{name}}/src/{config.ts,main.ts.jinja,routes/example.ts,routes/index.ts}
    - chassis:template/services/{{name}}/{package.json.jinja,config/config.yaml.jinja}
    - chassis:template/services/{{name}}/test/{conformance,example}.test.ts.jinja
    - chassis:template/contracts/{{name}}/declarations.json.jinja
    - chassis:template/copier.yml
    - chassis:.github/workflows/template-check.yml
decisions:
  - "D-05: tenant_id is text not null, resolved by the orchestrator under D-26"
  - "The database password is read from /run/secrets/chassis/db-password directly, not declared in config secrets, because the generator already adds the db-password mount for a service with `database` (declaring it would double-mount)"
  - "Routes look the database up with db() (set by openDb) so `routes` stays a static array that declarations and openapi export can import"
status: complete
completed: 2026-12-01
actuals:
  tasks: 3
  commits: 0
chassis_prs: ["Outer-Pale/chassis#28 (fix)", "Outer-Pale/chassis#29 (0.1.5)", "Outer-Pale/chassis#30 (template v3)"]
chassis_merge_sha: 59f4b866f6cac38994d3dc46c6655f86ca00b07e
template_check_run_id: 46589943308
---

# Phase 3 Plan 19: Service template v3 Summary

Template v3 gives a new service its own migration with the `examples` aggregate under row-level security, routes that read with `ETag`, change through `trx.change` with `If-Match`, and create with a required `Idempotency-Key`, and a test suite that runs the tenancy conformance checks and migration gates on Postgres 18. `template-check` (on chassis 0.1.5 from GitHub Packages) and the new `kysely-types` job are green.

## Checkpoints auto-resolved (D-14)

**Task 1, D-05 (one-way): tenant_id column type.** Resolved by the orchestrator under D-26 with the CONTEXT choice (D-05, D-14): `tenant_id text not null`. Recorded under "For Harry (one-way)": `0001_init.sql` is immutable once released (MG-4), so changing the type later needs a migration on every tenant-owned table of every service. It matches section 4.5's `chassis_idempotency` and the `current_setting('chassis.tenant_id')` policy, with no cast.

## Delivery

- Chassis PR #30, squash-merged to main as `59f4b866f6cac38994d3dc46c6655f86ca00b07e`. Final template-check run `46589943308`: jobs `template` and `kysely-types` both success; `ci` and `lint-workflows` success.
- The log shows passing (checkmark) lines for: `tenancy: tenant first and RLS on`, `tenancy: app role not owner`, `tenancy: forgetful query sees one tenant`, `tenancy: another tenant's row is 404`, `etag: read sends ETag`, `etag: If-Match 428 and 412`, `routes: create and change declare idempotency`, the six Phase 2 identity, problem and deadline checks, `migration gates (MG-4)`, the POST (400 without a key, 201 with Location and ETag, replay), PATCH (428, 412, 200 with ETag 2), the two concurrent PATCHes (one 200, one 412) and the other-tenant 404 case (20 tests in all). The log also shows `migrated probe: chassis 1 applied, service 1 applied` from the built image's migrate run, `health: healthy` for the service container on Node 26, and `kysely-types: src/db-types.ts matches the migrated schema`.
- Locally the 20 tests also passed on a PG16 stand-in (with a `uuidv7()` stand-in function and a Testcontainers shim), `tsc` and `eslint` clean, and `chassis declarations export` matched the committed declarations.
- Generated Kysely types: `kysely-codegen 0.20.0 --dialect postgres --include-pattern public.examples`; `pnpm db:types` regenerates `src/db-types.ts` (needs `DATABASE_URL`).

## Template v3 shape (plan 03-20 moves `sample` to it)

- `migrations/0001_init.sql`: `examples (tenant_id text not null, id uuid default uuidv7(), version bigint default 1, name text not null, primary key (tenant_id, id))`, RLS enabled, policy `tenant_isolation` (using and with check on `chassis.tenant_id`), `set local` lock and statement timeouts.
- `src/db.ts`: `examples` aggregate, `openDb({service, settings, password, lifecycle})` (registers the `database` readiness check with `migrations.serviceDir`), `db()`, `readDbPassword()`.
- Routes (`idempotent` strings, one `db.tx` per route): `GET /v1/examples` (optional), `GET /v1/examples/{id}` (ETag, 404 via `NotFoundError`), `POST /v1/examples` (required, 201, Location, ETag), `PATCH /v1/examples/{id}` (`ifMatch` then `trx.change`). The id param is pattern-checked as a UUID so a bad id is 400 rather than a Postgres error. The list route exists so the conformance suite has a route that answers a valid token with 200 and no seeded row.
- `main.ts`: `defineService({..., database: { poolMax: 10 }})`, `http({..., lifecycle, db: createIdempotencyStore(db)})`; the password is read after `service.start()` so `chassis migrate` and `declarations export` can load main.ts.
- `config/config.yaml`: `db: { host: postgres, port: 5432, poolMax: 10 }`; env override `DB__HOST` etc.
- `declarations.json` carries `database: { poolMax: 10 }` and the four routes (route order matters for the exported-versus-committed diff).
- Catalog the workspace must define (also in `copier.yml` and `scratch-workspace.sh`): chassis-core, -db, -http, -testing, -tsconfig, -eslint-config, `kysely` 0.29.9, `kysely-codegen` 0.20.0, `pg` 8.23.1, plus Phase 2's; `allowBuilds` denies `ssh2` and `cpu-features`.
- `test/migrations.test.ts`: `migrationGates({ dir: "migrations", baseRef })` with `baseRef = process.env.MIGRATIONS_BASE_REF ?? "HEAD"`. Inside a git repository the gate needs a ref. 03-20 and the Setpiece CI should set `MIGRATIONS_BASE_REF` (for example `origin/main` with full history) so an edit to an already-merged migration fails; with the default `HEAD` it only catches an edit to a committed file before it is committed.
- The Dockerfile is unchanged: `pnpm deploy --prod` already puts `migrations/` in `/app`; template-check proves it with `docker cp` of `/app/migrations/0001_init.sql` from the image. The migrate container runs the image as `node --import @outer-pale/chassis-core/register /app/node_modules/@outer-pale/chassis-core/bin/chassis.js migrate --service /app/src/main.ts --dir /app` with `DB__HOST` and the `db-password` file mounted at `/run/secrets/chassis/db-password`; that is the command line 03-11's `<svc>-migrate` entry should match.

## Deviations from Plan

**1. [Rule 1 - Bug] chassis-db `TxContext` did not accept a Fastify request.** Found when type-checking the copy: `db.tx(request, ...)` failed with "Index signature for type 'symbol' is missing". The `[key: symbol]: unknown` index signature was dropped (the deadline and hook symbols are read with a cast). Released as chassis 0.1.5 the same way as 03-18 (D-25): PR #28 (fix, CI green, merge `9a722bf`), PR #29 (version bump, merge `801c2b78766ccc495d1807cb825c9e170b0ce9d4`, publish run `46589182289` success). template-check therefore runs on 0.1.5, not the 0.1.4 the plan named; `CHASSIS_VERSION: 0.1.5`. Plan 03-20 must install 0.1.5.

**2. [Rule 3 - Blocking] The container-start step needed a database.** The service now reports ready only with its database migrated, and the image health check reads `/readyz`, so the "container starts healthy" step now starts Postgres 18 on a Docker network, makes the roles, runs the migrate container from the image, then starts the service.

**3. Shared scratch-workspace script.** Two jobs (`template`, `kysely-types`) need the same workspace, so the catalog and pnpm settings moved into `.github/scripts/scratch-workspace.sh` (also a path trigger for the workflow).

**4. Dockerfile unchanged** (see above). `copier.yml` documents the extended catalog.

**5. A template-check failure fixed in-branch:** the migration's comment repeated `tenant_id text not null`, so the grep-count check saw 2; the comment was reworded (commit on the PR branch).

## Needs Harry: tags

This session cannot create tags.

| Tag | Commit |
|-----|--------|
| `template-v3` | `59f4b866f6cac38994d3dc46c6655f86ca00b07e` (chassis main, PR #30) |
| `v0.1.5` | `801c2b78766ccc495d1807cb825c9e170b0ce9d4` (chassis main, release commit) |

Nothing in Phase 3 depends on either tag (Copier runs from the local checkout; no `--vcs-ref`).

## For Harry (one-way)

D-05: `tenant_id text not null` in every tenant-owned table, starting with the template's released `0001_init.sql` (auto-resolved with the CONTEXT choice).

## Pending

- Host evidence (a real `sample-migrate` container, readiness while behind) belongs to 03-21 on harry-msi-server; no Docker is available here (D-15).
- The registry contents were read only through CI (this session has no `read:packages` token); template-check's install of 0.1.5 is the proof that chassis-db ships `migrations/0001_idempotency.sql` and chassis-testing ships `startTestPostgres`, which the green run exercised.

## JiT

Skipped for PR #28 (triage: tiny, 5 lines) and #29 (version only). For #30, skipped: template files whose behaviour is pinned by the copy's 20 database tests in template-check; no Docker here for generated tests.

## Known Stubs

None.

## Self-Check: PASSED

- Merge commits `9a722bf`, `801c2b7` and `59f4b86` are on chassis origin/main (returned by the squash-merge API); template-check run 46589943308 and publish run 46589182289 verified through the API; chassis worktrees removed.
