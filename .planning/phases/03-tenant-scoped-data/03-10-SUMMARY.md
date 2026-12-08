---
phase: 03-tenant-scoped-data
plan: 10
subsystem: platform-generator
tags: [postgres, testcontainers, pg_hba, scram, ci]
requires: ["03-07", "03-04"]
provides:
  - "platform/generate test:db: PG-1 to PG-5 on postgres:18 in CI"
affects: [03-13]
key-files:
  created:
    - platform/generate/test/pg-init.test.ts
    - platform/generate/test/fixtures/pg/base/pg_hba.conf
    - platform/generate/vitest.config.ts
  modified:
    - platform/generate/package.json
    - platform/generate/pnpm-workspace.yaml
    - platform/generate/pnpm-lock.yaml
    - .github/workflows/generate.yml
key-decisions:
  - "Default test script excludes pg-init via --exclude on the CLI, so test:db is exactly `vitest run test/pg-init.test.ts`"
  - "The test uses buildInitSql and buildHba (what generate() calls), not generate(): generate() rejects the sample and sample-peer fixtures' shared route"
requirements-completed: [DATA-01]
status: complete
commits: 4
plan_head_before: aebdb00207898f4d0892df41e43cbdc747182c15
plan_head_after: 6f0bf2ff318932e412f650a369ddd67a14ecf627
actuals:
  tokens: 14000
  tasks: 3
  commits: 4
---

# Phase 3 Plan 10: pg-init-services proven on Postgres 18 Summary

The generated `pg/init.sql` and `pg/hba.d/services.conf` run on a real `postgres:18` Testcontainer in Setpiece CI: 9 cases pass, none skipped, covering PG-1 to PG-5.

## Commits (branch claude/out-196-phase-3)

- c38a0a7 test(03): run pg/init.sql on Postgres 18 and prove PG-1 to PG-5 in CI (Tasks 2 and 3)
- 861cdb2 test(03): show the container log when Postgres fails to start
- 4ebfc82 test(03): pg_hba include_dir takes an unquoted directory
- 6f0bf2f test(03): read the Postgres log through a log consumer

CI proof: `generate` run 46583330532 on 6f0bf2f is green and its log has `test/pg-init.test.ts (9 tests) 15961ms`, no skipped count.

## Cases (9)

Tracer (init runs, `sample_app` connects with `pg` and `select current_user` gives `sample_app`); PG-1 second run exits 0 and role, database, grant and default-ACL snapshots are equal; PG-3 six roles hold `SCRAM-SHA-256$` verifiers, and with `log_statement=all` no password file content is in the log; PG-4 (four cases) no create, owns nothing, no BYPASSRLS or superuser, cannot reach `sample_peer`, PUBLIC has no connect or schema create, default privileges work for a table `sample_owner` makes; PG-5 `sample-peer` added to a running container connects with the same `pg_postmaster_start_time()`, `sample_cdc` cannot reach `sample_peer`, and `pg_hba_file_rules` has 0 replication rules. With no container runtime `beforeAll` throws and every case fails (seen locally: "Could not find a working container runtime strategy").

## Checks run

- `pnpm --dir platform/generate test`: 9 files, 113 tests pass without Docker.
- `pnpm --dir platform/generate test:db` locally: fails with no runtime, as required.
- `tsc --noEmit --strict` on the test file: clean.
- CI as above.

## Deviations from Plan

**1. [Rule 3 - Blocking] `allowBuilds` also needs `protobufjs: false`.** With only `ssh2` and `cpu-features` denied, `pnpm add` failed with `ERR_PNPM_IGNORED_BUILDS` for `protobufjs@7.6.6` (a transitive dependency of testcontainers, version-check postinstall only). Denied it with the same reviewed comment. Not alarming: it is listed, denied, and nothing runs.

**2. [Rule 1 - Bug, finding for plan 03-13 and Phase 1] `include_dir 'hba.d'` is wrong in pg_hba.conf.** design-checkpoint 4.3, E03 spec and plan, and 03-13's plan write the base line quoted. Postgres 18 reads the quotes as part of the name, logs `could not open configuration directory "/etc/pg/'hba.d'"` and refuses to start. The unquoted `include_dir hba.d` works (the fixture and CI prove it). Plan 03-13 (and Phase 1's base `pg_hba.conf`, if committed with quotes) must use the unquoted form. Design records not edited here.

**3. Test builds its SQL with `buildInitSql`/`buildHba` rather than `generate()`.** `generate()` fails on the two fixtures' shared route (`GET /v1/examples/{id}`) in `buildClients`. These two builders are exactly what `generate()` calls for these files, so the SQL tested is the generated SQL.

**4. Tests connect through `psql -h 127.0.0.1` inside the container** (loopback is in `samenet`), except the tracer, which uses the `pg` client over the mapped port. Both worked in CI.

No defect found in the generated SQL (`pg.ts` unchanged).

## Checkpoints auto-resolved (D-14)

- Task 1, package legitimacy: `npm view testcontainers@12.2.1 repository.url` and `npm view @testcontainers/postgresql@12.2.1 repository.url` both print `git+https://github.com/testcontainers/testcontainers-node.git`, version 12.2.1 (12.2.2 avoided, the `too-new` SUS one). Approved. 03-01's record was not used.

## Needs Harry: tags

None.

## Pending host evidence

None.

## Known Stubs

None.

## Threat Flags

None.

## Self-Check: PASSED

All four commits are ancestors of HEAD; test file, fixture, config and workflow step exist; `jq -r '.scripts["test:db"]'` prints `vitest run test/pg-init.test.ts`; `grep -c test:db .github/workflows/generate.yml` is 1.
