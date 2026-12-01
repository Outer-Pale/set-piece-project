---
phase: 05-permissions
plan: 28
subsystem: platform-ci
tags: [authz, ci, openfga, fga-init, e2e, harness, AUTHZ-01, AUTHZ-02, AUTHZ-04]
requires: ["05-23", "05-26", "05-27"]
provides:
  - "authz workflow: the chain stand-in plus OpenFGA and fga-init on the real fga/fga.mod; edge-auth, permissions and sample as Node processes, no Kong"
  - "platform/e2e/authz/harness.ts: chassis migrate per service, both connectors, a refusable TCP proxy before permissions, a recorder before OpenFGA, person tokens through edge-auth /v1/authorize, two tenants"
  - "four named tests: creator-owns, lost-grant-arrives-by-outbox, cross-tenant-denied, refusal-audit-once-per-minute"
  - "fga workflow on the repository's own fga/ with each service's model test (FGA-MODEL-TEST-OK <svc>)"
  - "05-EXIT-EVIDENCE.md, the CI half"
affects: [05-29, 05-30, 05-31, 05-32, 05-33]
tech-stack:
  added: []
  patterns:
    - "fixtures/secrets-root.mjs: a --import preload that reads /run/secrets/chassis/<name> from E2E_SECRETS, so two services run as processes on one machine with their own secrets (no service code change)"
    - "a vitest globalSetup (authz/harness.ts setup) migrates and starts connectors once; each test file starts and stops its own processes"
key-files:
  created:
    - .github/workflows/authz.yml
    - platform/e2e/vitest.config.ts
    - platform/e2e/authz/harness.ts
    - platform/e2e/authz/creator-owns.test.ts
    - platform/e2e/authz/lost-grant.test.ts
    - platform/e2e/authz/cross-tenant.test.ts
    - platform/e2e/authz/refusal-audit.test.ts
    - platform/e2e/fixtures/secrets-root.mjs
    - .planning/phases/05-permissions/05-EXIT-EVIDENCE.md
  modified:
    - platform/chain/ci/compose.chain.yaml
    - platform/chain/ci/secrets-init.sh
    - .github/workflows/fga.yml
    - platform/e2e/package.json
    - .gitignore
    - .planning/phases/05-permissions/deferred-items.md
  deleted:
    - platform/chain/ci/fga-tree.sh
key-decisions:
  - "The direct grant is cut by a TCP proxy that resets every open and new connection (refuse) and forwards again (pass); sample's uses.permissions.url points at it"
  - "OpenFGA checks are counted by an HTTP recorder in front of OpenFGA (sample's authz.url), not OpenFGA's metrics"
  - "fga-init reads the repository root (/w) and writes the repository's git-ignored generated/fga.env, as on the host; fga-tree.sh and the fixture tree are gone"
  - "Model tests stage a copy of the real fga/ tree next to the test file (model_file: fga.mod), since the CLI refuses .. and absolute paths in fga.mod"
requirements-completed: []
status: complete
completed: 2026-12-01
duration: 45min
commits: 4
plan_head_before: 366db1d321591300d1bd95c609ec91a94949223c
plan_head_after: d2143e2
actuals:
  tokens: 13000
  tasks: 3
  commits: 4
---

# Phase 5 Plan 28: the CI authz job, part 1 Summary

The `authz` workflow and its process harness are built. The four clause tests are written: the creator owns, a lost grant arrives through the outbox, cross-tenant is denied, and refusals are audited once a minute. The `fga` workflow now runs on the repository's real `fga/` tree with sample's model test, and it is green. The `authz` job stops at its install step: the Setpiece workspace cannot be installed without Harry's D-13 grant. So all four clauses are **pending**, recorded with their run ids. None is claimed as proven.

Building the harness turned up a real cross-package bug. chassis-authz sends the service token as `authorization: Bearer`, but chassis-http only reads `x-chassis-internal-token`. Because of this, every direct grant and every revoke from sample gets a 401. Details are under "Blocker found" below.

`commits: 4` covers the three task commits plus this SUMMARY commit. The SUMMARY commit is made after this file is written, so `plan_head_after` is the last task commit.

## Commits (branch claude/out-198-phase-5, pushed)

- `fd4db2f` test(05): the CI authz job and its process harness, with the creator-owns tracer (Task 1)
- `a017923` test(05): the lost grant, cross-tenant and refusal audit clauses in the authz job (Task 2)
- `d2143e2` test(05): fga model tests on the real fga/fga.mod, and the Phase 5 exit evidence (Task 3)

## CI (read through REST `actions/runs?head_sha=`, jobs and job logs; not `gh run`)

