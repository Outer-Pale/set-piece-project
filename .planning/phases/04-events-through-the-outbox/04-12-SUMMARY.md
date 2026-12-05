---
phase: 04-events-through-the-outbox
plan: 12
subsystem: platform-generator
tags: [generator, kafka, acl, secrets, compose]
requires: ["04-09"]
provides:
  - "buildKafkaInit(declarations) in platform/generate/kafka-init.ts, written to kafka/init.sh by generate() when a service has events"
  - "scripts/kafka-secrets.mjs: kafkaSecrets({ secrets, root }) writes svc-<name> per subscribing service"
  - "compose.services.yaml overrides for kafka-init (svc secrets, script bind mount, hash label) and connect (<db>_cdc secrets)"
affects: [04-14, 04-26, 04-28, 04-37]
key-files:
  created:
    - platform/generate/kafka-init.ts
    - platform/generate/test/kafka-init.test.ts
    - platform/generate/test/golden/kafka-init.sh
    - scripts/kafka-secrets.mjs
    - scripts/test/kafka-secrets.test.mjs
  modified:
    - platform/generate/main.ts
    - platform/generate/compose.ts
    - platform/generate/test/compose-secrets.test.ts
    - platform/generate/test/compose.test.ts
    - platform/generate/test/compose-services.test.ts
    - platform/generate/test/golden/compose.services.yaml
    - platform/generate/test/fixtures/events/sample.json
    - platform/generate/test/fixtures/compose-db/sample.json
    - platform/generate/test/fixtures/compose.base.fixture.yaml
    - .github/workflows/generate.yml
    - .github/workflows/compose.yml
    - .planning/phases/04-events-through-the-outbox/HARRY-ACTIONS.md
decisions:
  - "cmd.<x> is created for every service that declares commands or acceptsCommandsFrom, and for every declared commandTarget, so the connector's cmd alternative never points at a missing topic (auto-create is off)"
  - "audit.* and cmd.* topics have 1 partition; only ev.* has 3 (the plan names partitions for ev and the heartbeat only)"
  - "Heartbeat topic retention is one hour (Claude's discretion)"
status: complete
commits: 4
plan_head_before: 05ca727a2c83a5930f18091020f9af0073355eb8
plan_head_after: 8144bc6d4cdc5043f994a316048ff579d96ab32d
actuals:
  tokens: 16000
  tasks: 3
  commits: 4
---

# Phase 4 Plan 12: kafka/init.sh and the Kafka secrets Summary

`pnpm platform:generate` now writes `kafka/init.sh` (topics with retention re-applied on every run, read-only `svc-<name>` SCRAM users with read ACLs on declared topics and the `<svc>.` group prefix, and `connect-producer` write on each heartbeat topic), and `compose.services.yaml` extends `kafka-init` and `connect` with the matching secrets.

## Commits

`plan_head_before` is the parent of fea544b. The range also contains 9418460, plan 04-17's summary commit from the parallel run; it is not this plan's. `commits: 4` counts this plan's own.

- fea544b `feat(04): generator writes kafka/init.sh ...` (task 1, and the behaviour cases of task 2, which live in the same test file)
- a047cc1 `feat(04): kafka-secrets writes one svc-<name> password ...` (task 2)
- f8a6329 `feat(04): kafka-init and connect receive the generated script and Kafka secrets ...` (task 3)
- 8144bc6 `ci(04): read only the services block when listing generated services ...` (fix to my own task 3, see deviations)

## Checks run

