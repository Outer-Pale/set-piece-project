---
phase: 05-permissions
plan: 27
subsystem: services
tags: [permissions, authz, outbox, cmd.permissions, outsideTransaction, AUTHZ-02, AUTHZ-04]
requires: ["05-25", "05-26", "05-01", "05-09", "05-11"]
provides:
  - "permissions.commands on cmd.permissions in outsideTransaction mode: storeRelationship, applyStored, then commit(conn)"
  - "a grant command on a type its sender (stamped ce_source) does not own is committed with a permissions.audit.refusal.v1 record, nothing stored or applied, nothing parked or reported"
  - "subscriptionsFor(index?) used by main.ts (startEvents) and redrive-wiring.ts (which now loads the platform index, the authz and outbound settings and the OpenFGA key)"
  - "svc-permissions: read principal on cmd.permissions in kafka/init.sh and its Kafka secret in compose.services.yaml"
affects: [05-28, 05-29, 05-31]
tech-stack:
  added: []
  patterns:
    - "Kafka records in Setpiece service tests are written with the broker's own console producer through TestKafka.exec (the shared ESLint config bans Kafka clients in services)"
    - "an outsideTransaction handler is proven without Kafka by parking a row and calling redrive(), which runs the same runOutside path"
key-files:
  created:
    - services/permissions/test/subscriber.test.ts
    - services/permissions/test/envelope-parity.test.ts
    - services/permissions/test/kafka-producer.ts
    - contracts/permissions/schemas/permissions.audit.refusal.v1/1.json
  modified:
    - services/permissions/src/subscriptions.ts
    - services/permissions/src/main.ts
    - services/permissions/src/redrive-wiring.ts
    - services/permissions/src/events/relationship.ts
    - contracts/permissions/declarations.json
    - contracts/permissions/asyncapi.yaml
    - kafka/init.sh
    - compose.services.yaml
    - platform/generate/test/jit-command-path.test.ts
    - scripts/test/jit-kafka-secrets-compose.test.mjs
    - platform/chain/ci/compose.chain.yaml
decisions:
  - "The refusal commits with commit(connection, { audit }) and throws nothing, so the final-refusal marker (and the 05-09/05-11 gap where the retry timer, redrive and outside handlers ignore it) does not arise in this handler"
  - "The refusal audit payload is { action: 'grant', object, reason: 'type not owned by <ce_source>' } on permissions.audit.refusal.v1 (refusalAuditType('permissions'), declared in events({ audits }))"
  - "A command older than or equal to the stored version stores nothing and publishes nothing, but the stored op is still applied before commit (as the direct route does), so a retry after a failed apply converges"
status: complete
completed: 2026-12-01
commits: 6
plan_head_before: 4afed1c1b125eaffce3455fc17368f74c84baf63
plan_head_after: c892e981699961ecb3e3982ed8ee35729dc4112e
actuals:
  tokens: 14000
  tasks: 3
  commits: 6
requirements-completed: []
---

# Phase 5 Plan 27: permissions' cmd.permissions subscriber Summary

permissions now consumes `cmd.permissions` as `permissions.commands`, in `outsideTransaction` mode. After the chassis checks, a grant command goes through the same `storeRelationship` and `applyStored` as `POST /v1/grants`, and only then `commit(connection)`. A grant on a type its sender does not own (checked against the stamped `ce_source`) is committed with a `permissions.audit.refusal.v1` record. Nothing is stored, applied, parked or reported for it. A failed apply throws before `commit`, so the record is parked, and 05-01's retry timer runs it again through the same handler. The generator now gives `svc-permissions` its read principal and its Kafka secret, and `--check` is current.

