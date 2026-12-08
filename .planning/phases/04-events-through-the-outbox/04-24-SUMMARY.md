---
phase: 04-events-through-the-outbox
plan: 24
subsystem: services
tags: [sample, subscription, fault-switches, testing-effects, kafka-acl, generator]
requires: ["04-23"]
provides:
  - "sample subscribes to ev.sample.example (subscriber sample.example, three types) through startEvents"
  - "src/testing/faults.ts: testing.faults (default false), /tmp/faults-off, fail:, exit: and undeclared: switches"
  - "migration 0002_testing_effects (RLS) written only while faults are on"
  - "regenerated contracts/sample, kafka/init.sh (svc-sample read ACLs) and compose.services.yaml (kafka-password secret)"
affects: [04-25, 04-26, 04-28]
key-files:
  created:
    - services/sample/src/testing/faults.ts
    - services/sample/migrations/0002_testing_effects.sql
    - services/sample/test/faults.test.ts
  modified:
    - services/sample/src/subscriptions.ts
    - services/sample/src/config.ts
    - services/sample/src/events/example.ts
    - services/sample/src/routes/example.ts
    - services/sample/src/main.ts
    - services/sample/test/fixtures/main.ts
    - services/sample/config/config.yaml
    - services/sample/Dockerfile
    - contracts/sample/declarations.json
    - contracts/sample/asyncapi.yaml
    - kafka/init.sh
    - compose.services.yaml
decisions:
  - "testing_effects has primary key (tenant_id, seq), not seq alone: the tenancy conformance check requires tenant_id to lead every primary key"
  - "Fault state is a module switch set once by configureFaults(config.settings.testing); the redrive wiring never calls it, so redrive and discard run with faults off"
  - "The image carries sample's own schemas at /app/contracts/sample/schemas; subscriptions.ts uses that folder when it exists, else the repository's contracts/sample/schemas"
status: complete
completed: 2026-12-01
plan_head_before: 6f09e832d30d14745a0a55d932d42474dcbbfd7f
plan_head_after: cc762243646d921c3094348595ca53909ef85529
actuals:
  tokens: 14000
  tasks: 3
  commits: 2
---

# Phase 4 Plan 24: sample subscribes to its own events, with test-only fault switches Summary

`sample` now subscribes to its own `ev.sample.example` topic for the created, changed and deleted types. With `testing.faults` true its handler writes one `testing_effects` row per handled record and obeys the name prefixes `fail:` (throws) and `exit:` (exits the process); a POST named `undeclared:...` publishes an undeclared type and fails. All of it is off in `config.yaml` and absent from `compose.services.yaml`. Status is **partial**: the Postgres cases and the `services` run cannot happen here (see Pending).

## Commits (branch claude/out-197-phase-4, pushed)

- `792480b` feat(04): sample subscribes to its own events, with test-only fault switches off by default (Tasks 1 and 2)
- `cc76224` feat(04): export sample's subscription and regenerate the Kafka and Compose files (Task 3)

## Checks run

- `tsc --noEmit -p tsconfig.json` and `eslint .` in `services/sample`: clean.
- `vitest run faults -t decisions`: 7 passed, 4 skipped (the 4 skipped are the database cases). The plan asked for at least 4 decision cases.
- `vitest run auth-config reports schemas migrations`: 4 files, 7 tests passed. The migration gate (squawk, additive-only, naming) accepted `0002_testing_effects.sql`.
- `node platform/generate/main.ts --check`: "Generated files are current (10)".
- `jq -e '.events.subscriptions[0].subscriber == "sample.example"' contracts/sample/declarations.json`: exit 0. `grep -c "faults: false" services/sample/config/config.yaml`: 1. `grep -c TESTING__FAULTS compose.services.yaml`: 0. `grep -cE "svc-sample.*--operation (Write|Create|Alter|All)" kafka/init.sh`: 0. `grep svc-sample kafka/init.sh` shows the user and two ACLs (Read and Describe on `ev.sample.example`; Read on group prefix `sample.`). `compose.services.yaml` mounts secret `svc-sample` at `/run/secrets/chassis/kafka-password`.
- `platform/generate` vitest: 177 passed, 9 skipped; only the Docker-only `pg-init.test.ts` fails (as in 04-23).
- CI on `cc76224` (read through REST, `actions/runs?head_sha=`): `generate` 46627339514, `compose` 46627339312, `kong` 46627339107, `realm` 46627339365, `repo-checks` 46627339091, `edge-check-lint` 46627339142, `data-check-lint` 46627339328, `slot-recovery-lint` 46627339370: all success. `services` 46627339546: failure at workflow resolution with 0 jobs (known, `release.yml@v0.1.3` tag missing).

## Local diffs to template-owned files (for a later recopy)

