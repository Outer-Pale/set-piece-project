---
phase: 04-events-through-the-outbox
plan: 28
subsystem: platform-chain-host
tags: [chain, host-tests, faults-override, chain-check, vitest, kafka, loki, tempo]
requires: ["04-26", "04-24", "04-25", "04-36"]
provides:
  - "platform/chain host project: 15 named clause tests in test/host/ (listed by vitest list --project host with the ci files)"
  - "scripts/chain-check: faults override up outside scripts/up, host run, PASS/FAIL per test, EXIT trap that restores sample and deletes run-tagged rows"
  - "platform/chain/overrides/faults.yaml: TESTING__FAULTS=true on sample only"
  - "host-lint job in chain.yml; shellcheck and bash -n of scripts/chain-check in slot-recovery-lint"
affects: [04-29, 04-30]
key-files:
  created:
    - platform/chain/src/edge.ts
    - platform/chain/src/faults.ts
    - platform/chain/src/logs.ts
    - platform/chain/src/traces.ts
    - platform/chain/src/host.ts
    - platform/chain/src/hostdb.ts
    - platform/chain/overrides/faults.yaml
    - platform/chain/tsconfig.json
    - platform/chain/test/host/refusals.test.ts
    - platform/chain/test/host/duplicates.test.ts
    - platform/chain/test/host/poison.test.ts
    - platform/chain/test/host/receipt.test.ts
    - platform/chain/test/host/commands.test.ts
    - platform/chain/test/host/connector-and-trace.test.ts
    - scripts/chain-check
  modified:
    - platform/chain/package.json
    - platform/chain/pnpm-lock.yaml
    - .github/workflows/chain.yml
    - .github/workflows/slot-recovery-lint.yml
decisions:
  - "Host tests build their own Kafka headers by hand and produce through the console producer in the kafka container (platform/chain imports no chassis package, 04-26), so chassis-events buildHeaders is not used"
  - "The redrive proof reads order from chassis_inbox.received_at, not testing_effects: the redrive process never configures faults (04-24), so it writes no effect rows"
  - "typescript ^5.9.3 added to platform/chain (same range as the workspace catalog) so tsc --noEmit can run; platform/chain is not in the root workspace"
status: complete
completed: 2026-12-01
plan_head_before: 5b936c6
actuals:
  tokens: 30000
  tasks: 3
  commits: 3
---

# Phase 4 Plan 28: The host chain tests for every consumer-side clause, and scripts/chain-check Summary

The host project of `platform/chain` now has one named test for each remaining E07 chain clause that needs the whole platform, plus `scripts/chain-check`, which applies a test-only faults override to `sample`, runs them and puts everything back. Status is **partial**: nothing here has run against containers (no Docker; the run is plan 04-29).

## Commits (branch claude/out-197-phase-4, pushed)

- `93a866b` test(04): host chain harness, faults override and scripts/chain-check with the two refusal tests (Task 1)
- `9fcd678` test(04): host tests for duplicates, poison keys, process killer, forgeries and the three record kinds (Task 2)
- `5232d36` test(04): host tests for the person actor, connector containers, failed-task repair and the trace across Kafka (Task 3)

## Checks run (locally)

- `tsc --noEmit` in `platform/chain`: clean (exit 0).
- `vitest list --project host`: 26 names, the 15 below plus the 11 files of the `ci` project (04-26 and 04-37), which the host glob `test/**/*.test.ts` includes.
- `bash -n scripts/chain-check`: exit 0. `shellcheck scripts/chain-check`: clean. `scripts/chain-check --dry-run` prints the steps and exits 0 without touching Compose. `scripts/chain-check --help` and `--list` work.
- Trap proof with a fake Compose (`.work/fake-compose-chain`, not committed): a run killed part-way still called `up -d --no-deps --force-recreate sample` without `-f` and then the three cleanup `psql` calls, so the override does not outlive the run (D-29).
- `grep -c trap scripts/chain-check` prints 5; `grep -c TESTING__FAULTS compose.services.yaml` prints 0.
- CI on `5232d36` (read through REST): `slot-recovery-lint` run 46634028466 success; `chain` run 46634028521, job `host-lint` (142595702190) success with the full test list in its log (all four Task 3 names present). The `chain` job's connector-level step (04-26 and 04-37 files, Docker) was still running when this was written; see Pending.