- `pnpm --dir platform/generate test`: 15 files, 162 tests passed (kafka-init.test.ts 14, including `golden: kafka init for sample`, `no write for services`, `connect-producer heartbeat ACL`, `re-applied configs`, `hyphenated`, `no events, no script`; compose-secrets.test.ts gained `connect gets sample_cdc` and `kafka-init gets svc-sample` cases).
- `node --test scripts/test/`: 29 pass, 0 fail (kafka-secrets: file mode 0444, 32 chars, no newline, re-run keeps it, no file without subscriptions, CLI prints names only).
- `bash -n` and `shellcheck` on `platform/generate/test/golden/kafka-init.sh`: clean. shellcheck is also a step in `generate.yml`.
- `node platform/generate/main.ts --check`: "Generated files are current (7)".
- `grep -c "retention.ms=2592000000"` on the golden prints 1; `grep -c "svc-sample"` on the compose golden prints more than 1 (secrets, mount and top-level entry).
- CI for 8144bc6, read through the REST API (`gh run list` replaced, as the brief allows): generate run 46605763442 success, compose run 46605763148 success.

## Deviations from Plan

**1. [Rule 3 - Blocking] compose.yml listed generated services by grepping the golden file**
- **Found during:** task 3 CI (compose run 46605654816 failed at "every generated service has each hardening key").
- **Issue:** the grep for `^  name:` also matched the new top-level secret `svc-sample`; and `kafka-init` and `connect` are override-only entries (no hardening keys, defined by the base file).
- **Fix:** list names from the `services:` block only, and skip `kong`, `connect` and `kafka-init` (overrides of base services) in the hardening and data-network loops.
- **Files modified:** `.github/workflows/compose.yml` (not in the plan's file list)
- **Commits:** f8a6329 (exclusions), 8144bc6 (services-block awk)

**2. [Rule 1 - plan ambiguity] `cmd.<svc>` rule**
The plan text says `cmd.<svc>` is created "when the service declares `commands`" while its truth says "for a service that receives commands". I used the union stated under decisions, which covers both readings and every connector target.

**3. [Rule 3] Compose test helpers and an old test**
`compose.test.ts`, `compose-services.test.ts` and `compose-secrets.test.ts` got a `kafka/init.sh` entry in their stub file map (the hash label reads it). The old test "`_cdc` nowhere" became "`_cdc` reaches only `connect`".

**4. Fixtures.** `events/sample.json` and `compose-db/sample.json` gained a subscription to `ev.sample.example` (the second also an events block); `events/sample.json` also declares a command and accepts commands from `sample-peer`. The connect golden is unchanged.

## Assumed paths for Phase 1 (reconcile, recorded in HARRY-ACTIONS)

- Admin client config: `/etc/kafka/admin.properties` (script default, override with `ADMIN_CONFIG`). Kafka tools in `/opt/kafka/bin` (`KAFKA_BIN`), bootstrap `kafka:9092`.
- `kafka-init` gets the script at `/kafka/init.sh` (read-only bind of `./kafka/init.sh`); the base `kafka-init` command must run it.
- Connect reads `<db>_cdc` at `/run/secrets/<db>_cdc`, the path the generated connector's `${dir:/run/secrets:<db>_cdc}` names.
- The base `kafka-init` still needs `connect-producer` write on the `ev.`, `audit.` and `cmd.` prefixes; this plan adds only the heartbeat grant.

## Pending (needs the host)

Nothing here runs against a real broker: whether `kafka-acls.sh`, `kafka-configs.sh` and the SCRAM `--add-config` accept these exact arguments is proved by 04-37 (CI chain job) and 04-28 (host).

## Checkpoints auto-resolved (D-14)

None. D-19 (30 days) is implemented as stated and recorded in HARRY-ACTIONS for Harry's confirmation in 04-30.

## Known Stubs

None.

## Threat Flags

None. T-04-34 to T-04-37 are mitigated: no write-class operation for any `svc-` principal (test greps the script), read only on declared topics and the own group prefix, mode 0444 and names-only output, and retention re-applied on every run.

## Self-Check: PASSED

Files present: kafka-init.ts, kafka-init.test.ts, golden/kafka-init.sh, scripts/kafka-secrets.mjs and its test. Commits fea544b, a047cc1, f8a6329 and 8144bc6 are on `claude/out-197-phase-4` and pushed.