- `services/sample/src/config.ts`: import `{ TestingSettings } from "./testing/faults.ts"` and the field `testing: TestingSettings,` in `Config`.
- `services/sample/src/routes/example.ts`: import `{ undeclaredFault } from "../testing/faults.ts"` and, in `createExample` right after `trx.create(...)`, `await undeclaredFault(trx, created, name);`.
- Not listed in the plan but needed, same size: `services/sample/src/events/example.ts` gained a `subscriptions: [...]` entry in `events({...})` (the declaration the generator reads); `src/main.ts` and `test/fixtures/main.ts` gained an import and `configureFaults(config.settings.testing);` before `openDb`; `Dockerfile` gained one `COPY --from=build /repo/contracts/sample/schemas /app/contracts/sample/schemas` line after the `/out` copy. `src/subscriptions.ts` and `config/config.yaml` are service-owned.

## Deviations from Plan

**1. [Rule 3 - Blocking] Subscription shape.** The plan's `{ subscriber, topic, mode, types, schemas }` is the declaration shape. The runtime shape `startEvents` takes (04-15, 04-20) is `{ subscriber, topics, handlers: [{ topic, type, handle, schemas }] }`, so `subscriptions.ts` registers one handler per type, and the declaration goes in `events({ subscriptions })`.

**2. [Rule 3 - Blocking] Image needs the schemas.** `pnpm deploy` copies only the sample package, so `contracts/sample/schemas` was not in the image and `subscribe` throws at creation when a schema folder is missing. The Dockerfile copies it to `/app/contracts/sample/schemas`.

**3. [Rule 2] `testing_effects` primary key is `(tenant_id, seq)`.** The plan says `seq` alone; the tenancy conformance check (TN-1) fails a table whose primary key does not start with `tenant_id`.

**4. The fault switch is a module flag, not read per call from a settings object**, because handlers are built before config loads. `configureFaults` is called once in `main.ts`.

**5. Verify commands:** the plan's `gh run list` was replaced with REST. `pnpm --filter sample ...` was run as the binaries in `services/sample/node_modules/.bin` with `npm_config_verify_deps_before_run=false`.

**6. Accepted, as the plan flags:** `0002_testing_effects.sql` becomes immutable once released (MG-4). `sample` is the skeleton's test service.

## Checkpoints auto-resolved (D-14)

None.

## Closed in CI (7 Dec 2026)

The pending items below were blocked only on the `services` workflow, which now runs. Status moved from partial to complete; the host proofs were never this plan's and stay with 04-28 and 04-29.

Every workflow on `8531bca` (chassis 0.1.11) is green: `services` run [47921823644](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921823644), `generate` [47921822958](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921822958), `compose` [47921822986](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921822986), `chain` [47921822960](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921822960). Read from the job logs on 7 Dec 2026 by REST (`actions/jobs/<id>/logs`).

- `checks (sample)`: all seven Postgres cases in `test/faults.test.ts` pass, including `effects written only when faults on`, `a fail: name throws and leaves no effect row`, `undeclared write refused` and `undeclared write off by default`.
- The sample image with the schema copy built in Docker (`contract-gates (sample) / image`, digest above in 04-23's note).
- `/tmp` is writable in the hardened container: the generated `sample` entry in `compose.services.yaml` has `read_only: true` with `tmpfs: [/tmp]`, so the `/tmp/faults-off` switch needs no change.
- Still host-only, owned by 04-28 and 04-29: the subscription consuming sample's own events on Compose.

## Pending (as written on 1 Dec)

- Database cases in `test/faults.test.ts` (`effects written only when faults on`, `a fail: name throws and leaves no effect row`, `undeclared write refused`, `undeclared write off by default`) were written but not run: no Docker here, and the `services` workflow cannot start until the chassis tags and the D-13 grant exist (02-20, HARRY-ACTIONS.md). They run in Setpiece CI then. Not proven.
- The Docker build of the sample image with the schema copy was not run. `/tmp/faults-off` assumes a writable `/tmp` in the container (the hardened entry has not been checked for a `/tmp` tmpfs); 04-28 meets this on the host and must add a tmpfs or another flag path if `/tmp` is read-only.
- Host proof that the subscription consumes sample's own events: 04-28 and 04-29.

## Needs Harry: tags

None from this plan. The tags already in HARRY-ACTIONS.md still gate `services`.

## Known Stubs

None. The handler's only effect is the test-only row and fault, by design (D-29).

## Threat Flags

None new. T-04-70: `testing.faults` defaults to false in config.yaml, `grep -c TESTING__FAULTS compose.services.yaml` prints 0, and the decision cases (`off by default`, `off by flag file`) pass. T-04-71: RLS policy on `testing_effects` identical to `examples`; tenancy conformance covers it in CI (pending).

## Self-Check: PASSED

- Commits `792480b` and `cc76224` are on `origin/claude/out-197-phase-4`.
- `services/sample/src/testing/faults.ts`, `services/sample/migrations/0002_testing_effects.sql`, `services/sample/test/faults.test.ts` exist.
