---
phase: 05-permissions
plan: 30
subsystem: platform-host-checks
tags: [authz, host, kong, keycloak, fga-init, redrive, outsideTransaction, lint, AUTHZ-01, AUTHZ-02, AUTHZ-03, AUTHZ-04, RES-04]
requires: ["05-29", "05-28", "05-01", "04-28"]
provides:
  - "scripts/authz-check [--list | --dry-run]: the authz tests through Kong (AUTHZ_TARGET=host), fga-init twice with FGA-STORE lines, and the D-24 redrive test through chain-check"
  - "platform/e2e/authz/target.ts: AUTHZ_TARGET, HOST_SKIPS, the host's paths and names"
  - "harness host mode: real Keycloak tokens for test-dev and test-dev-2 through Kong, psql through Compose, permissions stopped and started for the unreachable cases, Compose logs for the log counts"
  - "platform/chain/test/host/outside-redrive.test.ts: outside-record-redrives"
  - ".github/workflows/authz-check-lint.yml"
  - "test-dev-2, a second dev-tenant user in keycloak/realm.test.json"
affects: [05-31, 05-33]
tech-stack:
  added: []
  patterns:
    - "one test suite, two targets: AUTHZ_TARGET picks processes and proxies (ci) or the running stack through Kong (host); host skips are a vitest name filter built from one list in target.ts"
    - "a fault made from outside the product: sample-sink's app role loses INSERT on chassis_inbox for the test, and the grant is given back in finally, afterAll and chain-check's EXIT trap"
key-files:
  created:
    - scripts/authz-check
    - .github/workflows/authz-check-lint.yml
    - platform/e2e/authz/target.ts
    - platform/chain/test/host/outside-redrive.test.ts
  modified:
    - platform/e2e/authz/harness.ts
    - platform/e2e/vitest.config.ts
    - platform/e2e/authz/revoke.test.ts
    - platform/e2e/authz/permissions-breaker.test.ts
    - scripts/chain-check
    - platform/generate/realm.ts
    - platform/generate/test/realm.test.ts
    - keycloak/realm.test.json
    - .planning/phases/05-permissions/HARRY-ACTIONS.md
key-decisions:
  - "cross-tenant-denied is skipped on the host as well as the three OpenFGA-stopping tests: the host has one tenant (ADR 0021), so a person of another tenant is refused at the edge and never reaches sample; the CI authz job proves the 404"
  - "The host has fixed test users, so person(tenant) hands out the tenant's users in turn (first call anne = test-dev, second bob = test-dev-2), starting again at each startStack"
  - "test-dev-2 added to the generated test realm (the only second person of one tenant the host can have)"
  - "sample-sink's handler is made to fail by revoking INSERT on chassis_inbox from its app role, not by a new fault switch in product code; faults.yaml is unchanged"
  - "On the host the recorders and the switch see nothing (Stack.observesCalls false); the assertions only they can make are guarded, everything observable (statuses, stored versions, outbox rows, breaker reports in the logs) still runs"
requirements-completed: []
status: complete
completed: 2026-12-01
duration: 45min
commits: 4
plan_head_before: 4c28e10bb164eba28f3a04397c7cbd775816aa03
plan_head_after: 6b72096ce6b05d76b5f210d131ddeacaf61e9a2e
actuals:
  tokens: 12200
  tasks: 2
  commits: 4
---

# Phase 5 Plan 30: the host check script for Phase 5 Summary

`scripts/authz-check` makes the Phase 5 host run one command. It runs the CI authz job's own tests against the running stack through Kong, with real Keycloak tokens. Then it runs `fga-init` twice and prints the store id each time. Last, it runs a new host test, through `scripts/chain-check`, in which a parked `sample-sink` record is redriven (D-24). The `authz-check-lint` workflow is green on HEAD (run 46719573659).

Nothing here touched the host. The host half is plan 05-31.

## Commits (branch claude/out-198-phase-5, pushed)

- `d200f42` fix(05): a second dev-tenant test user, test-dev-2, in the test realm (Rule 3)
- `08a41c2` test(05): the D-24 host test, a parked sample-sink record redrives (Task 2)
- `ba72593` feat(05): scripts/authz-check, the host check for Phase 5, linted in CI (Task 1)
- `6b72096` fix(05): silence SC2329 for authz-check's trap-only psql helper (Task 1, after the first lint run)

The order differs from the plan's: Task 2's test file went in first, because `--list` reads its test name from that file.

## What a host run does

1. **Step 1: the authz tests.** It runs `vitest run --project authz` in `platform/e2e` with `AUTHZ_TARGET=host` and a run id. For each test it prints `PASS`, `FAIL` or `SKIP <title>`, and a skipped test also gets its reason.
   - The harness's host mode gets tokens from Kong's public token route, for `test-dev` and `test-dev-2`, as `scripts/edge-check` does. It verifies the certificate on every request.
   - It sends every request to `sample` through Kong.
   - It reads the databases as the superuser, through `scripts/compose exec postgres`. The password never leaves the container.
   - Where CI refuses connections at the switch, the host stops `permissions` with Compose. `compose up -d --no-deps --no-recreate --wait permissions` starts it again.
   - It counts log lines (direct-grant failures, breaker reports) from `compose logs` since the stack started.
   - `foreign-type-refused-direct` signs its token with the host's edge-auth key file. The `kid` is the RFC 7638 thumbprint, the same one edge-auth computes. It calls `permissions` from inside the `sample` container, because `permissions` is not behind Kong. The token goes in on stdin and is never printed.
