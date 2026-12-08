---
phase: 03-tenant-scoped-data
plan: 20
subsystem: services
tags: [sample, template-v3, copier, chassis-0.1.5, kysely, generator, ci]
requires: ["03-19", "03-18", "03-11", "03-07", "03-10"]
provides:
  - "sample on template v3 (migration, examples aggregate, ETag, If-Match, required Idempotency-Key) on chassis 0.1.5"
  - "pnpm catalog at 0.1.5 with chassis-db, kysely, kysely-codegen, pg; allowBuilds denies ssh2 and cpu-features"
  - "edge-auth routes on the three-value idempotent"
  - "pg/init.sql, pg/hba.d/services.conf, compose.services.yaml, kong.yaml, clients.json carrying sample's database and routes"
  - "services.yml: chassis 0.1.5, MIGRATIONS_BASE_REF, kysely-types job"
affects: [03-21, 03-22]
key-files:
  modified:
    - pnpm-workspace.yaml
    - .github/workflows/services.yml
    - services/sample/ (config, src, test, package.json, fixtures)
    - services/edge-auth/src/routes/{authorize,jwks}.ts
    - contracts/sample/{declarations.json,openapi.yaml}
    - contracts/edge-auth/declarations.json
    - pg/init.sql, pg/hba.d/services.conf, compose.services.yaml, kong/kong.yaml, edge-auth/clients.json
  created:
    - services/sample/migrations/0001_init.sql
    - services/sample/src/db.ts, services/sample/src/db-types.ts
    - services/sample/test/migrations.test.ts
decisions:
  - "Chassis 0.1.5, not the 0.1.4 the plan names (03-19 deviation 1)"
  - "pnpm-lock.yaml not touched: 02-20's lockfile.yml resolves it from GitHub Packages after the D-13 grant"
  - "release.yml stays pinned @v0.1.3 (02-20); the tag does not exist yet"
status: complete
completed: 2026-12-01
plan_head_before: c56d2ec3752a820738c74a0fee10cb046b3a9e78
plan_head_after: d8322a27c0530db01c405b2d9ecbfb2fc73db42e
actuals:
  tokens: 40000
  tasks: 3
  commits: 2
---

# Phase 3 Plan 20: sample on template v3 and chassis 0.1.5 Summary

`sample` now carries template v3 (its own `0001_init.sql` under row-level security, ETag reads, `If-Match` changes, a create that needs an `Idempotency-Key`), `edge-auth` uses the three-value `idempotent`, and the generated platform files hold sample's database, roles, `sample-migrate` and routes. Status is **partial**: the `services` workflow cannot start (no chassis tags, no D-13 grant), so sample's named conformance checks and `kysely-types` are not yet proven in Setpiece CI.

## Commits (branch claude/out-196-phase-3, pushed)

- `9d25bab` feat(03): move sample to template v3 on chassis 0.1.5 (Task 2)
- `d8322a2` feat(03): edge-auth routes declare idempotency, platform files carry sample's database (Task 3)

## Checkpoints auto-resolved (D-14)

- **Task 1, package legitimacy (D-26).** The catalog versions equal the cleared ones. `npm view` printed: kysely 0.29.9 (modified 2026-11-12), kysely-codegen 0.20.0 (2026-02-16), squawk-cli 2.73.0 (2026-11-23), testcontainers 12.2.1 (2026-11-19), pg 8.23.1 (2026-09-30). All exist, all older than the 3-day `minimumReleaseAge`. Cleared earlier by 03-01 (kysely, testcontainers), 03-09 (squawk-cli), 03-10, and the RESEARCH audit (kysely-codegen 0.20.0). `ssh2` and `cpu-features` stay denied under `allowBuilds`; the only build script that ran was protobufjs (already allowed).
- **Tracer gate after Task 2.** The end-to-end verify (named tenancy check in a green `services` run) cannot run: see Pending. Expansion went ahead because the same checks passed in chassis `template-check` run 46589943308 (03-19) and the non-Docker tests pass locally; recorded as pending, not as proven.

## Checks run

- Local, with 0.1.5 tarballs: `edge-auth` `vitest run` 44 passed, 6 skipped; `tsc --noEmit` clean for edge-auth and sample; `eslint .` clean for sample; sample's `auth-config` and `reports` tests 5 passed. `platform/generate` `pnpm test`: pass. `node platform/generate/main.ts --check`: "Generated files are current (7)".
- `test -f services/sample/migrations/0001_init.sql` and `grep 'idempotent: "required"' services/sample/src/routes/example.ts`: both true.
- `jq -e '.database.poolMax == 10' contracts/sample/declarations.json`: true. `cmp` of the vendored declarations schema against the installed chassis-core's: identical. `grep -c sample_app pg/hba.d/services.conf`: 1. `grep -rn "idempotent: false" services/edge-auth/src`: nothing.
- CI on `d8322a2`: `generate` 46590803379, `compose` 46590803366, `kong` 46590803401, `realm` 46590803367, `repo-checks` 46590803655, `edge-check-lint` 46590803493, `data-check-lint` 46590803360: all success. `services` 46590803726: failure at workflow resolution (known: `release.yml@v0.1.3` tag missing).