Full `vitest list --project host` output:

```
[host] test/base-command.test.ts > slot-test override > slot-override-matches-base-command
[host] test/foreign-topic.test.ts > connector: an outbox row cannot reach a foreign or internal topic > foreign-topic-row-dropped-by-filter
[host] test/headers.test.ts > connector: committed rows arrive > commit-arrives-with-every-header
[host] test/headers.test.ts > connector: committed rows arrive > commit-survives-connector-restart
[host] test/heartbeat.test.ts > heartbeat (E7-R-1) > heartbeat-moves-quiet-slot
[host] test/kafka-init.test.ts > kafka-init (clause 11) > kafka-init-idempotent
[host] test/principals.test.ts > kafka principals (E7-G-4, E7-G-5, clause 11) > service-principal-cannot-produce
[host] test/principals.test.ts > kafka principals (E7-G-4, E7-G-5, clause 11) > connect-producer-only-on-three-prefixes
[host] test/rollback.test.ts > connector: a rollback publishes nothing > rollback-publishes-nothing
[host] test/slot-recovery.test.ts > slot recovery runbook (E7-R-2, E7-R-3, clause 14) > slot-recovery-runbook
[host] test/unique-index.test.ts > outbox: one event per aggregate version (E7-W-9, clause 11) > second-writer-refused-by-unique-index
[host] test/host/commands.test.ts > host: the three record kinds > three-kinds-delivered
[host] test/host/commands.test.ts > host: the three record kinds > outside-transaction-on-compose
[host] test/host/connector-and-trace.test.ts > host: actor, connector and trace > person-actor-in-headers
[host] test/host/connector-and-trace.test.ts > host: actor, connector and trace > connector-container-ready
[host] test/host/connector-and-trace.test.ts > host: actor, connector and trace > failed-task-restarted-by-up
[host] test/host/connector-and-trace.test.ts > host: actor, connector and trace > trace-continues-across-kafka
[host] test/host/duplicates.test.ts > host: duplicates > duplicate-no-second-effect
[host] test/host/poison.test.ts > host: poison keys and process killers > poison-key-parks-alone-and-redrives-in-order
[host] test/host/poison.test.ts > host: poison keys and process killers > process-killer-parked-at-third-delivery
[host] test/host/receipt.test.ts > host: records that are wrong on receipt > missing-field-parked-on-receipt
[host] test/host/receipt.test.ts > host: records that are wrong on receipt > forged-record-dropped-with-event-code
[host] test/host/receipt.test.ts > host: records that are wrong on receipt > undeclared-command-sender-dropped
[host] test/host/receipt.test.ts > host: records that are wrong on receipt > command-target-mismatch-dropped
[host] test/host/refusals.test.ts > host: what the chassis refuses to publish or to take in > undeclared-type-refused-on-compose
[host] test/host/refusals.test.ts > host: what the chassis refuses to publish or to take in > foreign-type-dropped-on-compose
```

## Deviations from Plan

**1. [Rule 3 - Blocking] No `buildHeaders`.** The plan says to build hand-made headers with chassis-events' `buildHeaders`. `platform/chain` imports no chassis package (04-26: the chassis repo is unreadable to this repo's token), so `src/host.ts` `produce()` writes the headers itself, with every required `ce_*` attribute of the envelope schema.

**2. [Rule 1 - Bug in plan] Redrive order is read from the inbox.** The plan expects A's effects "in `seq` order" after the redrive. The redrive CLI builds its own wiring and never calls `configureFaults` (04-24), so faults are off there and it writes no `testing_effects` rows. The test asserts `PASS redrive ... 3 handled`, an empty parked table for the key, and the three inbox rows in `received_at` order equal to the Kafka order. B's effects are asserted as before.

