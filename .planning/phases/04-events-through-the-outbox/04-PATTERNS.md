# Phase 4: Events through the outbox - Pattern Map

**Mapped:** 2026-12-01
**Files analyzed:** 34 new or modified (chassis 19, Setpiece 15)
**Analogs found:** 27 exact or role-match / 34; 7 have no analog
**Tracked-source gate:** every analog below is in `git ls-files` territory of its repo (no `.gsd` mirrors exist in either tree). Paths prefixed `chassis:` are in `/home/user/chassis`, the rest in `/home/user/set-piece-project`. Caveat: Phase 1 files (`compose.base.yaml`, `kafka/`, `scripts/up`, `scripts/secrets-init`, `scripts/compose`) are NOT on this branch, so nothing below can be copied from them; use the contract in CONTEXT D-01.

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `chassis:packages/chassis-db/migrations/0002_events.sql` | migration | CRUD (DDL) | `chassis:packages/chassis-db/migrations/0001_idempotency.sql` | exact |
| `chassis:packages/chassis-db/src/tx.ts` (extension seam, `trx.create`) | service | request-response | itself (`makeTx`) | modify |
| `chassis:packages/chassis-db/src/change.ts` (results list on `ChangeState`, `runCreate`) | service | CRUD | itself (`runChange`/`runDelete`) | modify |
| `chassis:packages/chassis-db/src/migrate-data.ts` (D-11 helper) | utility | batch | `chassis:packages/chassis-db/src/change.ts` | partial |
| `chassis:packages/chassis-db/src/session.ts` (`db.session`, locked client) | utility | event-driven | `chassis:packages/chassis-db/src/pool.ts` | role-match |
| `chassis:packages/chassis-events/src/envelope.ts` | model | transform | `chassis:packages/chassis-db/src/idempotency.ts` (TypeBox + db row) | partial |
| `chassis:packages/chassis-events/src/events.ts` (`events(...)`, publish/audit/command) | service | CRUD | `chassis:packages/chassis-db/src/change.ts` | role-match |
| `chassis:packages/chassis-events/src/consumer/*.ts` | service | event-driven | none | no analog |
| `chassis:packages/chassis-events/bin/redrive.js` | utility (CLI) | batch | `chassis-core/bin/chassis.js` (migrate subcommand) | role-match |
| `chassis:packages/chassis-core/src/declarations/*` + `schema/declarations.v1.json` (additive `events`) | config | transform | the Phase 3 `database` field addition (03-02) | exact |
| `chassis:packages/chassis-core/src/platform-index.ts` | utility | file-I/O | `chassis-core` config loader | role-match |
| `chassis:packages/chassis-testing/src/schema-gates.ts` (+ `schema-compat.ts`) | test utility | batch | `chassis:packages/chassis-testing/src/migration-gates.ts` | exact |
| `chassis:packages/chassis-testing/src/postgres.ts` (`<db>_cdc`, `wal_level`) | test utility | CRUD | itself | modify |
| `chassis:packages/chassis-testing/src/kafka.ts`, `outbox-assert.ts` | test utility | event-driven | `postgres.ts` (lazy-import Testcontainer) | role-match |
| `chassis:packages/chassis-testing/src/conformance*.ts` (event checks, global table list) | test | request-response | `chassis-testing/src/conformance-tenancy.ts` | exact |
| `chassis:packages/chassis-eslint-config/index.js` (+ test fixture) | config | transform | same file, `no-restricted-imports` + `test/no-raw-db.test.mjs` | exact |
| `chassis:template/services/{{name}}/src/events/example.ts` and v4 edits to `routes/example.ts`, `db.ts`, `main.ts.jinja`, `declarations.json.jinja`, `copier.yml` | component | CRUD | v3 template files | exact |
| `chassis:.github/workflows/release.yml` (Pages job, schema gate) | config | batch | existing `release.yml` | modify |
| `platform/generate/connect.ts` | utility | transform | `platform/generate/pg.ts` (`buildInitSql`) | exact |
| `platform/generate/kafka-init.ts` | utility | transform | `platform/generate/pg.ts` | exact |
| `platform/generate/platform-index.ts` | utility | transform | `platform/generate/pg.ts` `buildHba` | role-match |
| `platform/generate/compose.ts` (`<svc>-connector`, secrets) | config | transform | `compose.ts` `migrateEntry` / `pgInitEntry` | exact |
| `platform/generate/main.ts`, `inputs.ts`, `schema/declarations.v1.json` | config | transform | themselves | modify |
| `platform/generate/test/{connect,kafka-init,...}.test.ts` + `golden/` | test | transform | `platform/generate/test/pg.test.ts` | exact |
| `scripts/db-secrets.mjs` -> add `svc-<name>` Kafka passwords (or `kafka-secrets.mjs`) | utility | file-I/O | `scripts/db-secrets.mjs` | exact |
| `platform/images/init/*` (connector scripts, Dockerfile) | utility | request-response | none (shell: `scripts/data-check` for style) | partial |
| `.github/workflows/init-image.yml`, `.github/workflows/chain.yml` | config | batch | `.github/workflows/compose.yml`, `generate.yml` | role-match |
| `platform/chain/*.test.ts` (host chain test) | test | event-driven | `platform/e2e/edge-to-sample.test.ts` | role-match |
| `scripts/slot-recovery` + `docs/slot-recovery.md` | utility | batch | `scripts/data-check` | role-match |
| `services/sample/**` (recopy to v4) + `test/schemas.test.ts` | component/test | CRUD | `services/sample/test/migrations.test.ts` | exact |
| `contracts/sample/schemas/**`, `asyncapi.yaml` | config | file-I/O | `contracts/sample/declarations.json` | partial |
| `services/sample-sink` (command-subscriber fixture) | component | event-driven | `services/sample` / `sample-peer` | role-match |

