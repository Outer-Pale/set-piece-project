---
phase: 05-permissions
plan: 29
subsystem: platform-ci
tags: [authz, ci, openfga, breaker, revoke, e2e, harness, AUTHZ-01, AUTHZ-03, AUTHZ-04, RES-04]
requires: ["05-28", "OUT-328"]
provides:
  - "five more authz clause tests: forged-if-match-412, failed-revoke-fails-request, retried-revoke-identical, foreign-type-refused-direct, permissions-breaker-opens-and-reports-once"
  - "openfga-down.test.ts: openfga-stopped-503, breaker-opens-and-reports-once, openfga-back-recovers"
  - "harness: recorder behind the permissions switch, switch connection count, share/unshare/version helpers, test-only service token signed with edge-auth's run key, breaker report counting, S-1 permissions breaker values set explicitly"
  - "the CI stand-in's OpenFGA on a Postgres datastore with openfga-migrate"
affects: [05-30, 05-31, 05-32, 05-33]
tech-stack:
  added: []
  patterns:
    - "sample -> TCP switch -> HTTP recorder -> permissions: the switch makes refusals and counts connections, the recorder counts and keeps each /v1/revokes body"
    - "a test-only service-context token is signed in the harness with the ed25519 key it generated for edge-auth in this run (kid from edge-auth's JWKS)"
key-files:
  created:
    - platform/e2e/authz/revoke.test.ts
    - platform/e2e/authz/foreign-type.test.ts
    - platform/e2e/authz/openfga-down.test.ts
    - platform/e2e/authz/permissions-breaker.test.ts
  modified:
    - platform/e2e/authz/harness.ts
    - platform/chain/ci/compose.chain.yaml
    - platform/chain/ci/secrets-init.sh
    - .github/workflows/fga.yml
    - .github/workflows/authz.yml
    - .planning/phases/05-permissions/05-EXIT-EVIDENCE.md
key-decisions:
  - "The stand-in's OpenFGA moves to a Postgres datastore (RESEARCH A5's stated fallback): a memory OpenFGA that is stopped and started comes back with no store, model or tuples, so openfga-back-recovers could not pass on it"
  - "The OpenFGA datastore is the stand-in's `postgres` database, reached as the superuser (test only); Phase 1 gives OpenFGA its own database and role on the host"
  - "openfga-migrate runs as an explicit step before OpenFGA starts (no depends_on), so `compose up --wait openfga` never waits on a one-shot"
  - "The foreign-type token is signed with the key the harness generates for edge-auth in each run (in git-ignored .work/authz/), not a key from .secrets/; same boundary, never printed"
requirements-completed: []
status: complete
completed: 2026-12-01
duration: 50min
commits: 4
plan_head_before: 77f0a01c2a554db62626ec2e2663e6241e7aaef3
plan_head_after: fa381d0e1752cd4bccf71a447b6cb8ca4cad299a
actuals:
  tokens: 11000
  tasks: 3
  commits: 4
---

# Phase 5 Plan 29: the CI authz job, part 2 Summary

The `authz` job now has eight more clause tests. They cover the forged, failed and retried revokes, the direct foreign-type refusal, OpenFGA stopped and started again, and S-1's breaker on both the `openfga` and the `permissions` targets.

The `authz` job still stops at its install step until Harry's D-13 grant exists, so every clause is **pending**, with its run id. None is claimed as proven in CI. All eight tests passed in a local run on chassis 0.1.8 (details below). That run is not CI evidence.

One change outside the plan's file list was needed. The CI stand-in's OpenFGA now uses a Postgres datastore instead of memory, because a memory OpenFGA that is stopped and started comes back empty. The `fga` workflow proved the new setup green in CI.

`commits: 4` counts the four plan commits. The SUMMARY commit comes after this file is written, so `plan_head_after` is the evidence commit.

## Commits (branch claude/out-198-phase-5, pushed)

- `e2bc20c` test(05): the forged If-Match revoke clause in the authz job, with the harness's revoke helpers (Task 1, tracer)
- `263ba8f` test(05): the failed and retried revoke clauses and the direct foreign-type refusal in the authz job (Task 2)
- `7f6e0b0` test(05): OpenFGA down, both S-1 breakers end to end, and OpenFGA on a Postgres datastore in the stand-in (Task 3)
- `fa381d0` docs(05): exit evidence rows for the revoke, OpenFGA-down, breaker and foreign-type clauses (Task 3)

