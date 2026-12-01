---
phase: 03-tenant-scoped-data
plan: 05
subsystem: chassis-db
tags: [migrations, node-pg-migrate, postgres, cli]
requires: ["03-01"]
provides:
  - "chassis-db: migrate, migrateOptionsFromEnv, MigrationDivergedError, MigrateOptions, MigrateResult"
  - "chassis CLI: chassis migrate [--service <file>] [--dir <service root>]"
  - "chassis track file 0001_idempotency.sql (chassis_idempotency)"
affects: [03-11, 03-17, 03-19, 03-20]
tech-stack:
  added: ["node-pg-migrate@9.0.0"]
  patterns: ["custom .sql loader with noTransaction", "two tracking tables, one process"]
key-files:
  created:
    - chassis:packages/chassis-db/src/migrate/run.ts
    - chassis:packages/chassis-db/src/migrate/sql-loader.ts
    - chassis:packages/chassis-db/migrations/0001_idempotency.sql
    - chassis:packages/chassis-db/test/migrate.test.ts
    - chassis:packages/chassis-db/test/fixtures/migrations/
    - chassis:packages/chassis-core/test/cli-migrate.test.ts
    - chassis:.changeset/03-05-chassis-migrate.md
  modified:
    - chassis:packages/chassis-core/src/cli/main.ts
    - chassis:packages/chassis-db/src/index.ts
    - chassis:packages/chassis-db/package.json
    - chassis:packages/chassis-db/etc/chassis-db.api.md
    - chassis:pnpm-lock.yaml
decisions:
  - "migrate() takes the owner password as an argument (like createDb); migrateOptionsFromEnv reads DB__* variables and /run/secrets/chassis/db-password"
  - "The CLI does not load the service's config file: DbSettings come from DB__* env only, so the migrate container needs no config.yaml"
  - "Migration names in the tracking tables are the file name without .sql (0001_idempotency)"
duration: ~1h
completed: 2026-12-01
status: complete
actuals:
  tokens: 16000
  tasks: 3
  commits: 2
chassis_pr: "Outer-Pale/chassis#21"
chassis_merge_sha: 68aca63bd2d67a7ace1e0c123fa75bc6b940ac06
ci_run_id: 46582531305
---

# Phase 3 Plan 05: chassis migrate Summary

`chassis migrate` applies chassis-db's own files then the service's `migrations/` as `<db>_owner` in one process, revokes tracking-table writes from `<db>_app`, and tolerates a database ahead while refusing a diverged one.

## Delivery

- Chassis PR Outer-Pale/chassis#21, squash-merged to main as `68aca63bd2d67a7ace1e0c123fa75bc6b940ac06`. Feature commit `aef2cc2`, merge of origin/main (03-06's ETag #20 and 03-09's gates #19) `eea9bb0`; the lockfile merged without conflict.
- CI run 46582531305 (branch head `eea9bb0`) green; an earlier run 46582253271 on `aef2cc2` also green. The log shows `✓ test/migrate.test.ts (11 tests)` and `✓ test/cli-migrate.test.ts (5 tests)`.
- `jit:run`: triaged, then skipped. The change's own suites pin the behaviour, and no Docker is available here for generated database tests.

## The command plan 03-11 writes into `<svc>-migrate`

```
chassis migrate --service dist/main.js --dir .
```

Both flags are optional (`--service` defaults to `src/main.ts`, `--dir` to the current directory, which must hold `migrations/`). The container needs `DB__HOST` (and `DB__PORT` and the other `DB__*` settings if they differ from the defaults), the secret file `/run/secrets/chassis/db-password` holding the `<db>_owner` password, and `@outer-pale/chassis-db` installed in the service. The service file is imported to read its name (defineService is captured, nothing starts). Exit 0 on applied or ahead, 1 on a diverged history or any error, with the failed track named in the message (`chassis migrations failed: ...`, `service migrations diverged: ...`). The Dockerfile must ship `migrations/` and the service's compiled main next to `node_modules`.

## What was built