2. **Step 2: fga-init twice.** It runs `scripts/compose run --rm fga-init` twice and prints `FGA-STORE <id>` and `FGA-MODEL <id>` each time.
   - The result is `PASS fga-init-second-run` when both runs succeed and give the same store and model, and that store is the one the services already use (from `generated/fga.env` before the run).
3. **Step 3: the D-24 test.** It runs `CHAIN_TESTS=test/host/outside-redrive.test.ts scripts/chain-check`. That applies the faults override and keeps chain-check's own EXIT trap.

**EXIT trap.** It starts `permissions` again, healthy, if a test left it stopped. It deletes the examples named `authz-<run>-…` from `sample`, and their `relationship_version` rows from `permissions`.

These stay behind, as with `chain-check`:
- outbox and audit rows (already published history);
- OpenFGA tuples for the deleted object ids, which are never reused.

## --list (local and in CI run 46719573659)

```
creator-owns
cross-tenant-denied (skipped on the host: one tenant per deployment (ADR 0021); proven in the CI authz job)
foreign-type-refused-direct
lost-grant-arrives-by-outbox
openfga-stopped-503 (skipped on the host: Phase 6 drill (D-12))
breaker-opens-and-reports-once (skipped on the host: Phase 6 drill (D-12))
openfga-back-recovers (skipped on the host: Phase 6 drill (D-12))
permissions-breaker-opens-and-reports-once
refusal-audit-once-per-minute
forged-if-match-412
failed-revoke-fails-request
retried-revoke-identical
fga-init-second-run
outside-record-redrives
```

## Checks run

- `shellcheck scripts/authz-check scripts/chain-check`: clean locally (0.9.0). The runner's newer shellcheck also wanted SC2329, which `6b72096` fixed.
- `bash -n`: exit 0 for both scripts.
- `scripts/authz-check --dry-run`: exit 0. It printed each step and the four skips without touching Compose.
- `CHAIN_TESTS=test/host/outside-redrive.test.ts scripts/chain-check --dry-run`: it names the file in the vitest step.
- **authz-check-lint run 46719573659 (HEAD 6b72096): success.**
  - shellcheck and `bash -n` passed.
  - `--list` printed 9 run-on-host names exactly and 4 skipped names with their reason, and `permissions-breaker-opens-and-reports-once` exactly.
  - `--dry-run` passed.
  - The first run, 46719446762 on ba72593, failed only on SC2329.