## CI (read through REST: `actions/runs?head_sha=`, jobs, job logs; not `gh run`)

- **authz, every commit: failed at the install step only.**
  - Runs: 46710512460 (e2bc20c), 46710781498 (263ba8f), 46711336899 (7f6e0b0), 46711619985 (fa381d0).
  - The only failed step is `Install the workspace from GitHub Packages (needs the Phase 2 D-13 grant)`, with `Error: ERR_PNPM_NO_LOCKFILE`.
  - The verify commands for Tasks 1, 2 and 3 took their install-step branch, printed `true` and exited 0.
  - The evidence grep (`breaker.*(run N|pending: D-13 grant, run N)`) matches rows 12 and 13.
- **fga 46711336895 (7f6e0b0, the Postgres datastore): success.**
  - The log shows `openfga-migrate`: `running all migrations`, then `migration done`.
  - OpenFGA came up healthy on Postgres.
  - fga-init ran twice: `FGA-SAME-IDS ok` and `FGA-ONE-STORE ok`, then `FGA-MODEL-TEST-OK sample`.
  - fga was also green on fa381d0 (run 46711618903).
- **chain 46711336956 (7f6e0b0, the compose change): success.**
  - chain on fa381d0 (run 46711618991, a docs-only commit with an identical compose file) failed. In that run, the Kafka container stopped mid-run with no shutdown log, then `service "kafka" is not running`. That looks like a runner flake, not this change.
  - I reran the failed job through REST, and attempt 2 of run 46711618991 succeeded. So the failure was the flake, not the change.
- `generate`, `compose`, `kong`, `realm`, `repo-checks` and the lint workflows succeeded. `services` still fails at workflow resolution, as known (missing tags and D-13).

## Named tests and their status

| Test | File | Status |
|------|------|--------|
| `forged-if-match-412` | revoke.test.ts | pending: D-13 grant, run 46710512460 |
| `failed-revoke-fails-request` | revoke.test.ts | pending: D-13 grant, run 46710781498 |
| `retried-revoke-identical` | revoke.test.ts | pending: D-13 grant, run 46710781498 |
| `foreign-type-refused-direct` | foreign-type.test.ts | pending: D-13 grant, run 46710781498 |
| `openfga-stopped-503` | openfga-down.test.ts | pending: D-13 grant, run 46711336899 |
| `breaker-opens-and-reports-once` | openfga-down.test.ts | pending: D-13 grant, run 46711336899 |
| `openfga-back-recovers` | openfga-down.test.ts | pending: D-13 grant, run 46711336899 |
| `permissions-breaker-opens-and-reports-once` | permissions-breaker.test.ts | pending: D-13 grant, run 46711336899 |

### Local run (not CI evidence)

The setup was:
- the real services on the chassis 0.1.8 dev tarballs, as processes, through the harness;
- local Postgres 16 with the migrated databases from 05-28's stand-in;
- a model-aware fake OpenFGA on 127.0.0.1:18080 (`can_read` = owner or viewer, `can_share` = owner; tuples persisted to a file, as a Postgres datastore would);
- a `docker` shim on PATH that runs `exec postgres psql` with local psql, and makes `stop openfga` / `start openfga` kill and restart the fake.

The command was `vitest run --project authz --reporter=verbose` on the four new files. It printed `Tests 8 passed (8)`:
- forged 412 (328 ms), failed revoke (187 ms), retried revoke (312 ms);
- permissions breaker (6282 ms, including the 5.5 s open period);
- openfga-stopped-503 (342 ms), breaker-opens-and-reports-once (366 ms), openfga-back-recovers (5104 ms);
- foreign-type (153 ms).

