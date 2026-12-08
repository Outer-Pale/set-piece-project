---
phase: 04-events-through-the-outbox
plan: 14
subsystem: platform-generator
tags: [generator, compose, connector, platform-index, kafka]
requires: ["04-12", "04-04"]
provides:
  - "<svc>-connector one-shot in compose.services.yaml for each service that declares events; the service waits for it"
  - "buildPlatformIndex in platform/generate/platform-index.ts; platform/index.json written by generate() and mounted read-only in every service"
  - "svc-<name> secret at /run/secrets/chassis/kafka-password for a service with subscriptions"
  - "compose workflow: IMAGE_INIT required, only -connector entries on data"
affects: [04-23, 04-26, 04-28, 04-37]
key-files:
  created:
    - platform/generate/platform-index.ts
    - platform/generate/test/platform-index.test.ts
    - platform/generate/test/events-pair.ts
    - platform/generate/test/golden/platform-index.json
    - platform/index.json
  modified:
    - platform/generate/compose.ts
    - platform/generate/main.ts
    - platform/generate/test/compose-services.test.ts
    - platform/generate/test/compose-secrets.test.ts
    - platform/generate/test/compose.test.ts
    - platform/generate/test/connect.test.ts
    - platform/generate/test/kafka-init.test.ts
    - platform/generate/test/golden/compose.services.yaml
    - compose.services.yaml
    - .github/workflows/compose.yml
decisions:
  - "platform/index.json `tenants` holds tenant ids (UUIDs, what the token's tenant_id carries), in deploy/tenants.yaml order"
  - "The index is written and mounted for every service even when no service declares events, so a release that changes it recreates every service (design-checkpoint 4.12b)"
  - "The connector's depends_on on <svc>-migrate is added only when the service has a database, so Compose never names a missing service"
  - "The connector mounts connect/<svc>.json as a long-form bind mount like the other entries, not the short string in the plan text"
status: complete
commits: 3
plan_head_before: 4e41b25a52a2b48e06e9d539fcea5af8ddca4087
plan_head_after: a08cd08faed76284c176ff38ba15d34aa24efb3b
actuals:
  tokens: 14000
  tasks: 3
  commits: 3
---

# Phase 4 Plan 14: connectors, platform/index.json and the Kafka secret Summary

`pnpm platform:generate` now emits `<svc>-connector` for each events-using service (init image `${IMAGE_INIT:?}`, `data` network only, waits for `kafka-init`, `<svc>-migrate` and a healthy `connect`), makes the service wait for it, writes `platform/index.json` and mounts it in every service, and gives subscribing services their Kafka password.

## Commits

- 1c0ad4b `feat(04): generator writes <svc>-connector and sample waits for it` (task 1, tracer)
- 9fb087e `feat(04): platform/index.json, its mount in every service, and the Kafka password secret` (task 2)
- a08cd08 `ci(04): compose config requires IMAGE_INIT and only a connector joins data` (task 3)

## Checks run

- `pnpm --dir platform/generate test`: 16 files, 177 tests passed (new: 5 connector cases, 5 platform-index cases, 2 Kafka-secret cases).
- `node platform/generate/main.ts --check`: "Generated files are current (8)".
- `jq -e '.ownedTypes == {}' platform/generate/test/golden/platform-index.json` printed `true`; `grep -c "sample-connector:"` on the golden prints at least 1; `grep -c IMAGE_INIT .github/workflows/compose.yml` prints 3.
- CI for a08cd08, read through the REST API (`gh run list` replaced, as the brief allows): `generate` run 46607087694 success, `compose` run 46607087609 success. The `services` workflow run 46607088390 fails with the known missing-chassis-tags error, not this plan's.
- `pnpm` prints ERR_PNPM_FETCH_401 on install here (no read:packages token, D-15); the generator itself has no chassis dependency and ran and tested normally.

## Checkpoints auto-resolved (D-14)

None.

## Deviations from Plan

**1. [Rule 3 - Blocking] Existing tests needed the new hash inputs and fixtures**
- Test file maps gained `connect/sample.json` and `platform/index.json`; the CP-1 test now exempts `-connector` entries; the edge-auth and sample compose tests expect the index mount and label (sample previously had no label).
- `platform/generate/test/events-pair.ts` (new): the events fixtures `sample` and `sample-peer` collided on a Kong route once `generate()` had to see both. `sample` accepts commands from `sample-peer`, and the new sender check (T-04-43) needs it declared, so the `connect.test.ts` and `kafka-init.test.ts` `generate()` cases now use the pair with the peer's route renamed.

**2. [Rule 3] The plan said "output unchanged" for `--check`**
Because every service now mounts the index, the committed `compose.services.yaml` gained the mount and a hash label, and `platform/index.json` is a new committed file. Both regenerated and committed in task 2.

**3. Task 3 hardening loop**
The loop already listed names from the `services:` block, so `-connector` entries are covered without a change; I added a check that the golden contains one, and that each connector is on exactly `data`.

## Known costs and notes

- The connector name `cdc-<svc>` keys Connect's committed offsets in its offsets topic; renaming it makes Debezium re-snapshot-or-resume from the slot, so it is costly to change (RESEARCH "Runtime State Inventory").
- The `config fails when IMAGE_INIT is unset` and data-network jq checks ran in CI only (no Docker here); both compose runs were green.

## Known Stubs

None.

## Threat Flags

None. T-04-41, T-04-42 and T-04-43 are mitigated as planned.

## Pending (host)

Nothing for this plan. The connector actually running against Connect is proven by plans 04-26 and 04-29.

## Self-Check: PASSED

Files exist (`platform/generate/platform-index.ts`, `platform/index.json`, golden `platform-index.json`); commits 1c0ad4b, 9fb087e and a08cd08 are on `claude/out-197-phase-4`.