- The plan's second verify command (a green authz-check-lint run for HEAD) printed `46719573659`.
- `vitest list --project host` in `platform/chain` lists `test/host/outside-redrive.test.ts > … > outside-record-redrives`. `tsc --noEmit` in `platform/chain` exited 0.
- `tsc --noEmit` (strict, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`) over `platform/e2e/authz/*.ts` and `vitest.config.ts`: exit 0.
- `AUTHZ_TARGET=host vitest list --project authz` lists the 8 run-on-host tests. Without `AUTHZ_TARGET` it lists all 12, so CI is unchanged.
- `AUTHZ_TARGET=host vitest run` on `openfga-down.test.ts` and `cross-tenant.test.ts`: exit 0. All four tests were reported `skipped`, and no `beforeAll` ran. A run would have tried a Kong login and failed here.
- `platform/generate`:
  - `vitest run test/realm.test.ts`: 15 passed.
  - the whole suite: 215 passed. `pg-init.test.ts` fails only because it needs Docker, as known.
  - `main.ts --check`: current, 15 files.
- **realm run 46719574150: success.** It imported `realm.test.json` with `test-dev-2`.
- generate, compose, kong, fga, repo-checks and the other lint workflows: success on HEAD.
- `authz` 46719573855 fails at the known D-13 install step only. `services` 46719574230 fails at workflow resolution, as known.
- `chain` 46719573700 was still running when this was written. None of its `ci` files changed.
- The verify commands that use `gh run` were read through `gh api` REST instead.

## Deviations from Plan

1. **[Plan check adapted] `--list` has 9 bare names, not 10.** `cross-tenant-denied` is listed with its skip reason, so the plan's first verify (`grep -c … | grep -qx 10`) prints 9.
   - The host deployment has one tenant (ADR 0021; `deploy/tenants.yaml`).
   - A person of another tenant is refused at the edge and never reaches `sample`, so the test's 404, and its "OpenFGA gets no check" part, cannot happen through Kong.
   - The CI authz job keeps proving it. D-04 lists the cross-tenant check among what CI proves.
   - authz-check-lint checks the adapted form: the 9 bare names, plus the 4 skips with reasons.
2. **[Rule 3] `test-dev-2` in the test realm** (`platform/generate/realm.ts`, `realm.test.ts`, `keycloak/realm.test.json`; not in the file list).
   - Every host test needs two people of one tenant (anne and bob). The realm had only `test-dev`.
   - The new user is a member of `dev` only, with the same password substitution as the others. The realm job imported it green.
   - The host must re-import the test realm (HARRY-ACTIONS "Reconcile with Phase 1").
3. **[Rule 3] The host has fixed users, so `person()` alternates.** On the host, `person(tenant)` returns the tenant's users in turn (anne, then bob), starting again at each `startStack`. Every test takes its first person and then its second, so the CI meaning holds. Objects are fresh per test, so reusing users across tests changes nothing that is asserted.
4. **Test files changed (not in the file list):**
   - `revoke.test.ts` and `permissions-breaker.test.ts`: the recorder and switch assertions now run only when `s.observesCalls` is true (CI). On the host they would have passed vacuously (empty recorders), or failed (`sent.length >= 1`). Every other assertion runs on the host.
   - `vitest.config.ts`: on the host, it applies the `HOST_SKIPS` name filter.
5. **The D-24 fault comes from outside the product, not a fault switch** (`faults.yaml` unchanged).
   - sample-sink's app role loses INSERT on `chassis_inbox`, so the outside handler's `commit()` throws and the record parks. The test asserts that the revoke took effect (`has_table_privilege` false).
   - The test waits for the retry timer's five attempts (proof the timer runs outside handlers, 05-01). It then gives the grant back and runs the redrive CLI in the `sample-sink` container. The CLI must print `PASS redrive … 1 handled`, leave one inbox row and leave no parked row.
   - The grant is restored in `finally`, in `afterAll`, and in chain-check's EXIT trap.
   - This needs no product code and no rebuilt image. The precedent is 04-28's `<db>_cdc` login revoke.
6. **[Rule 3] `scripts/chain-check` gained `CHAIN_TESTS`.** It is a file filter, passed to vitest, and its EXIT trap gives the inbox grant back. The plan routes the D-24 test "through scripts/chain-check's host project file filter", which did not exist yet.
7. **Example names on both targets are now `authz-<run>-<uuid>`.** In CI the run is `local`. The tag lets the EXIT trap delete only this run's examples.
8. **Shared helpers.** `exampleCalls(call)` and `signServiceToken(key, kid, input)` are now used by both targets. The CI behaviour is unchanged (tsc clean, the CI project still lists 12).

## Checkpoints auto-resolved (D-14)

- **Tracer feedback gate after Task 1 (auto mode).** The first lint run failed on SC2329 (Rule 1, fixed in `6b72096`). I then re-ran Task 1's verify: `bash -n` passed, `--list` gave 9 plus 4 skips (the deviation above), and authz-check-lint 46719573659 was green. Then I expanded.
- Task 2 is `tdd="true"`, but its RED and GREEN phases can only run on the host (no Docker here). The test is written against behaviour that already shipped (05-01). It is pending at 05-31, not claimed.

## Pending (host, plan 05-31)

- **The whole `scripts/authz-check` run on harry-msi-server.** Nothing here proves host behaviour.
- **Watch on the first host run:**
  - `permissions-breaker-opens-and-reports-once` and `failed-revoke-fails-request` stop `permissions`, so the name `permissions` stops resolving in Docker's DNS. If that lookup is slow, the 25 unshares may exceed S-1's 10 s window before the breaker opens.
  - `outside-record-redrives` waits about 2.6 min for the five attempts. It has a 480 s timeout.
  - The redrive path `/app/node_modules/@outer-pale/chassis-events/bin/redrive.js --service /app/src/main.ts` is the one 04-28's `poison` test uses for `sample`.
- **Host prerequisites**, recorded in HARRY-ACTIONS "Reconcile with Phase 1":
  - the realm re-imported with `test-dev-2`;
  - `secrets/edge_auth_signing_key` (or `EDGE_AUTH_SIGNING_KEY_FILE`);
  - plus the 05-26 and 05-27 prerequisites (`secrets/client-sample`, `secrets/svc-permissions`, `generated/fga.env`);
  - the `platform/e2e` workspace installed, which needs the D-13 grant, as for every authz proof.
- Needs Harry: nothing new. No tags.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register:
- T-05-79: only test titles, ids and codes are printed. Tokens, passwords and the signing key are read from files, and the token goes to the container on stdin.
- T-05-80: the EXIT trap restarts `permissions`, and chain-check's trap drops the override and gives the grant back.

## Self-Check: PASSED

- FOUND: `scripts/authz-check`, `.github/workflows/authz-check-lint.yml`, `platform/e2e/authz/target.ts`, `platform/chain/test/host/outside-redrive.test.ts`.
- FOUND commits: d200f42, 08a41c2, ba72593, 6b72096, all ancestors of HEAD.