`tsc --noEmit` (strict, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`) over `authz/*.ts` exited 0. The scratch is in `.work/p5-29/` and is not committed. The local Postgres was stopped afterwards, and `generated/fga.env` was removed.

These tests check behaviour that already shipped (chassis 0.1.8 and the 05-25 to 05-27 services). So there is no red phase from new code. Each test's assertions name the observable effect: status, `retryable`, proxy count, stored version, outbox rows and breaker reports.

## Deviations from Plan

1. **[Rule 3] OpenFGA on a Postgres datastore in the CI stand-in** (`compose.chain.yaml`, `secrets-init.sh`, `fga.yml`, `authz.yml`; not in the plan's file list).
   - The plan's key link is `compose stop openfga`, then `compose start openfga`. On the memory datastore (05-23, RESEARCH A5), the restarted OpenFGA has no store, model or tuples, so `openfga-back-recovers` cannot pass.
   - A5's own fallback is "add `openfga-migrate` and a Postgres datastore to the stand-in", and that is what this does.
   - The datastore is the stand-in's `postgres` database, as the superuser. The URI is in the git-ignored `.secrets/openfga-datastore.env`.
   - `openfga-migrate` runs as an explicit step in both workflows. Proven by fga run 46711336895.
2. **The permissions recorder sits behind the switch** (sample → switch → recorder → permissions). The plan asked for "a request counter per path on the proxy". The proxy is TCP, so the per-path count, and the revoke bodies that `retried-revoke-identical` compares, come from an HTTP recorder behind it. The switch keeps the connection count.
3. **The row version is read as the Postgres superuser, not as `sample_owner`**, through the harness's existing `psql` helper. The superuser bypasses row-level security, as the owner would need to. The value is the same.
4. **The foreign-type token is signed with the key the harness generates for edge-auth in each run.** The plan says "from the stand-in's `.secrets/`", but 05-28's harness never puts edge-auth's key there. The key is in git-ignored `.work/authz/` (now mode 0600) and is never printed (T-05-77).
5. **Task 1's commit carries all of the harness additions**, including those Tasks 2 and 3 use (the service token and the S-1 environment). This kept the harness a single coherent change.
6. **`openfga-down.test.ts` also checks that nothing reaches OpenFGA's address while the breaker is open** (the recorder's count stays put), on top of the under-100 ms answer. It also counts the breaker report again after those reads.
7. **The verify commands use `gh api` REST, not `gh run`.**

## Checkpoints auto-resolved (D-14)

- Tracer feedback gate after Task 1 (auto mode): I re-ran Task 1's verify on run 46710512460. It took the install-step branch and printed `true`, so I expanded.
- No other checkpoints. No packages were added, and `pnpm-lock.yaml` is untouched.

## Incident

During the Task 1 verify, a stray `git checkout -q e2bc20c --` detached HEAD in the shared tree at the same commit. I noticed it at once and ran `git checkout claude/out-198-phase-5`. Nothing was committed while detached, and the working-tree changes carried over unchanged.

## Pending

- All eight tests (and 05-28's four): Harry's D-13 grant, then a registry-resolved `pnpm-lock.yaml` (lockfile.yml), then a green `authz` run listing each test with ✓. On that first run, watch these:
  - OpenFGA's start time on Postgres within `openfga-back-recovers`' 15 s.
  - That the runner's refused connections are fast enough for 25 calls in under 10 s.
- The chain job showed one Kafka flake: on run 46711618991, the Kafka container died mid-run, and attempt 2 was green. If it recurs, look at the 1 GB `mem_limit` on Kafka in the stand-in.
- Host half: 05-31. The OpenFGA stop drill on the host and the p95 latency are Phase 6 (D-12).
- Needs Harry: nothing new beyond D-13. No tags.

## Known Stubs

None.

## Threat Flags

None beyond the register:
- T-05-76: `openfga-stopped-503` and `breaker-opens-and-reports-once` assert 503 and never an allow.
- T-05-77: the signing key is generated per run in git-ignored `.work/authz/`, mode 0600, and never printed.
- T-05-78: `failed-revoke-fails-request` asserts the version is unchanged and bob still reads.

The OpenFGA datastore URI carries the stand-in's throwaway superuser password, in a git-ignored env file on the runner only.

## Self-Check: PASSED

All four created test files exist. Commits e2bc20c, 263ba8f, 7f6e0b0 and fa381d0 are ancestors of HEAD.
