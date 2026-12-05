---
phase: 04-events-through-the-outbox
plan: 37
subsystem: platform-chain-ci
tags: [chain, ci, kafka, acl, heartbeat, slot-recovery, debezium, runbook]
requires: ["04-26", "04-17", "04-12"]
provides:
  - "platform/chain/test/{unique-index,principals,kafka-init,heartbeat,slot-recovery}.test.ts in the `ci` project"
  - "platform/chain/src/connector-config.ts: generatedConfig, putConfig, ensureRunning"
  - "test names second-writer-refused-by-unique-index, service-principal-cannot-produce, connect-producer-only-on-three-prefixes, kafka-init-idempotent, heartbeat-moves-quiet-slot, slot-recovery-runbook"
affects: [04-28, 04-29, 04-30]
key-files:
  created:
    - platform/chain/test/unique-index.test.ts
    - platform/chain/test/principals.test.ts
    - platform/chain/test/kafka-init.test.ts
    - platform/chain/test/heartbeat.test.ts
    - platform/chain/test/slot-recovery.test.ts
    - platform/chain/src/connector-config.ts
  modified:
    - platform/chain/vitest.config.ts
    - scripts/slot-recovery
decisions:
  - "The runbook test applies platform/chain/overrides/slot-test.yaml with `-f` through the CI compose wrapper and recreates postgres, then recreates it again without the override; scripts/up is never involved"
  - "WAL for the invalidation is written with a table in the `postgres` database (100000 x 1000 bytes per round, then pg_switch_wal and CHECKPOINT, up to 120 s), so the sample slot has nothing to decode"
  - "The re-snapshot order check is the originals followed by the same ids again, per key: ids[0..2] and ids[-2..] both equal the key's rows in version order"
status: complete
commits: 3
plan_head_before: 5b936c6
plan_head_after: see the final docs commit
actuals:
  tokens: 14000
  tasks: 2
  commits: 3
---

# Phase 4 Plan 37: The CI chain job, part 2 Summary

The unique index, the Kafka principals, kafka-init idempotence, the quiet-slot heartbeat and the slot recovery runbook all pass against real Postgres 18, Kafka 4.4 and Debezium Connect 3.7 in the `chain` workflow, and the first real run of `scripts/slot-recovery` found and fixed a bash-only expansion that dash rejects.

## Evidence

- Green run: `chain` workflow **46638012664** on commit `cbf59e4` (job log read through REST). vitest verbose, project `ci`: 9 files, 11 tests, all passed.

| Test | Clause | Result | Time |
|------|--------|--------|------|
| second-writer-refused-by-unique-index | 11 (E7-W-9) | pass | 6.5 s |
| service-principal-cannot-produce | 11 (E7-G-4) | pass | 23.0 s |
| connect-producer-only-on-three-prefixes | 11 (E7-G-5) | pass | 94.8 s |
| kafka-init-idempotent | 11 | pass | 98.3 s |
| heartbeat-moves-quiet-slot | E7-R-1 | pass | 67.5 s |
| slot-recovery-runbook | 14 (E7-R-2, E7-R-3) | pass | 39.3 s |
| the five tests of 04-26 | 1, 2, 12 | pass | |

