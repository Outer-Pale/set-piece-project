# E06 · Data and tenancy · Plan (build step 6)

> **Superseded 30 Nov 2026.** This plan's issue list is retired, and its Linear issues are canceled. The work is now planned through GSD: see the matching phase in [`.planning/ROADMAP.md`](../../../.planning/ROADMAP.md), which has one Linear issue per phase. The plan stays as reference for that phase.

- **Spec:** `spec.md` (revision 3). Every requirement id below is from it.
- **Status:** revision 2. Review round 2 passed (`reviews/plan-r2.md`, minors applied). Written ahead of E04 by Harry's ruling (D-004, 26 Nov 00:07, "dont ask me keep going").
- **Order:** dependency order. No issue needs a later one. Issues 1 to 11b are in `Outer-Pale/chassis`; 12a to 15 in `Outer-Pale/set-piece-project`.
- **Size:** each issue is one PR of about 400 changed lines or fewer, tests included. Estimates are changed lines.
- **Starts when:** E04 has merged the chassis monorepo (`chassis-core`, `chassis-http`, `chassis-testing`, template v2) and E05 the generator (step 5). Tests that use Testcontainers or Compose run where Docker is (spec OQ-6): GitHub Actions for package tests, `harry-msi-server` for K6-1.

## Deeper framing

- **What a top professional adds:** the order follows the data path (connection, then schema, then rows, then HTTP semantics, then the platform), so each PR is testable on its own against a real Postgres, and the risky concurrency pieces (AG-2, ID-4) get their own PRs.
- **Raw material:** the spec's requirement table and the checkpoint §3.3 package split, not the Linear project text.
- **Methods:** INVEST per issue, test named first, a dependency check that every issue's inputs exist in an earlier issue or in E04 and E05.
- **What shows it's right:** the stage 4 reviewer, and each issue's named test going red to green in CI.

## Issues