## Dev-only chassis wiring (nothing committed)

- Worktree `/home/user/chassis-p3-20` at `59f4b86` (0.1.5 packages plus template v3). Remove: `git -C /home/user/chassis worktree remove --force /home/user/chassis-p3-20`. (The older `/home/user/chassis-v0.1.3` and `/home/user/chassis-p3-12` worktrees are not mine.) I also fast-forwarded the `/home/user/chassis` checkout from `7846be5` to `59f4b86` so Copier's source path has template v3.
- `.work/chassis-tarballs-015/` and `.work/chassis-local-015.pnpmfile.cjs` (git-ignored). Install: `pnpm install --no-lockfile --config.pnpmfile=.work/chassis-local-015.pnpmfile.cjs`. `git status` showed nothing under `.work/` and no `pnpm-lock.yaml` change before either commit (T-03-72).

## Copier

`copier update` refused (destination dirty, and the answers file has no `_commit` because the template has no tags). Used `copier recopy --answers-file .copier-answers.sample.yml --defaults --overwrite` from `/home/user/chassis/template`. Overwrites resolved: `services/sample/Dockerfile` restored from HEAD (02-17's `test` stage and `rm -rf /out/test`); `test/fixtures/main.ts` given the database wiring (`database`, `openDb`, `lifecycle`, `createIdempotencyStore`) so the `test` image starts; `test/fixtures/routes.ts` dropped `idempotent: true` on GET routes. 02-17's `auth-config.test.ts` and `reports.test.ts` were kept (not template files) and still pass. `example.test.ts` and `conformance.test.ts` are the template's (they replace 02-17's `/v1/examples/42` test).

## Deviations from Plan

**1. [Rule 3] 0.1.5, not 0.1.4.** Per 03-19's deviation and the dispatch. `services.yml` checks `@0.1.5` and adds chassis-db to the lockfile assertion.

**2. [Rule 3] No `test:conformance` script.** Template v3 has only `test`; conformance and database tests run inside it. `services.yml` keeps `pnpm --filter <svc> test --reporter=verbose` (verbose is in place), so the plan's grep `test:conformance --reporter=verbose` finds 0, not 1. Docker is available on ubuntu-latest, so no change was needed for the database tests.

**3. `grep -c "sample-migrate:" compose.services.yaml` prints 2, not 1:** the service key and `sample`'s `depends_on` line, as 03-11 noted.

**4. [Rule 3] `pnpm-lock.yaml` not updated.** The lockfile is resolved by `lockfile.yml` (02-20) after the D-13 grant; never from tarballs.

**5. [Rule 2] `MIGRATIONS_BASE_REF`** set in the `checks` job (`pull_request.base.sha`, else `origin/main`, with `fetch-depth: 0`) per 03-19's note, since the gate fails on an unknown ref.

**6. `release.yml@v0.1.3` pin kept** (02-20 owns it).

## Pending

- Named-check evidence (`tenancy: tenant first and RLS on` and the ETag, route-declaration and POST/PATCH tests passing by name in Setpiece CI) and `kysely-types`: pending on **02-20** (Harry's D-13 grant, the `lockfile` run, and the chassis tags). The plan's second automated check for Task 2 and the third for Task 3 (green `services` run) cannot pass until then.
- Database tests (`example`, `conformance`, `migrations` files) were not run locally: no Docker (D-03). Host proof is plan 03-21.
- The Docker build of the sample image with the new Dockerfile output was not run.

## Needs Harry: tags

No new tags from this plan. Still needed for `services` to start: `v0.1.3` (release.yml pin), plus the 03-18/03-19 tags (`v0.1.4`, `v0.1.5`, `template-v3`) listed earlier; nothing here depends on those three.

## Known Stubs

None.

## Threat Flags

None. T-03-72: nothing under `.work/` or in `pnpm-lock.yaml` was staged. T-03-73: tenancy conformance is wired and passes in chassis template-check; Setpiece CI proof pending as above. T-03-74: edge-auth tests and `tsc` pass on 0.1.5, `idempotent: "none"` only on its `none-internal` route.

## Self-Check: PASSED

Commits `9d25bab` and `d8322a2` are on `origin/claude/out-196-phase-3`; `services/sample/migrations/0001_init.sql`, `pg/init.sql` and `contracts/sample/declarations.json` exist.

## Closed (7 Dec 2026)

The pending items are now proven in Setpiece CI on `dfda4fc` (branch at chassis 0.1.11, the same version as Phase 2):

- `services` run 47931918256: success. Job `checks (sample)` 147022436249 passes 25 of 25 tests, including `tenancy: tenant first and RLS on`, `tenancy: another tenant's row is 404`, `etag: read sends ETag`, `etag: If-Match 428 and 412`, `routes: create and change declare idempotency`, and the example tests for 400, replay, 428/412 and the cross-tenant 404. `kysely-types` 147022379643: success.
- `generate` 47931938020, `compose` 47931938142: success on the same commit.
- The database tests ran on GitHub's Docker runners; the host proof is still plan 03-21.