The Kafka cases are written for the `services` workflow, which still cannot start (known: tags and Harry's D-13 grant). The Postgres-only cases ran locally and pass, including envelope parity and the refusal through the real outside path.

## Commits (branch claude/out-198-phase-5, pushed)

- `f5c9692` feat(05): permissions consumes cmd.permissions outside a transaction (Task 1, tracer)
- `82f1603` test(05): permissions' subscriber cases ... (Task 2, RED)
- `5600e93` feat(05): permissions refuses a grant command on a type its sender does not own, with an audit (Task 2, GREEN)
- `feecbe7` feat(05): the permissions command subscriber (Task 3)
- `65eb719` test(05): kafka-secrets and Compose now agree on svc-permissions (Rule 3 fix, see below)
- `c892e98` fix(05): the chain stand-in's kafka-init mounts svc-permissions (Rule 3 fix, see below)

## How it is built

- `src/subscriptions.ts`: `handleGrant` (an `OutsideHandler`) and `subscriptionsFor(index?)`, with one subscription `permissions.commands` on `cmd.permissions` and the handler `{ mode: "outsideTransaction", type: "permissions.grant.v1", schemas: PERMISSIONS_SCHEMAS_DIR }`. The context is `messageContext(envelope)`, so the stored event's actor is the person with `ce_authclaims {"via": ce_source}` (05-09).
- `src/events/relationship.ts`: `audits: [refusalAuditType("permissions")]` and the subscription declaration.
- `src/main.ts`: `startEvents(... subscriptions: subscriptionsFor(index))`. The index is the one `usePlatformIndex` already gets.
- `src/redrive-wiring.ts`: before, it would have run the handler with no index and no OpenFGA writer. It now loads `readPlatformIndex()`, the service config (`authz`, `outbound`), the OpenFGA key and an outbound `openfga` target, and closes the outbound in `close()`. There is no cast (0.1.7, 05-05).
- `platform/generate/test/jit-command-path.test.ts`: `AWAITING_SUBSCRIBER` is gone (the 05-26 note). Its only entry was `permissions`, so the full check now applies to sample → permissions, including the `svc-permissions` Read ACL.

## Checks run

- Task 1 and 2 verify: `tsc --noEmit -p tsconfig.json` and `eslint .` in services/permissions both exited 0 after each task. Tools were run from `node_modules/.bin`, as in 05-25, because `pnpm exec` hits the registry token.
- RED, locally (05-25's PG16 stand-in config, `.work/p5-25/vitest.local.config.mjs`): `envelope-parity.test.ts` gave `1 failed | 1 passed`. `redrive-foreign-type-audited` failed with `expected '1' to be '0'`, because the foreign grant was stored. Parity already passed.
- GREEN, locally: the full permissions suite gave `Test Files 1 failed | 7 passed (8)` and `Tests 15 passed | 5 skipped (20)`. The one failed file is `subscriber.test.ts`, whose `startTestKafka()` cannot run here (`Cannot find package 'testcontainers'`, and there is no Docker). Its five cases are skipped after the failed `beforeAll`. Both envelope-parity cases pass.
- Task 3 verify: `node platform/generate/main.ts --check` printed `Generated files are current (15).`, `grep cmd.permissions kafka/init.sh` matched, and the plan's `jq -e` printed `true`. `node scripts/authz-contract-check.mjs` printed `AUTHZ-CONTRACT-OK`. The platform/generate vitest run gave 215 passed and 9 skipped. The only failing file was `pg-init.test.ts`, which needs Docker and is excluded from `pnpm test`. `node --test scripts/test/` gave pass 45, fail 0.
- Tracer feedback gate: the tracer's automated verify (tsc and eslint) was re-run and passed before expansion. The tracer's own Kafka case is CI-only.

## CI (read through REST `actions/runs?head_sha=`, not `gh run`)

- `feecbe7`: `generate` failed in `node --test scripts/test/`. `jit-kafka-secrets-compose` hard-codes the svc-* list. Fixed in `65eb719`. `chain` failed at "Bring up Postgres, Kafka, kafka-init and Connect" with `cat: /run/secrets/svc-permissions: No such file or directory`, because the CI stand-in's kafka-init did not mount the new secret. Fixed in `c892e98`.
- `65eb719`: `generate` 46695737623 success.
- `c892e98` (HEAD of this plan's code): `generate` 46696596656, `compose` 46696596562, `kong` 46696596604, `fga` 46696596839, `realm` 46696597755, `repo-checks` 46696596972, the three lint jobs and `pages` all succeeded. `chain` 46696596824 also succeeded, with the generated kafka/init.sh making `svc-permissions` in the stand-in.
- **services: pending on the D-13 grant (run 46696597579, 0 jobs).** It fails at workflow resolution, as on every Phase 5 commit (missing `release.yml@v0.1.3` tag). Because no job exists, the plan's second verify command cannot reach its install-step branch, as in 05-25. Once the tags and D-13 exist, the permissions `Test` step must list `test/subscriber.test.ts` and `test/envelope-parity.test.ts` as passing.

## Deviations from Plan

**1. [Rule 3] The generated-file change broke two hard-coded lists.** `scripts/test/jit-kafka-secrets-compose.test.mjs` now expects `svc-permissions` too, and `platform/chain/ci/compose.chain.yaml` mounts `svc-permissions` into kafka-init. Neither file is in the plan's list, and both were needed for `generate` and `chain` on HEAD.

**2. Extra test case and helper.** `envelope-parity.test.ts` also has `redrive-foreign-type-audited`. It runs the refusal through the real outside path (`redrive` → `runOutside` → `commit(conn, { audit })`) with Postgres only, so the refusal has local proof while the Kafka suite waits on CI. `test/kafka-producer.ts` holds the shared envelope builder and the console-producer helper. The services' ESLint config bans Kafka clients, so records are written with `kafka-console-producer.sh` inside the test container through `TestKafka.exec`, with headers separated by `|` and `~`. That helper has never run: there is no Docker here, and an attempt to run a local Kafka binary instead was refused by the permission classifier, so I did not pursue it. It is unverified until the services workflow runs.

**3. `redrive-wiring.ts` loads config, index and the OpenFGA writer.** The plan said "the same, with no cast". Without these loads, a parked permissions record could not be redriven at all.

## Checkpoints auto-resolved (D-14)

- Tracer feedback gate after Task 1: automated verify re-run, passed. There were no other checkpoints and no packages were added.

## Pending

- The `services` evidence for permissions (`subscriber.test.ts` and `envelope-parity.test.ts` in the CI log) waits on the chassis tags and Harry's D-13 grant.
- **Risk for the first `services` run:** chassis-testing's `startTestKafka` imports `testcontainers` dynamically, but chassis-testing declares only `@testcontainers/postgresql` (as an optional peer), and Setpiece's services declare neither. Both `startTestPostgres` and `startTestKafka` need those packages to resolve in CI. Locally the import failed with `Cannot find package 'testcontainers'`. No Setpiece test used `startTestKafka` before this one. When the D-13 install first runs, someone must check that `testcontainers` resolves from chassis-testing, either hoisted or declared by chassis-testing as a peer. I did not add any package (Rule 3 excludes installs). Logged in deferred-items.md.
- Host (05-31): `secrets/svc-permissions` must exist. `scripts/kafka-secrets.mjs` writes it, because permissions now has a subscription.
- The 05-09/05-11 final-refusal gap is untouched. This handler never throws a refusal.

## Known Stubs

None.

## Threat Flags

None beyond the register:
- T-05-70: Phase 4's sender check (`senders.permissions`), then ownership by the stamped `ce_source`.
- T-05-71: `subscriber-foreign-type-audited` (CI) and `redrive-foreign-type-audited` (local, RED then GREEN).
- T-05-72: `subscriber-failed-apply-parks` and `subscriber-retry-lands` (CI). The handler commits only after `applyStored` returns.

## Self-Check: PASSED