**3. [Rule 3 - Blocking] `tsc` needed a dependency and a tsconfig.** `platform/chain` had neither, and `pnpm --filter platform-chain` does not reach it (standalone package). Added `typescript ^5.9.3` (the workspace catalog's range; installed 5.9.3, passed the supply-chain policy), `tsconfig.json` and a `typecheck` script. CI runs `pnpm --dir platform/chain exec tsc --noEmit`.

**4. `/tmp` check (04-24, 04-25 notes).** `compose.services.yaml` gives `sample` `read_only: true` with `tmpfs: /tmp` and `user: 65532`, so `/tmp/faults-off` is writable (a tmpfs is mode 1777). No tmpfs added. A container restart wipes the flag, which the process-killer test relies on only for its tail end.

**5. Process-killer test turns faults off after the park.** The parked record's retry timer would run the `exit:` handler again; `faultsOff()` runs right after the park is seen, and the "next record flows" proof uses the inbox, not `testing_effects`, because effects are not written with faults off.

**6. `test/**/*.test.ts` was left as the host glob.** It already picks up `test/host/`. The `ci` files (socket `psql` as the role) will likely need a host variant on the real stack; 04-29 decides. `vitest.config.ts` was not edited.

**7. Verify commands:** `gh run list` and `gh run view` were replaced by REST reads (`actions/runs?head_sha=`, `.../jobs`, `.../jobs/<id>/logs`). `pnpm --filter platform-chain` was replaced by `--dir platform/chain` (or the `node_modules/.bin` tools).

## Checkpoints auto-resolved (D-14)

None.

## Assumptions 04-29 must reconcile on the host (not proven; nothing here ran on Compose)

- `scripts/compose` must accept `-f <file>` before the sub-command (scripts/chain-check passes the override that way) and `ps --format '{{.Health}}'`.
- The Loki and Tempo names are guesses: container `lgtm`, Loki `http://localhost:3100`, Tempo `http://localhost:3200`, stream selector `{service_name="<svc>"}`, all settable (`CHAIN_LOGS_CONTAINER`, `CHAIN_LOGS_URL`, `CHAIN_LOGS_SELECTOR`, `CHAIN_TRACES_URL`, `CHAIN_TRACES_CONTAINER`). The observability container needs `curl`.
- Superuser access follows `scripts/data-check` (TCP in the postgres container, `/run/secrets/postgres_password`); database names `sample` and `sample_sink` are settable (`CHAIN_SAMPLE_DB`, `CHAIN_SINK_DB`).
- The console producer's header format (`parse.headers` with the delimiters `~D~`, `~H~`, `~K~`, `~F~`) was not run; a Kafka 4.4 flag difference would show as a produce failure in the first receipt test.
- `three-kinds-delivered` asserts that the event, audit and command share one `ce_correlationid`; the chassis may mint them separately. If so, drop that assertion rather than the test.
- `failed-task-restarted-by-up` assumes Debezium's task goes FAILED when its login is revoked and the task restarted, and that `scripts/up` (Phase 1, not on this branch) re-runs the connector containers.
- The ci-project files run on the host through the same glob; their socket `psql` as `sample_owner` may not work against the real Postgres.
- Test running time: the poison test waits out the 5-attempt retry schedule (up to about 3 minutes, test timeout 420 s); the process-killer test waits for two container restarts.

## Pending

- Done 8 Dec 2026: every test ran on Phase 1's stack in the `stack-chain` workflow and passed (run 48076636391), with the changes listed in [04-29-SUMMARY.md](04-29-SUMMARY.md). Status moved from partial to complete then.
- (Original note) Host run of every test: plan 04-29 on `harry-msi-server`. Not proven here.
- The `chain` job's connector-level step on `5232d36` (run 46634028521) was still in progress at write time. It runs the 04-26 and 04-37 `ci` files, not this plan's code; the plan's `host-lint` job in the same run is green.

## Needs Harry: tags

None.

## Known Stubs

None.

## Threat Flags

None new. T-04-79: `scripts/chain-check` removes the override and recreates `sample` in an EXIT trap (proved with a fake Compose), restores `<db>_cdc` login, and deletes rows tagged with the run id. T-04-80: tokens come from files and are never printed; the token request failure message carries the status only; the script prints test names, PASS/FAIL and the first 300 characters of an assertion message. T-04-81: the admin producer is used only through `exec` inside the test run.

## Self-Check: PASSED

- Commits `93a866b`, `9fcd678`, `5232d36` are on `origin/claude/out-197-phase-4`.
- `scripts/chain-check`, `platform/chain/overrides/faults.yaml`, `platform/chain/src/{edge,faults,logs,traces,host,hostdb}.ts` and the six files in `platform/chain/test/host/` exist.