- **authz, all three commits: failure at the install step only.**
  - Runs: 46701650710 (fd4db2f), 46701864597 (a017923), 46702384582 (d2143e2).
  - The failed step is exactly `Install the workspace from GitHub Packages (needs the Phase 2 D-13 grant)`, with `Error: ERR_PNPM_NO_LOCKFILE`. The committed `pnpm-lock.yaml` has no workspace importers. Only `lockfile.yml` can resolve it, and it needs the registry grant too. Every later step was skipped.
  - The plan's verify commands for Task 1 and Task 2 take their install-step branch and printed `true` (exit 0).
  - Teardown steps are guarded by `steps.stack.outcome != 'skipped'`, so a stop at install leaves that step as the only failed one.
- **fga 46702384029 (d2143e2): success.**
  - The log shows fga-init twice on the real tree, then `FGA-SAME-IDS ok` and `FGA-ONE-STORE ok`.
  - sample's model test printed `Tests 3/3 passing`, `Checks 9/9 passing` and `ListObjects 1/1 passing`, then `FGA-MODEL-TEST-OK sample`.
  - Task 3's verify exited 0.
  - The earlier fga runs on the real tree were also green: 46701650507 (fd4db2f) and 46701864830 (a017923).
- **chain 46701649991 (fd4db2f, the stand-in changes): success.** That commit added published ports, permissions' Postgres secrets and `permissions_cdc` in Connect. The chain runs for a017923 and d2143e2 were still in progress at the last read. Those commits do not touch the stand-in.
- `generate`, `compose`, `kong`, `realm`, `repo-checks` and the three lint workflows all succeeded on every commit.
- `services` still fails at workflow resolution, with 0 jobs. This is known: the chassis tags and D-13 are missing.

## Named tests and their status

| Test | Status |
|------|--------|
| `creator-owns` | pending: D-13 grant, run 46701650710. It will also fail until the header blocker is fixed. |
| `lost-grant-arrives-by-outbox` | pending: D-13 grant, run 46701864597 |
| `cross-tenant-denied` | pending: D-13 grant, run 46701864597. Logic checked locally (see below). |
| `refusal-audit-once-per-minute` | pending: D-13 grant, run 46701864597. Logic checked locally (see below). |

### Local checks (not CI evidence, recorded so 05-29 and the first real run know what already worked)

