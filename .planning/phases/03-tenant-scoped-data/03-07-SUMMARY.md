---
phase: 03-tenant-scoped-data
plan: 07
subsystem: platform-generator
tags: [postgres, pg_hba, generator, row-isolation]
requires: ["03-02", "03-04"]
provides:
  - "platform/generate/pg.ts: buildInitSql(), buildHba(), checkPoolSum(), PoolSumError"
  - "committed pg/init.sql and pg/hba.d/services.conf"
  - "POSTGRES_RESERVED, DEFAULT_MAX_CONNECTIONS, PG_INIT_SECRETS_DIR in platform-services.ts"
affects: [03-10, 03-11, 03-13, 03-20]
key-files:
  created:
    - platform/generate/pg.ts
    - platform/generate/test/pg.test.ts
    - platform/generate/test/fixtures/pg/
    - platform/generate/test/fixtures/compose.base.maxconn.yaml
    - platform/generate/test/golden/init.sql
    - platform/generate/test/golden/services.conf
    - pg/init.sql
    - pg/hba.d/services.conf
  modified:
    - platform/generate/schema/declarations.v1.json
    - platform/generate/inputs.ts
    - platform/generate/main.ts
    - platform/generate/platform-services.ts
key-decisions:
  - "Reservation: keycloak 20, openfga 10, pgInit 2, pgInitServices 2, monitor 3, superuser 3 = 40 (plan 03-13 writes the same caps into compose.base.yaml)"
  - "Verifier mount path in pg-init-services: /run/secrets/pg-init/<db>_<role>.scram (plan 03-11 mounts there)"
requirements-completed: [DATA-01]
status: complete
commits: 2
plan_head_before: 86e2685
plan_head_after: aaeb3801247ed6bfa8376f4a393f706275867d4a
actuals:
  tokens: 9000
  tasks: 3
  commits: 2
---

# Phase 3 Plan 07: Postgres init SQL and pg_hba allowlist Summary

`pnpm platform:generate` now writes `pg/init.sql` (design-checkpoint 4.3's role and database SQL per service with a `database` declaration, through `format('%I'/'%L') \gexec`, passwords only from `.scram` files) and `pg/hba.d/services.conf` (one line per database and role, no `replication` or `all` line), and fails when pool maximums plus the base reservation reach `max_connections`.

## Commits (branch claude/out-196-phase-3)

- 8c83238 feat(03): generate the Postgres init SQL and pg_hba allowlist, with the pool-sum check (Tasks 1 and 2)
- aaeb380 chore(03): commit the generated pg/init.sql and pg/hba.d/services.conf (Task 3)

CI on aaeb380: generate, compose, kong, edge-check-lint, repo-checks green; realm was still running when checked; `services` fails (pre-existing "workflow file issue", noted in 03-04).

## Checks run

- `pnpm --dir platform/generate test`: 9 files, 113 tests pass (14 new in `pg.test.ts`: tracer, goldens, hyphenated names, no replication line, no password literal, pool sum, max_connections parse).
- `node platform/generate/main.ts --check`: "Generated files are current (7)".
- `git check-ignore -v pg/init.sql pg/hba.d/services.conf`: no output (neither ignored).
- Vendored schema: byte-identical copy of chassis-core `declarations.v1.json` from chassis main (diff showed only the `database` property added).
- `jq -e '.properties.database.properties.poolMax'` exits 0; golden `services.conf` has 0 replication/all lines and 1 `sample_peer_cdc` line.

## Deviations from Plan

**1. [Rule 3 - Blocking] `pnpm platform:generate` prints a pnpm install warning locally** (401 on GitHub Packages: no read:packages token, D-15). The script still runs (`node main.ts`); no code change. CI installs with `GITHUB_TOKEN`.

**2. Fixtures live in `test/fixtures/pg/`** (not `fixtures/declarations/`) so the existing compose and kong goldens, which read `sample.json` without `database`, are untouched.

## Notes

- `compose.base.yaml` does not exist on this branch (Phase 1 branch); `max_connections` falls back to 100 until it does.
- `pg/hba.d/.gitkeep` belongs to Phase 1; not created here.
- `pg/init.sql` holds no service until plan 03-20 declares `database` for `sample`.

## Checkpoints auto-resolved (D-14)

None.

## Needs Harry: tags

None.

## Pending host evidence

None for this plan; plan 03-10 runs the SQL on a real Postgres 18.

## Known Stubs

None.

## Threat Flags

None.

## Self-Check: PASSED

Both commits are ancestors of HEAD; all listed files exist.
