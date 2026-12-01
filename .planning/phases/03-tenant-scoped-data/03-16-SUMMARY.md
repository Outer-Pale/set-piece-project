---
phase: 03-tenant-scoped-data
plan: 16
subsystem: chassis-testing
tags: [conformance, tenancy, rls, etag, postgres]
requires: ["03-12", "03-08", "03-05", "03-02"]
provides:
  - "chassis-testing: conformance() options `database` and `aggregate`; ConformanceService.routes and build(jwks, db?)"
  - "chassis-testing: exported check functions checkTenantFirstAndRls, checkAppRoleNotOwner, checkForgetfulQuery, checkAnotherTenantRowIs404, checkReadSendsEtag, checkIfMatch, checkRouteIdempotency, seedTenantRows"
affects: [03-17, 03-19, 03-20]
tech-stack:
  added: ["pg@8.23.1 (dependency of chassis-testing)", "@types/pg@8.23.1 (dev)"]
  patterns: ["the caller passes chassis-db's migrate structurally, so no chassis-db import", "each check is a function returning failures; conformance() registers it under its D-21 name"]
key-files:
  created:
    - chassis:packages/chassis-testing/src/conformance-tenancy.ts
    - chassis:packages/chassis-http/test/conformance-tenancy.test.ts
    - chassis:packages/chassis-http/test/fixtures/tenancy/
    - chassis:.changeset/03-16-conformance-tenancy.md
  modified:
    - chassis:packages/chassis-testing/src/conformance.ts
    - chassis:packages/chassis-testing/src/index.ts
    - chassis:packages/chassis-testing/package.json
    - chassis:packages/chassis-testing/etc/chassis-testing.api.md
    - chassis:pnpm-lock.yaml
decisions:
  - "Check functions take a ConformanceConnection and open their own pg client, so chassis-http's tests need no pg dependency and the lockfile changes only for chassis-testing"
  - "The route-declaration check is a local copy of checkRoutes' idempotent rule (create and change methods), because chassis-testing cannot import chassis-http"
  - "Tenant ids the suite seeds are UUIDs, since the internal-token verifier requires a UUID tenant claim"
status: complete
completed: 2026-12-01
actuals:
  tokens: 30000
  tasks: 3
  commits: 1
chassis_pr: "Outer-Pale/chassis#24"
chassis_merge_sha: e2f7754bae74d27bb9322d03f802ce7a546a83a0
ci_run_id: 46585344313
---

# Phase 3 Plan 16: conformance tenancy checks Summary

`conformance()` now checks tenancy (TN-1 to TN-3), `ETag`/`If-Match` and route idempotency declarations for a service that opts in with `database` and `aggregate`, each proven by a passing and a broken fixture on Postgres 18 in chassis CI.

## Delivery

- Chassis PR Outer-Pale/chassis#24, squash-merged to main as `e2f7754bae74d27bb9322d03f802ce7a546a83a0` (feature commit `877beb7`; origin/main had not moved, so no merge or lockfile conflict).
- CI run 46585344313 green. The log shows `✓ test/conformance-tenancy.test.ts (29 tests)` and `✓ test/conformance.test.ts (13 tests | 6 skipped)` (the Phase 2 suite unchanged), chassis-http 129 passed.
- Graph: chassis-testing declares no `@outer-pale/chassis-*` package except chassis-tsconfig (the jq count prints 0); `pnpm -r build` has no ERR_PNPM_TASK_CYCLE (count 0). `pnpm check` for chassis-testing is green and the API report is in the merge.
- Locally the suites ran against a PG16 stand-in (a fake `@testcontainers/postgresql` alias in `.work`): 29 of 29. Running chassis-http whole on the shared stand-in failed 4 tests only because other files' fixtures dropped each other's databases; CI uses one container per file and passed.
- `jit:run`: skipped. The 29-case suite, with a broken fixture per check, pins the behaviour, and no Docker is available here for generated database tests.

## Final `ConformanceOptions` shape (plan 03-19 uses it)