| # | Issue | Repo | Requirements | Named test | Needs | Est. |
|---|---|---|---|---|---|---|
| 1 | `chassis-db`: pool and `db.tx` (tenant setting, deadline timeout, refuse no or empty tenant); pool max exported in `declarations.json`; a `chassis-testing` Postgres 18 fixture that creates `<db>_owner` and `<db>_app` as §4.3's SQL does | chassis | DB-1, DB-2, DB-4 (pool settings), TN-4, PG-2 (chassis side) | `packages/chassis-db/test/db-tx.test.ts` (with a `sample-peer` case), `pool.test.ts` | E04 (`ctx` deadline, `declarations export`) | 350 |
| 2 | Lint: no `new Pool`, `pg` import or `sql.raw` outside `chassis-db` | chassis | DB-3 | `chassis-eslint-config` fixture test `no-raw-db.test.ts` | 1 | 120 |
| 3 | `chassis migrate`: two tracks (a fixture chassis track until issue 7 adds the first real file), tracking-table revokes, ahead / behind / diverged exit codes and applied versions, `-- chassis:no-transaction`, timeouts | chassis | MG-1, MG-2, MG-3 (exit codes, versions), MG-4 (runner part), PG-2 (chassis side) | `packages/chassis-db/test/migrate.test.ts` (with a `sample-peer` case) | 1 | 380 |
| 4 | `/readyz`: own database reachable, both tracks at expected versions; services never migrate on start-up | chassis | MG-5, MG-6, MG-7, MG-3 (`/readyz` before and after "behind") | `packages/chassis-db/test/readiness.test.ts` | 3, E04 (`chassis-core` health) | 250 |
| 5 | `trx.change`: aggregate declaration, version check and increment in one statement, delete as change, one aggregate per transaction (`{ reason }`, spec OQ-3), `uuidv7()` default | chassis | AG-1, AG-2, AG-3, AG-4, DB-5 (id default) | `packages/chassis-db/test/change.test.ts` | 1, 3 | 350 |
| 6 | `chassis-http`: `ETag` on reads, `If-Match` 428 and 412 mapped from `trx.change` | chassis | AG-5 | `packages/chassis-http/test/etag.test.ts` | 5, E04 (`chassis-http`) | 200 |
| 7 | Idempotency, part 1: `chassis_idempotency` in the chassis track, key scope, plain insert of a 2xx response, short read, replay with headers, 422, 400 | chassis | ID-1, ID-2, ID-3, ID-6 | `packages/chassis-db/test/migrate.test.ts` (ID-1 table shape); `packages/chassis-http/test/idempotency-read.test.ts` | 3, 6 | 380 |
| 8 | Idempotency, part 2: `lock_timeout` 100 ms on the insert (409), `23505` re-read and replay, error rollback leaves the key free, `trx.afterCommit` | chassis | ID-4, ID-5, ID-7 | `packages/chassis-http/test/idempotency-write.test.ts` | 7 | 350 |
| 9 | Route declaration check: POST, PUT, PATCH, DELETE need `idempotent`; `'none'` only on `none-internal` routes and when the service name is `permissions` | chassis | ID-8 | `packages/chassis-http/test/route-declaration.test.ts` (a `permissions`-named fixture service) | 7, E05 (`none-internal` route kind) | 150 |
| 10 | `conformance()`: tenancy checks (global list includes `chassis_idempotency` and the tracking tables), `ETag` / `If-Match` check, route declaration check | chassis | TN-1, TN-2, TN-3, AG-5 (check), ID-8 (check) | `packages/chassis-testing/test/conformance-tenancy.test.ts` with a passing and a broken fixture | 3, 6, 7, 9, E04 (`conformance()`) | 350 |
| 11a | Template v3: `migrations/0001_init.sql`, aggregate, example routes (read with `ETag`, update with `If-Match`, create with a required key), `kysely-types` CI job | chassis | TP-1, DB-5 (types) | template CI: generate a service and run its tests, incl. TN-3's 404 for another tenant's row and AG-2's 412 | 5 to 10 | 350 (also checks the template migration's `uuidv7()` default) |
| 11b | Template v3 CI gates: squawk with the four rules, released-file gate, additive-only gate, each with a failing fixture | chassis | MG-4 (CI gates) | template CI fixtures `migrations-gates.test.ts` | 11a | 300 |
| 12a | `secrets-init` writes a SCRAM verifier file beside each Postgres password file | setpiece | PG-3 (verifier) | `scripts/test/secrets-init-scram.test.ts` | E03 (`secrets-init`, step 1), E04 (`declarations.json`, step 3) | 150 |
| 12b | Generator writes `pg/init.sql` and `pg/hba.d/services.conf`; `pg-init-services` runs it with the verifiers | setpiece | PG-1, PG-2, PG-3 (no plain text), PG-4, PG-5, PG-7 | `platform/generate/test/pg.test.ts`, `test/pg-init.test.ts` | 12a, E05 (generator) | 350 |
| 13 | Generator: `<svc>-migrate` and `pg-init-services` in `compose.services.yaml` (placement, hardening, secrets, order); pool-sum check; no pooler image | setpiece | CP-1, PG-6, DB-4 (sum, no pooler) | `platform/generate/test/compose-services.test.ts`; CI check over `docker compose config` | 1, 12b | 300 |
| 14 | Hash labels (P-4): `${X_HASH:?use scripts/compose}` in `compose.base.yaml`, literal hashes in generated files, reloaded directories exempt; bare `docker compose` fails | setpiece | CP-2 | `test/hash-labels.test.ts`; CI check over `docker compose config` | 13 | 250 |
| 15 | `sample` to template v3 by `copier update`; `scripts/k6-check` with its positive control; the exit command (spec OQ-7) | setpiece | TP-1 (sample), K6-1, exit criterion | `pnpm --filter sample test:conformance`; `scripts/k6-check` on `harry-msi-server` | 11a, 11b, 14, and a chassis release of 5 to 11b to GitHub Packages (changesets, as step 2 set up) | 300 (hand-written lines; lines `copier update` writes are not counted) |

## Open questions carried

- OQ-1: issue 5 skips C0023 A-6 until step 7 adds `trx.publish`.
- OQ-2: the data-migration helper moves to step 7, with its event.
- OQ-3, OQ-5, OQ-7: adopted as proposed in issues 5, 12a and 15.
- Test file names here refine the spec's (`etag.test.ts` for AG-5's route part, `idempotency-read` and `-write` for `idempotency.test.ts`); the requirements are unchanged.
- Issue 12b is near the cap; if it runs over, PG-5 (`pg_hba`) splits out.

## Coverage check

Every spec requirement has an issue: DB-1 to DB-5 (1, 2, 5, 11a, 13), PG-1 to PG-7 (1, 3, 12a, 12b, 13), MG-1 to MG-7 (3, 4, 11b), TN-1 to TN-4 (1, 10, 11a), AG-1 to AG-5 (5, 6, 10, 11a), ID-1 to ID-8 (7, 8, 9, 10), TP-1 (11a, 15), CP-1 and CP-2 (13, 14), K6-1 (15). Nothing from another build step.

## Linear

One issue per row in team OUT, project "E06 · Data and tenancy", with the requirements, named test and "Needs" in its Agent notes section, and "blocked by" relations for the in-epic Needs. Created 26 Nov 2026 after the plan review passed:

| Plan # | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11a | 11b | 12a | 12b | 13 | 14 | 15 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Linear | OUT-111 | OUT-112 | OUT-113 | OUT-115 | OUT-114 | OUT-116 | OUT-117 | OUT-119 | OUT-120 | OUT-122 | OUT-124 | OUT-126 | OUT-118 | OUT-121 | OUT-123 | OUT-125 | OUT-127 |