- Unique index: one psql session holds an insert open (`pg_sleep(6)`), a second inserts the same tenant, aggregate type, aggregate id and version; the first commits, the second fails with SQLSTATE 23505 naming `chassis_outbox_version`, and exactly one row exists.
- Principals: as `svc-sample`, producing to `ev.sample.example` is refused with an authorization error and the record is not on the topic (read as `admin`). As `connect-producer`, `ev.x`, `audit.x` and `cmd.x` accept the record (confirmed on the topic) and `other.x` and `connect-configs` refuse it. The topics are created first so a refusal is the ACL, not a missing topic.
- kafka-init: `compose run --rm --no-deps kafka-init` a second time exits 0; `kafka-configs --describe` shows `retention.ms=-1` on `ev.sample.example` and `audit.sample`, `2592000000` on `cmd.sample-sink`, and `PartitionCount: 3` on `ev.sample.example`.
- Heartbeat: a test copy of `connect/sample.json` with `heartbeat.interval.ms` 5000 is put to Connect; with writes only to the `postgres` database, `confirmed_flush_lsn` of `cdc_sample` rises past the value taken after settling. The generated config is put back afterwards. Note the heartbeat's own `heartbeat.action.query` also writes in `sample`; the test shows the slot moves while the application is quiet, not which of the two moved it.
- Runbook: override applied (`show max_slot_wal_keep_size` = 64MB), two keys with two versions each delivered once, connector stopped, WAL written and checkpointed until `invalidation_reason = 'wal_removed'` and `wal_status = 'lost'` (a looser invalidation fails the test), `scripts/slot-recovery sample` exits 0 with `PASS slot recovery sample`, the connector and task are RUNNING, and each key's records on `ev.sample.example` are the originals followed by the same two ids in version order.
- `docker stats --no-stream` after the green run (the stand-in's three containers; limits 512 MiB, 1 GiB, 1 GiB):

| Container | After the green run |
|-----------|---------------------|
| chain-postgres-1 | 38.5 MiB |
| chain-connect-1 | 456.9 MiB |
| chain-kafka-1 | 429.0 MiB |

## OQ-6 answer

`DELETE /connectors/cdc-sample/offsets` was accepted by Debezium 3.7 on a stopped connector. The script's step 3 treats any 2xx as success and exits 3 otherwise; it exited 0 in run 46638012664. The unproven fallback in `docs/runbooks/slot-recovery.md` was not needed. After the reset and resume the connector took a fresh snapshot (`snapshot.mode=initial`, `order by seq`) and re-sent every retained row. The exact status code was not printed by the script (2xx only).

## Deviations from Plan

**1. [Rule 1 - Bug] `scripts/slot-recovery` used `${@:2}` inside `sh -c` in the postgres container.**
- **Found during:** Task 2, first CI run (46634703431, commit 7bd5ad4). The runbook test failed before step 1 and, because the slot was by then lost, later files in that run failed too (the connector could not obtain a valid slot).
- **Issue:** the postgres image's `sh` is dash, which rejects `${@:2}` (bad substitution). 04-17's tests ran against a fake Compose that never executed the inner script, so this was invisible until a real container ran it.
- **Fix:** the inner script is POSIX (`u=$1; shift; ... "$@"`). `node --test scripts/test/` 33 pass; `shellcheck` clean.
- **Files modified:** `scripts/slot-recovery` (not in this plan's list; 04-17's file).
- **Commit:** cbf59e4. The same run's cleanup also hid the real error behind a second one, so the test now keeps the first failure and times out at 600 s (heartbeat 300 s) instead of the 180 s default.

**2. Extra file.** `platform/chain/src/connector-config.ts` (config put with a JSON body, `ensureRunning`, the generated config). Not in the plan's file list; it is new and used only by the heartbeat and runbook tests.

**3. Shared file.** `platform/chain/vitest.config.ts` (also listed by 04-28) got one additive edit: the five new files in the `ci` include. 04-28's changes to the same file did not conflict (push was a fast-forward).

**4. The plan's third behaviour bullet "override is the base command plus one flag"** is not a second test here: `slot-override-matches-base-command` (04-26) already asserts it, and the runbook test asserts the running server reports `64MB`.

**5. WAL for the invalidation** comes from a table in `postgres` filled in rounds, as the plan says; the rounds are repeated until the reason appears rather than a single `generate_series`.

**6.** Run state and logs were read through REST `gh api`, not `gh run list` / `gh run view`.

## Pending (host, Harry or later plans)

- On `harry-msi-server` the same tests run in the `host` project (04-28, 04-29) against the real base stack. The runbook test there recreates the real Postgres with the 64MB override and must be run when nothing else needs the stack. The `curl` in the real Connect container and `jq` on the host are the same ones used here and in CI.
- The stand-in differences listed in 04-26's summary still apply (one network, no hardening, no `pg_hba` allowlist).

## Checkpoints auto-resolved (D-14)

None.

## Known Stubs

None.

## Threat Flags

None. T-04-100 (a service principal producing) is mitigated and proven by `service-principal-cannot-produce` against the real ACLs; T-04-101 (events lost on slot invalidation) by `slot-recovery-runbook` with `wal_removed` and the re-snapshot in order.

## Self-Check: PASSED

Files exist: the five tests, `platform/chain/src/connector-config.ts`. Commits 8824da4, 7bd5ad4 and cbf59e4 are on `claude/out-197-phase-4`; the green run is for cbf59e4. `grep -c "wal_removed" platform/chain/test/slot-recovery.test.ts` prints 2.