## Pattern Assignments

### `chassis:packages/chassis-db/migrations/0002_events.sql` (migration, DDL)
**Analog:** `0001_idempotency.sql` lines 1-5, 7-18.
```sql
-- chassis:global
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table chassis_idempotency ( ... primary key (...) );
```
Copy the header verbatim (the `-- chassis:global` marker is what `markedGlobalTables` reads; the timeouts satisfy squawk's `require-*-timeout`). Every `create table` needs the marker once per file. Role grants for `<db>_cdc` and the Pitfall-2 revoke use a `do $$ ... format('%I', current_database() || '_app')` block (RESEARCH Pitfall 2). Index creation on a new table in a transaction is fine; `create index concurrently` is only required on existing tables, but check against `ENFORCED_RULES` (`require-concurrent-index-creation`) by running `migrationGates` on this file in chassis tests.

### `chassis:packages/chassis-db/src/tx.ts` + `change.ts` (extension seam, A-6, `trx.create`)
**Analog:** itself. Insertion points:
- `TrxExtras` interface (tx.ts 6-17): add `create(agg, row)`; keep `Object.assign(trx, extras)` (tx.ts ~90).
- State: `const state: ChangeState = { claimed: undefined }` (tx.ts ~79) -> add `results: Array<{aggregate,id,version,published:boolean}>`; `runChange`/`runDelete` push to it (change.ts after the `returningAll()` call).
- Seam call order inside `kysely.transaction().execute` (tx.ts ~89-96): `hooks.before` -> `fn(handle)` -> `hooks.after` -> **new `extension.beforeCommit`** -> commit. Extension `attach` runs right after `Object.assign`.
```ts
const handle = Object.assign(trx, extras) as Trx<DB>;
if (typeof hooks?.before === "function") await hooks.before(handle);
const value = await fn(handle);
if (typeof hooks?.after === "function") await hooks.after(handle, value);
```
- Message context: `TxContext` is structural (`caller.tenant` only); read extra info from `Symbol.for("chassis.message")` the same way `DEADLINE`/`HOOKS` symbols are read (tx.ts 49-50, 63-65). Do not import chassis-events (D-07).
- Error shape for A-6: copy `VersionConflictError`'s `[PROBLEM]` symbol pattern (change.ts 7-24) so the error maps to a Problem.
- `trx.create` must set `version = 1` and return `{ version: 1, row }` like `runChange`'s `ChangeResult`; it also calls `claim(state, agg, id, options)` (change.ts 55-67) so the one-aggregate rule still holds.
- `db.session` (locked client for `outsideTransaction`): `pool` is already exposed (`pool.ts`, `readonly pool: pg.Pool`); the raw-db lint forbids `pg` outside chassis-db, so the helper lives here.

### `chassis:packages/chassis-events/src/events.ts` / `envelope.ts` (service, CRUD)
No same-role analog; closest are `change.ts` (Kysely insert in the caller's transaction, typed errors with `[PROBLEM]`) and `chassis-db/src/idempotency.ts` (a chassis table written inside `db.tx`). Use `typebox` (`import Type from "typebox"`, as the template routes do) and `typebox/schema` `Compile` for the validators (RESEARCH). `package.json`: depend on `chassis-core` and `chassis-db`; copy `chassis-events/package.json` as-is and add `@platformatic/kafka` exact `2.19.0`. Replace the placeholder in `src/index.ts` ("Placeholder export so the package builds...").

### `chassis:packages/chassis-events/src/consumer/*` (event-driven)
**No analog.** Use RESEARCH Patterns 3-5 and design-checkpoint §4.2 steps 1-4. Reuse for pieces: `db.tx` with a message context (tx.ts), reporter `ContextKind "message"` (`chassis-core/src/report/reporter.ts:10`), log codes `chassis.<area>.<snake_case>` (02-06). Remember: no seek/pause in the client; process serially, commit offset after the DB commit.

### `chassis:packages/chassis-testing/src/schema-gates.ts` (test utility, batch)
**Analog:** `migration-gates.ts`. Copy the shape:
- Exported rule lists plus gate-name union and result types (lines 11-60):
```ts
export type MigrationGate = "squawk" | "additive-only" | "released-file-changed" | "file-name" | ... | "base-ref";
export interface MigrationFinding { readonly file: string; readonly gate: MigrationGate; readonly rule?: string; readonly message: string; }
export interface MigrationGatesOptions { readonly dir: string; readonly baseRef?: string; }
```
- baseRef semantics: required inside a git repo, gate skipped outside git (doc comment lines 53-58). Reuse the same `spawnSync("git", ...)` approach in the file for the merge-base tree.
- Export from `src/index.ts` the way `migrationGates` is (last two lines of index.ts) and regenerate `etc/chassis-testing.api.md`.
**Test analog:** `chassis-testing/test/migration-gates.test.ts` lines 9-35: `tempRepo()` (cp fixture, `git init`, commit base), `outsideGit()` for non-git cases, one fixture directory per red rule under `test/fixtures/migration-gates/fail-*` with a `pass` fixture. Mirror as `test/fixtures/schema-gates/{pass,fail-edited,fail-removed-prop,fail-new-required,fail-needs-major}`.

### `chassis:packages/chassis-testing/src/postgres.ts` (modify)
Add inside the per-service loop (lines ~58-66) the `<db>_cdc` role and grant lines, and an option on `StartTestPostgresOptions` (line 28) that passes `-c wal_level=logical` to `new PostgreSqlContainer("postgres:18")` (line 43; Testcontainers `.withCommand([...])`). Keep `testcontainers` lazily imported (`await import(...)`, line 42). New `kafka.ts` copies this lazy-import and `stop()` shape but uses `GenericContainer("apache/kafka:4.4.0")` (RESEARCH Pitfall 3).

### `chassis:packages/chassis-testing/src/conformance-tenancy.ts` (modify)
Line 18: `export const CHASSIS_GLOBAL_TABLES = ["chassis_idempotency", "chassis_migrations", "pgmigrations"]` gains `chassis_outbox, chassis_heartbeat, chassis_inbox, chassis_parked, chassis_delivery`. New event checks go next to the `check*` functions exported in `index.ts` (lines 5-20) and each needs a passing and a broken fixture; wire into `conformance()` via an option like the existing `database`/`aggregate` options (03-16).

### `chassis:packages/chassis-eslint-config/index.js` (config)
**Analog:** same file. Add a second `paths` list for Kafka clients with its own message, parallel to `rawDb`:
```js
"no-restricted-imports": ["error", { paths: ["pg","pg-pool","postgres"].map((name) => ({ name, message: rawDb })) }],
```
Note that the config is one flat array entry; chassis-events itself must be linted with an override that lifts the restriction (the rule applies to consumers of the shared config; check how chassis-db handles `pg` today). **Test analog:** `test/no-raw-db.test.mjs` lines 1-25 (`ESLint` with `overrideConfigFile: true`, `lint("imports-pg.ts")`, assert one `no-restricted-imports`). Add `test/fixtures/imports-kafka.ts` and `test/no-kafka-import.test.mjs`; `clean.ts` must still pass.

### `chassis:packages/chassis-core` declarations additive `events` (config)
Follow Phase 3's `database` addition: edit `chassis-core/src/declarations/schema.ts` and `schema/declarations.v1.json` (`additionalProperties: false` at every level), then copy the JSON byte-for-byte to `/home/user/set-piece-project/platform/generate/schema/declarations.v1.json` (must stay identical; 03-07 summary). Setpiece's `Declarations` type in `platform/generate/inputs.ts` lines 15-26 gains `events?: {...}` (mirror how `database?: { poolMax: number }` is typed there). Keep `schemaVersion: 1`.

### `chassis:template/` v4 (component, CRUD)
**Analogs:** `template/services/{{name}}/src/db.ts` (aggregate + `openDb`), `src/routes/example.ts` (POST/PATCH/DELETE handlers using `db().tx(request, async (trx) => ...)`). Core pattern to extend, lines in `changeExample`:
```ts
return db().tx(request, async (trx) => {
  const changed = await trx.change(examples, id, expected, () => ({ name }));
  setEtag(reply, changed.version);
  return { id, name, version: changed.version };
});
```
Add `await trx.publish(changed, "sample.example.changed.v1", {...})` after each of create (`trx.create`), change, delete. `openDb` in `db.ts` gains `extensions: [events({...})]` in `createDb` options. `declarations.json.jinja` gains the `events` block (keys sorted, as the existing file is). `copier.yml` gains the schema-base-URL answer, following the `name` question's `type/help/validator` shape. Also add `test/schemas.test.ts.jinja` modelled on `test/migrations.test.ts.jinja`. Register new template files in `.github/scripts/scratch-workspace.sh` catalog.

### `platform/generate/connect.ts` and `kafka-init.ts` (utility, transform)
**Analog:** `platform/generate/pg.ts`. Copy:
- Imports and the `withDatabase` filter style (pg.ts 1-12): `import type { Declarations } from './inputs.ts'; import { dbName } from './db-name.ts';` plus a `withEvents(declarations)` filter on `d.events !== undefined`.
- Pure builder, `declarations -> string`, header comment `-- Generated by ...Do not edit.` (pg.ts `buildInitSql`, lines 51-60); for JSON use `emitJson` from `./emit.ts` (as `main.ts` does for realm files).
- Refusal errors as small classes (pg.ts `PoolSumError`, lines ~76-82): add `ReservedAggregateError` for an aggregate named `audit` and for a service named `problems`.
Register in `generate()` in `main.ts` next to the pg files (lines 33-37):
```ts
files.set('pg/init.sql', buildInitSql(declarations));
files.set('pg/hba.d/services.conf', buildHba(declarations));
files.set('compose.services.yaml', buildCompose(declarations, readFile));
```
Add `files.set('connect/<svc>.json', ...)` per service, `files.set('kafka/init.sh', ...)`, `files.set('platform/index.json', ...)`. **Order matters**: `compose.services.yaml`'s `readFile` resolves hash inputs from `files`, so new hashed inputs (`platform/index.json`, `connect/<svc>.json`) must be set BEFORE `buildCompose`.
**Tests:** `test/pg.test.ts` lines 12-45: `fixture()`/`load()` helpers, a `golden(n, out)` helper that writes when `UPDATE_GOLDEN` is set, `describe('tracer: ...')`, `describe('golden files')`, `describe('names (PG-2)')` with `sample-peer` hyphen case. Add fixtures under `test/fixtures/events/` and goldens `golden/connect-sample.json`, `golden/kafka-init.sh`, `golden/platform-index.json`. Update `compose.services.yaml` golden.

### `platform/generate/compose.ts` additions (`<svc>-connector`, secrets)
**Analog:** `migrateEntry` (compose.ts ~60-75) and `pgInitEntry` (~90-110):
```ts
function migrateEntry(d: Declarations): Record<string, unknown> {
  return { image: `\${${imageVar(name)}:?}`, restart: quoted('no'), networks: ['services'],
    depends_on: { [PG_INIT_SERVICES]: { condition: 'service_completed_successfully' } },
    ...hardening('256m'), logging: logging(`${name}-migrate`),
    secrets: [{ source: `${dbName(name)}_owner`, target: DB_PASSWORD_TARGET }] };
}
```
`<svc>-connector`: same shape, `image: '${IMAGE_INIT:?}'`, `networks: ['data']`, `depends_on` `kafka-init` and `<svc>-migrate` completed, `connect` healthy, bind-mount of `connect/<svc>.json` read-only plus `labels: { [HASH_LABEL]: configHash([...], readFile) }` (pgInitEntry's `volumes`/`labels` lines). In `entry()` (the service itself) add `depends_on[`${name}-connector`] = { condition: 'service_completed_successfully' }` next to the existing `-migrate` line, the `platform/index.json` read-only mount, and `svc-<name>` Kafka secret via `secrets.push({ source, target: `${SECRET_DIR}/kafka-password` })` following the `db-password` push. `imageVar` and `quoted` exist; add `IMAGE_INIT` handling to `.github/workflows/compose.yml` env (currently dummy `IMAGE_SAMPLE` etc.) or `docker compose config` fails.
**Tests:** `test/compose-services.test.ts`, `test/compose-secrets.test.ts`, golden `test/golden/compose.services.yaml`.

### `scripts/db-secrets.mjs` -> Kafka passwords
**Analog:** itself, `dbSecrets({ secrets, root })` lines 21-46: `readDeclarationFiles(root)`, `JSON.parse(file.text)`, `if (!d.database) continue`, `writeSecret(path, value)` with mode 0o444, `fresh` check for idempotency, returns written names, never prints a password. Copy for `svc-<name>` (skip when `!d.events` / no subscriptions) with SCRAM only if Kafka needs a verifier. Tests live in `scripts/test/` (run via `node --test scripts/test/`, per `generate.yml`).

### `platform/images/init/` connector scripts and tests
No shell-script test analog for stub REST; use `scripts/data-check` for style (`#!/usr/bin/env bash`, `set -euo pipefail`, heredoc `usage()`, PASS/FAIL printing, never print secrets) and `.github/workflows/data-check-lint.yml` / `edge-check-lint.yml` for how shell scripts are linted in CI. Stub Connect REST in plain Node under `node --test` like `scripts/test/`.

### CI workflows (`init-image.yml`, `chain.yml`)
**Analogs:** `.github/workflows/compose.yml` (permissions `contents: read`, `timeout-minutes`, dummy `IMAGE_*` env, `docker compose --project-directory . -f BASE -f file config`) and `generate.yml` (SHA-pinned actions with version comments; copy the checkout/pnpm/setup-node block exactly):
```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
  with: { persist-credentials: false }
- uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1
- uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
  with: { node-version-file: .node-version }
```
For anything installing chassis packages copy the `services.yml` install job (`packages: read`, `NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`, `registry-url: https://npm.pkg.github.com`, `scope: "@outer-pale"`). The init-image workflow additionally needs `id-token: write`, `packages: write`; no tracked analog for cosign, use RESEARCH/E07 G-8. Note `services.yml` still calls `release.yml@v0.1.3` which does not exist (03-20): the Pages job must be called by full SHA (D-16). `compose.yml` comment "Plan 02-21 switches BASE to the real compose.base.yaml" (Phase 1 file absent on this branch).

### `platform/chain/*.test.ts` (host chain test)
**Analog:** `platform/e2e/edge-to-sample.test.ts`: `vitest` (`afterAll/beforeAll/describe/expect/it`), `@outer-pale/chassis-testing` helpers, `const here = (p) => fileURLToPath(new URL(p, import.meta.url))`, `WORK = ${ROOT}.work/e2e/`, spawn helper with `Proc { child, port, output }` and no cross-service source imports (ADR 0002). Host exec via `scripts/compose exec` as in `scripts/data-check` (`COMPOSE` env, default `scripts/compose`, `DATA_DB`). Package.json: copy `platform/e2e/package.json`. One named `it` per E07 clause.

### `services/sample` (recopy to v4) and `contracts/sample/`
**Analog:** `services/sample/test/migrations.test.ts` for the schema gate test, same env-var convention:
```ts
const baseRef = process.env["MIGRATIONS_BASE_REF"] ?? "HEAD";
const result = migrationGates({ dir: "migrations", baseRef });
expect(result.findings).toEqual([]);
```
New `test/schemas.test.ts`: `schemaGates({ dir: "../../contracts/sample/schemas", baseRef: process.env["SCHEMAS_BASE_REF"] ?? "HEAD" })`. Also set `SCHEMAS_BASE_REF` wherever `MIGRATIONS_BASE_REF` is set in `.github/workflows/services.yml`.

## Shared Patterns

### Generated file + golden + `--check`
**Source:** `platform/generate/main.ts` `generate()` / `run()` (lines 13-80). Every new generated artefact is a `Map` entry; `pnpm platform:generate --check` (run by `generate.yml`) fails on missing or differing files; write goldens with `UPDATE_GOLDEN=1`.
**Apply to:** `connect/*.json`, `kafka/init.sh`, `platform/index.json`, compose changes.

### Hardening and hash label on every generated container
**Source:** `compose.ts` `hardening('256m')`, `logging(tag)`, `HASH_LABEL = 'setpiece.config-hash'`, `configHash(paths, readFile)` (sha256 over path, length and body).
**Apply to:** `<svc>-connector`, init image container.

### Secrets
**Source:** `compose.ts` `SECRET_DIR = '/run/secrets/chassis'`, `DB_PASSWORD_TARGET = ${SECRET_DIR}/db-password`: one fixed target path, different source per container. Kafka password goes at `${SECRET_DIR}/kafka-password` the same way.
**Apply to:** every service with subscriptions, `kafka-init`, `connect` extensions.

### Gate proven red on a fixture
**Source:** `chassis-testing/test/migration-gates.test.ts` and `chassis-eslint-config/test/no-raw-db.test.mjs`.
**Apply to:** `schemaGates`, Kafka import lint, A-6 check, conformance event checks (each with passing and broken fixture).

### Chassis package change hygiene
API reports (`packages/*/etc/*.api.md`, api-extractor), changeset per package (patch, 0.1.x), `pnpm` catalog entries for new deps (`@platformatic/kafka` exact 2.19.0, behind `checkpoint:human-verify`), `strictDepBuilds`/`allowBuilds`.

### Typed errors carrying a Problem
**Source:** `change.ts` lines 7-24: `readonly [PROBLEM] = { status, code, retryable? } as const` with `const PROBLEM = Symbol.for("chassis.problem")`.
**Apply to:** `ChangeWithoutEventError`, undeclared type refusal, invalid payload.

### Test Postgres fixture
**Source:** `startTestPostgres({ services })` returns `{ host, port, password, services: { [name]: { database, owner, app } }, admin(sql, db), stop }`.
**Apply to:** all chassis-db/chassis-events integration tests.

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `chassis-events/src/consumer/*` (loop, delivery count, parking, retry, redrive, outside-tx) | service | event-driven | No Kafka consumer exists anywhere; use RESEARCH Patterns 3-5 and design-checkpoint §4.2 |
| `chassis-testing/src/schema-compat.ts` | utility | transform | No JSON Schema diff exists; RESEARCH Pattern 7 (structural checker, fail closed on unknown keywords) |
| `chassis-testing/src/kafka.ts` | test utility | event-driven | Only Postgres Testcontainer exists; copy its lazy-import shape, use `GenericContainer` |
| `platform/images/init/*` and cosign signing workflow | utility/config | request-response | No image-building workflow in Setpiece tracked tree beyond `scripts/build-local`; `chassis:.github/workflows/base-image.yml` is the nearest for GHCR push (not read in detail, check before planning) |
| Pages job | config | batch | No Pages job exists in either repo; extend `chassis:.github/workflows/release.yml` |
| `kafka/init.sh`, `kafka/start.sh`, `compose.base.yaml` extensions | config | transform | Phase 1 files are not on this branch; follow D-01/D-18 text, reconcile when Phase 1 merges |
| Slot-recovery script and chain override | utility | batch | Only `scripts/data-check` for style |

## Metadata

**Analog search scope:** `chassis:packages/{chassis-db,chassis-events,chassis-testing,chassis-eslint-config}`, `chassis:template`, `chassis:.github`, Setpiece `platform/generate`, `platform/e2e`, `scripts`, `.github/workflows`, `services/sample`.
**Files read:** about 22 (tx.ts, change.ts partial, migrations 0001, migration-gates.ts partial, its test partial, postgres.ts, testing index.ts, eslint index.js and test, db.ts, routes/example.ts, declarations.json.jinja, copier.yml, pg.ts, main.ts, compose.ts, inputs.ts, platform-services.ts, db-secrets.mjs, pg.test.ts, workflows generate/compose/services, data-check, e2e test, sample migrations test).
**Not read:** chassis `release.yml`, `base-image.yml`, `chassis-core` declarations schema.ts and `bin/chassis.js`, `chassis-db/src/idempotency.ts`, `pool.ts` bodies; the planner should open these before editing. RESEARCH.md lines 390-708 (Pitfalls 4+, OQs, validation architecture) were also not read here.
**Pattern extraction date:** 2026-12-01