- `tsc --noEmit` (strict, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`) over `authz/*.ts` and `vitest.config.ts` exited 0.
- `vitest list` shows `[local] edge-to-sample.test.ts` (4 tests) and `[authz] authz/creator-owns.test.ts`.
- The switch and recorder were run against a local HTTP server:
  - pass gave 200.
  - refuse gave `ECONNRESET`.
  - pass again gave 200.
  - The recorder forwarded the request and recorded the path and body.
- The harness ran against a local Postgres 16 stand-in on 127.0.0.1:5432, with the real `pg/init.sql` and SCRAM files and no Kafka:
  - `chassis migrate` for sample printed "chassis 2 applied, service 2 applied", and for permissions "chassis 2 applied, service 1 applied".
  - edge-auth, permissions and sample all reached `/readyz` 200, through the secrets preload and the env names the harness uses.
  - The create answered 201, and edge-auth issued tokens for both tenants.
  - In a second run, the OpenFGA port was forwarded to chassis-testing's `startFakeOpenFga` (empty tuples):
    - bob got `403 403`, and the recorder saw 2 `/check` calls naming the object.
    - carol (tenant b) got 404, and the check count stayed at 2.
    - The outbox query found exactly 1 `sample.audit.refusal.v1` row for (bob, can_read, the example).
  - The smoke scripts are kept in `.work/p5-28/`. They are not committed.

## Blocker found: the service token header (deferred, needs a chassis fix)

chassis-authz 0.1.7 sends `authorization: Bearer <token>` in two places: `grant.ts:117` and `revoke.ts:200` (chassis main a8f1d79). chassis-http's `internalTokenHook` reads only `x-chassis-internal-token`. In the local run, permissions answered **401** to `POST /v1/grants`, and sample logged `chassis.authz.grant_direct_failed` with `reason: "status 401"`.

I changed the header in the installed `grant.js` only, then reverted it with `cp` from a backup (`grep -c Bearer` = 1 again). With that change, permissions accepted the token and stored the grant. It then answered 503 only because there was no OpenFGA locally.

Consequences:
- `creator-owns` cannot pass. The owner grant arrives only through the outbox, not "at once".
- Every 05-29 revoke clause (failed, retried and forged revoke, and the breaker on unshare) fails the same way.

The fix belongs in the chassis repository and needs a release:
- both files, plus their tests' stub permissions, which accept Bearer;
- a 0.1.x patch release;
- the Setpiece catalog bump.

I did not fix it here: it is outside this plan's repository and files. It is logged in `deferred-items.md` and in 05-EXIT-EVIDENCE.md. **The orchestrator should schedule a chassis fix plan before 05-31.**

## How the stand-in differs from Phase 1 (and from the host)

- It is one Compose network, with no hardening, no `pg_hba` allowlist and no Kong. Published ports were added for the runner's processes: Postgres `127.0.0.1:5432`, Kafka `127.0.0.1:9092` and OpenFGA `127.0.0.1:18080`. The runner's `/etc/hosts` maps `kafka` to 127.0.0.1, because the advertised listener is `kafka:9092`.
- OpenFGA runs on the memory datastore. Phase 1 uses Postgres with `openfga-migrate`.
- The services are Node processes started from `src/main.ts`, not images:
  - `fixtures/listen-port.mjs` moves port 8080 to a free port.
  - `fixtures/secrets-root.mjs` reads each service's own secrets directory under `.work/authz/secrets/` (git-ignored), built from `platform/chain/ci/.secrets/`.
- `chassis migrate` runs from the runner as `<db>_owner`, as each `<svc>-migrate` container would. `sample-connector` runs with `--no-deps`, because its stand-in dependency `sample-migrate` applies `0002_events.sql` by hand. `permissions-connector` has the profile `authz` and depends only on kafka-init and Connect.
- There are two tenants: `dev` from deploy/tenants.yaml, and a test-only `other` (3b1d2c4e-...). Both are written to `.work/authz/tenants.yaml` and to a copy of `platform/index.json` that the processes read through `PLATFORM__INDEX`.
- Keycloak is replaced by chassis-testing's `startTestJwks({ alg: "RS256" })`. Person tokens are minted with the realm's claim shape and go through edge-auth's `/v1/authorize`, as Kong's pre-function would send them.
- fga-init now mounts the repository root read-only at `/w` and writes `generated/fga.env` at the repository root. That file is git-ignored, and the job creates it mode 0777 for uid 65532. On the host, the Phase 1 file mounts `./fga` (HARRY-ACTIONS "Reconcile with Phase 1").

## Deviations from Plan

1. **[Rule 3] A secrets preload, `platform/e2e/fixtures/secrets-root.mjs` (not in the plan's file list).** Every service reads its secrets from the fixed directory `/run/secrets/chassis`. That includes db-password, kafka-password, openfga-key and client-secret, and chassis-events' `KAFKA_PASSWORD_FILE` is fixed too. sample and permissions on one runner need different files at those paths. The plan assumed "secrets directories" were configurable, and they are not. The preload rewrites only reads under that prefix and calls `syncBuiltinESMExports`. It follows the existing `listen-port.mjs` pattern, and no service code changes.
2. **OpenFGA checks are counted by a recorder proxy.** The plan offered OpenFGA's metrics endpoint or the services' check log. The recorder counts per object exactly. The test first proves that the recorder is in sample's path (bob's 403 is checked there) before it asserts that carol's 404 adds no check.
3. **Model tests use a staged copy of the real `fga/` tree, not an absolute `model_file`.** The real CLI refuses `..` and absolute paths in fga.mod (05-23), and 05-17 found the same for a test's `model_file`. The copy is byte for byte, and `model_file: fga.mod` points at it.
4. **`fga-tree.sh` deleted, and its `.gitignore` line removed.** The fixture run added nothing once fga-init reads the real tree: the generator's goldens are checked in `generate`. The fga.yml path change went into Task 1's commit, so `fga` stayed green on every commit.
5. **Teardown steps in `authz.yml` are guarded** by `steps.stack.outcome != 'skipped'`. Without the guard, `compose logs` or `down` after a stop at install could fail too, and an honest pending result would then look like a different failure.
6. **No new devDependencies in platform/e2e.** The harness needs only chassis-testing, @types/node and vitest, which it already had. `pnpm-lock.yaml` is untouched.
7. **The verify commands use `gh api` REST instead of `gh run`.** Noted once here.

## Checkpoints auto-resolved (D-14)

- Tracer feedback gate after Task 1 (auto mode): I re-ran the automated verify on run 46701650710. It took the install-step branch and printed `true`, so I expanded.
- No other checkpoints. No packages were added.

## Pending

- All four authz tests: Harry's D-13 grant, then a registry-resolved `pnpm-lock.yaml` (lockfile.yml), then a green `authz` run that lists each test with ✓.
- The header blocker above (chassis fix and release).
- The 05-27 `testcontainers` risk does not apply to this job: the harness uses Compose, not testcontainers.
- `platform/e2e/edge-to-sample.test.ts` is stale. Run locally, sample exits at start-up. It is recorded in `deferred-items.md`; I only moved it into the vitest project `local`.
- Host half: 05-31.
- Needs Harry: nothing new beyond D-13 (already listed). No tags.

## Known Stubs

None.

## Threat Flags

None beyond the register:
- T-05-73: the evidence file records pending with run ids, and the verify accepts only the named install-step failure.
- T-05-74: secrets are only in the git-ignored `platform/chain/ci/.secrets/` and `.work/authz/`, and `generated/` is git-ignored.
- T-05-75: `cross-tenant-denied`.

The published ports bind to 127.0.0.1 on a throwaway runner only.

## Self-Check: PASSED

All created files exist. Commits fd4db2f, a017923 and d2143e2 are ancestors of HEAD.