- `sql-loader.ts`: a node-pg-migrate loader for `.sql`. `-- chassis:no-transaction` calls `pgm.noTransaction()` and requires exactly one statement (`statementCount` skips comments, quoted strings and identifiers, dollar-quoted bodies); every other file gets `set local lock_timeout = '5s'; set local statement_timeout = '60s'` first, and the file's own `set local` lines run after and win.
- `run.ts`: `runner` twice with `singleTransaction: false` set explicitly, `checkOrder: true`, `advisoryLockMode: "wait"`; chassis track `chassis_migrations`, then `pgmigrations`. After both tracks, on every run, a `to_regclass`-guarded `revoke insert, update, delete, truncate` from `<db>_app` with names quoted by `format('%I')`. A "Not run migration X is preceding already run migration Y" error is rethrown as `MigrationDivergedError` (with `track`).
- `0001_idempotency.sql`: `-- chassis:global`, then design-checkpoint 4.5's `chassis_idempotency` verbatim.
- CLI: `migrate` in usage and dispatcher; chassis-db resolved from the service with `createRequire` (error "@outer-pale/chassis-db is not installed in this service").

## Checks

`migrate.test.ts` (11): tracer (both tables, chassis `run_on` not after service `run_on`, table owned by `sample_owner`); PG-2 `sample-peer` on `sample_peer`; MG-2 app role can select but insert, delete and truncate are denied on both tables and a second run applies nothing; MG-3 ahead, diverged (throws, row count unchanged, file 0002 not applied) and behind; MG-4 `lock_timeout` records `5s` and `statement_timeout` `1min`; no-transaction `create index concurrently` works; a two-statement no-transaction file is refused before anything runs; `statementCount` unit cases; ID-1 ten columns, types and primary key order. Run locally against a PG16 stand-in (11 pass) and in chassis CI on postgres:18 (11 pass). `cli-migrate.test.ts` (5, no database): stub chassis-db called with the captured name and `--dir`; missing chassis-db exits 1 with the message; diverged and other errors exit 1 with the track named; usage lists `migrate`. `pnpm check` (publint, attw, API Extractor) green for core and db.

## Checkpoints auto-resolved (D-14)

Package legitimacy for `node-pg-migrate@9.0.0` (T-03-SC): approved on `npm view` evidence: repository `git+https://github.com/salsita/node-pg-migrate.git`, modified 2026-10-22, no `install` or `postinstall` script, peers `pg` and `@types/pg` only. pnpm's supply-chain policies passed; no new `allowBuilds` entry.

## Deviations from Plan

**1. [Rule 3 - Blocking] `migrate` takes a `password` and reads settings from the environment.** The plan's signature `migrate({ service, settings, serviceDir })` has no way to carry the owner password, so `MigrateOptions` gains `password`, and a second export `migrateOptionsFromEnv` builds the options from `DB__*` variables and the secret file for the CLI. The CLI calls `migrate(migrateOptionsFromEnv(...))`.

**2. [Rule 1 - Bug] CLI flag parsing for a command with no subcommand.** `main()` takes the second argument as a subcommand, so for `migrate` the first flag landed there and `--service` was missed; the handler parses `[b, ...rest]`. Found by the first run of `cli-migrate.test.ts`.

**3. Test fixture layout.** MG-3 needs two code versions per case, so `ahead/`, `diverged/` and `behind/` hold `old/migrations/` and `new/migrations/`; the other fixtures hold `migrations/` directly. A `tracer/` fixture is the seventh directory next to the six named in the plan.

## Pending (needs the host or later plans)

- Nothing here needed `harry-msi-server`. Plan 03-11 wires the command into the generated `<svc>-migrate` container; plan 03-17 uses the two tracking tables for readiness; plan 03-12 uses `chassis_idempotency`.
- The default privileges that give `<db>_app` DML on tables the owner creates (so on `chassis_idempotency`) come from `pg-init-services` (03-10), as the test fixture does.
- The chassis packages are not released yet; 0.1.4 is plan 03-18.

## Needs Harry: tags

None.

## Known Stubs

None.

## Self-Check: PASSED

Merge SHA `68aca63` is the chassis main squash commit; CI green on postgres:18 with 11 and 5 tests; changeset and API report are in the merge.