```ts
conformance(service: ConformanceService, options: ConformanceOptions)

interface ConformanceService {
  name: string; audience?: string;
  build(jwks: TestJwks, db?: ConformanceConnection): Promise<InjectableService>;  // db = the <db>_app connection when options.database is set
  routes?: readonly DeclaredRoute[];   // the array given to http(); adds `routes: create and change declare idempotency`
}
interface ConformanceOptions {
  routes: readonly ConformanceRoute[];     // unchanged: concrete URLs that answer a valid token with < 400
  database?: {
    migrationsDir: string;                 // the service's migrations/ directory (the .sql files)
    chassisMigrationsDir: string;          // chassis-db's shipped migrations/ directory
    migrate(owner: ConformanceConnection): Promise<unknown>;  // caller wraps chassis-db migrate(); suite calls it once as <db>_owner
    globalTables?: readonly string[];      // beyond chassis_idempotency, chassis_migrations, pgmigrations
  };
  aggregate?: {                            // needs database
    table: string; columns?: Record<string, unknown>;   // seeded as the superuser for two tenants; needs an `id` column
    read: ConformanceRoute; change: ConformanceRoute;    // `{id}` in url stands for a row id; change.payload is a valid body
    create?: ConformanceRoute;                           // not called
  };
}
interface ConformanceConnection { host; port; database; user; password }
```

The suite starts its own `startTestPostgres({ services: [service.name] })`, so the database is `service.name` with `-` as `_`. A caller's `migrate` adapter passes `service: <name>` and `serviceDir` (the folder holding `migrations/`) to chassis-db's `migrate`. Check names registered: `tenancy: tenant first and RLS on`, `tenancy: app role not owner` (database), `tenancy: forgetful query sees one tenant`, `tenancy: another tenant's row is 404`, `etag: read sends ETag`, `etag: If-Match 428 and 412` (database and aggregate), `routes: create and change declare idempotency` (service.routes). With none of the new options the Phase 2 checks run alone.

Two requirements on the service under test that 03-19 and 03-20 must meet: the read route must answer 200 with a strong `ETag` for the tenant's own seeded row, and the change route must answer 428 without `If-Match` and 412 for `"999999"` before it changes anything (the suite calls it with tenant A's token against A's row).

## What was built

- TN-1: `-- chassis:global` is read from the first line of each `.sql` in both directories; tables in public that are not marked or tracking tables need `tenant_id text not null` leading the primary key and every unique key, `relrowsecurity`, and a policy whose `using` and `with check` both read `tenant_id = current_setting('chassis.tenant_id')`. The marked tables plus the two tracking tables must equal the committed list, both ways.
- TN-2: the app role owns no public table, is not a superuser and has no BYPASSRLS.
- TN-3: with rows seeded for two tenants, a query with no where clause in tenant A's transaction as `<db>_app` returns none of B's rows; a `GET` of B's row with A's token answers 404 (A's own row answers 200).
- Fixtures (`good`, `no-rls`, `tenant-second`, `unique-no-tenant`, `int-tenant`, `extra-global`) and a small fixture service (`app.ts`, variants `no-etag` and `ignores-if-match`); the cross-tenant broken case is the same service on the `no-rls` database.

## Deviations from Plan

**1. [Rule 3 - Blocking] Tasks 1 to 3 landed in one commit.** The three tasks share the check file, the test file and the options type, so they were written together and verified once; no behaviour change.

**2. [Rule 1 - Bug] Tenant ids are UUIDs, not names.** The first seeded ids (`conformance-tenant-a`) were refused by the verifier's UUID pattern (401 on every route check); changed before the commit.

**3. Fixture layout.** Fixtures are `fixtures/tenancy/<name>/migrations/0001_init.sql`, not `<name>/0001_init.sql`, because chassis-db's `migrate` reads `<serviceDir>/migrations`.

**4. Route check is local.** The plan said it runs `checkRoutes`; chassis-testing cannot import chassis-http, so it applies the same create-and-change `idempotent` rule itself.

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing needed `harry-msi-server`. The checks are unreleased; 0.1.4 is plan 03-18. 03-19 wires them into the template's `conformance.test.ts`.

## Needs Harry: tags

None.

## Known Stubs

None.

## Self-Check: PASSED

Merge SHA `e2f7754` returned by the squash-merge API; CI log lines for both test files seen; changeset, lockfile and API report in the merge; worktree `/home/user/chassis-p3-16` removed.
