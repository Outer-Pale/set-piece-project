---
phase: 04-events-through-the-outbox
plan: 26
subsystem: platform-chain-ci
tags: [chain, ci, debezium, kafka, postgres, outbox, connector]
requires: ["04-36", "04-17", "04-04"]
provides:
  - ".github/workflows/chain.yml: the CI chain job (Postgres 18, Kafka 4.4 with SASL SCRAM and the 4.10 base ACLs, Debezium Connect 3.7)"
  - "platform/chain/: standalone vitest package (no chassis import) with src helpers and the connector-level clause tests"
  - "platform/chain/ci/compose.chain.yaml + compose wrapper: test-only stand-in for Phase 1's compose.base.yaml"
  - "test names commit-arrives-with-every-header, commit-survives-connector-restart, rollback-publishes-nothing, foreign-topic-row-dropped-by-filter, slot-override-matches-base-command"
affects: [04-28, 04-37, 04-29, 04-30]
key-files:
  created:
    - .github/workflows/chain.yml
    - platform/chain/package.json
    - platform/chain/pnpm-lock.yaml
    - platform/chain/pnpm-workspace.yaml
    - platform/chain/vitest.config.ts
    - platform/chain/src/target.ts
    - platform/chain/src/kafka-cli.ts
    - platform/chain/src/psql.ts
    - platform/chain/src/outbox-row.ts
    - platform/chain/src/connect-rest.ts
    - platform/chain/ci/compose
    - platform/chain/ci/compose.chain.yaml
    - platform/chain/ci/secrets-init.sh
    - platform/chain/ci/base-kafka-init.sh
    - platform/chain/ci/kafka-start.sh
    - platform/chain/ci/connect-start.sh
    - platform/chain/ci/sql/0002_events.sql
    - platform/chain/ci/sql/SOURCE.txt
    - platform/chain/test/headers.test.ts
    - platform/chain/test/rollback.test.ts
    - platform/chain/test/foreign-topic.test.ts
    - platform/chain/test/base-command.test.ts
  modified:
    - .gitignore
    - platform/generate/compose.ts
    - platform/generate/test/compose-services.test.ts
    - platform/generate/test/golden/compose.services.yaml
    - compose.services.yaml
decisions:
  - "platform/chain is a standalone pnpm package like platform/generate, not in the root workspace: the job installs no chassis package and needs no GitHub Packages token"
  - "chassis-db's 0002_events.sql is vendored byte for byte into platform/chain/ci/sql (sha256 and source in SOURCE.txt) and applied as sample_owner where the real stack runs sample-migrate"
  - "Kafka is read with the console consumer inside the kafka container; the CloudEvent is assembled and checked by hand, not with chassis-events' envelope schema"
status: complete
commits: 2
plan_head_before: d5b7af42e09afd4951e323b8f84b352a7ad1af9b
plan_head_after: see the final docs commit
actuals:
  tokens: 11500
  tasks: 2
  commits: 2
---

# Phase 4 Plan 26: The CI chain job Summary

The generated `connect/sample.json` runs through the signed init image's `connector-up.sh` against real Postgres 18, Kafka 4.4 (SCRAM and ACLs) and Debezium Connect 3.7 in GitHub Actions, and the connector-level clauses 1, 2 and 12 pass by name.

## Evidence

- Green run: `chain` workflow **46631404431** on commit `ffce880` (job 142584…, read through REST; `gh run list` is not available here).
- Log: `PASS connector cdc-sample RUNNING`, then vitest verbose, project `ci`: 4 files, 5 tests, all passed, 103.77 s:

| Test | Clause | Result | Time |
|------|--------|--------|------|
| commit-arrives-with-every-header | 2 | pass | 2.2 s |
| commit-survives-connector-restart | 2 (E7-W-2) | pass | 6.3 s |
| foreign-topic-row-dropped-by-filter | 12 (E7-G-3) | pass | 64.4 s |
| rollback-publishes-nothing | 1 (E7-W-1) | pass | 30.2 s |
| slot-override-matches-base-command | 04-17 note | pass | 16 ms |

- The tracer checks each of the 14 outbox columns against its header by value, `ce_source=sample`, `ce_specversion=1.0`, `content-type: application/json`, key = `aggregateid`, body = the payload, exactly one record, and that `ce_time` is RFC 3339 and the same instant as the `timestamptz` column (RESEARCH A8 holds: the Debezium header rendering is acceptable).
- `docker stats --no-stream`, before the tests and after them (these are the stand-in's three containers; limits 512 MiB, 1 GiB, 1 GiB):

| Container | Before | After |
|-----------|--------|-------|
| chain-connect-1 | 438.1 MiB | 440.4 MiB |
| chain-postgres-1 | 63.1 MiB | 62.3 MiB |
| chain-kafka-1 | 455.5 MiB | 697.3 MiB |

- The first run (46630641973, commit 8237cd7) failed at `connector-up.sh` with its usage message. Everything before it, including SASL SCRAM, the 4.10 ACLs, the generated `kafka/init.sh`, Connect with override policy `None` and `connect-producer`, worked first time.
- Image digests (read from the registries on 1 Dec 2026): `postgres:18@sha256:64c8b0d3…a9328`, `apache/kafka:4.4.0@sha256:833b867a…77e0f`, `quay.io/debezium/connect:3.7@sha256:4a8f4ac1…b1fb0f`. Phase 1's pin wins on the host (OQ-8).
- Local checks: `compose config` validates, `shellcheck` is clean on the new scripts, `pnpm --dir platform/generate test`: 179 passed, `platform:generate --check` current.

## Deviations from Plan

**1. [Rule 1 - Bug] The generated `<svc>-connector` command repeated the image's entrypoint.**
- **Found during:** Task 1, first CI run.
- **Issue:** the init image's `ENTRYPOINT` is `connector-up.sh`, and plan 04-14's generator emitted `command: [connector-up.sh, cdc-<svc>, /connect/<svc>.json]`, so the script got three arguments and exited 2 with its usage text. The same bug is in the committed `compose.services.yaml` for `sample-connector` and `sample-sink-connector`, which would have failed on the host.
- **Fix:** `platform/generate/compose.ts` now emits `[cdc-<svc>, /connect/<svc>.json]`; the golden file, the unit test and `compose.services.yaml` were regenerated. The image and its digest are unchanged.
- **Commit:** ffce880. Hash labels did not change.

**2. platform/chain is not in the root `pnpm-workspace.yaml`.** The plan lists that file. The root lockfile is a stub resolved from GitHub Packages in CI, so joining the workspace would make the chain job depend on the registry and the D-13 grant. The package is standalone (own `pnpm-workspace.yaml` and lockfile, as `platform/generate` is). 04-28 can add it to the root workspace if the host project needs `@outer-pale/chassis-testing`.

**3. No chassis package in the chain job (the brief's constraint).** The plan had `@outer-pale/chassis-db` run `migrate` and `chassis-events` supply `buildHeaders` and the envelope schema. Instead:
- `0002_events.sql` is vendored from chassis commit 0dc0831 (`platform/chain/ci/sql/`, hash and reasoning in `SOURCE.txt`) and applied as `sample_owner`. The chassis repository is private and is not readable with this repository's `GITHUB_TOKEN`, so building tarballs there in CI was not possible either. Refresh the copy whenever chassis-db's events migration changes, or switch to `chassis migrate` once the packages install in CI.
- Rows are inserted as plain SQL (`src/outbox-row.ts`) and the CloudEvent is checked by hand (required attributes, `specversion` 1.0, RFC 3339 `time`, URL `dataschema`, data equals payload) instead of with chassis-events' `EnvelopeSchema`.

**4. Extra files.** `src/connect-rest.ts` (Connect REST through curl in the connect container), `ci/secrets-init.sh`, `ci/kafka-start.sh`, `ci/connect-start.sh` and `test/base-command.test.ts` (04-17 asked that the slot-test override be asserted against the base command; it passes). They are not in the plan's file list.

**5.** The plan's verify commands use `gh run list` / `gh run view`; run state and logs were read through REST `gh api` instead.

## Stand-in versus what Phase 1 is expected to ship

- One default Compose network, not `data`, `services` and `ops`; no `pg/hba.d` allowlist or `include_dir`; no hardening (`cap_drop`, read-only, non-root, `pids_limit`) except the init container's `user`; no fluentd logging. Network isolation checks (K-6, Phase 1 SC-4) are not covered here.
- Kafka: `kafka-start.sh` is written to the 4.10 text (KRaft, static quorum on `127.0.0.1:9093` PLAINTEXT, SASL_PLAINTEXT SCRAM-SHA-512 on 9092, StandardAuthorizer, `super.users=User:admin;User:ANONYMOUS`, `auto.create.topics.enable=false`). The test principals `svc-sample` and `admin` have their secrets mounted inside the kafka container, which the host will not do; the console consumer signs in with them there.
- ACLs: `base-kafka-init.sh` grants `connect` All on topic prefix `connect-` and group `connect-cluster`, and `connect-producer` Write on the prefixes `ev.`, `audit.`, `cmd.`; the rest comes only from the generated `kafka/init.sh`. Nothing beyond 4.10 was needed: Connect needed no cluster-level ACL.
- Connect: worker passwords are read from `/run/secrets` by `connect-start.sh` and exported just before the Debezium entrypoint; `producer.delivery.timeout.ms` is 3 600 000. Phase 1's file may differ in how it reaches the same worker settings.
- Postgres: the tests run SQL as roles over the container's local socket (trusted in the image) rather than over TCP with passwords. `pg-init-services` and `sample-migrate` run as root in the stand-in, not as 65532.
- `sample-migrate` is a `psql` one-shot of the vendored SQL, not the chassis `migrate` command; the chassis idempotency track (0001) and the service's own track are not applied.
- Secrets are random hex written by `secrets-init.sh`; the real `scripts/secrets-init` also makes the Keycloak, OpenFGA and Grafana secrets.

## OQ-6 (offsets reset)

Not exercised here. The plan's tests do not call `DELETE /connectors/<name>/offsets`; that is the `slot-recovery-runbook` test in plan 04-37 (RESEARCH OQ-6, 04-17), which reuses this stand-in. If Connect answers 400 there, that plan stops and reports as written. This run only proved that `PUT /connectors/cdc-sample/stop` and `/resume` work on the Debezium connector (the restart test).

## Pending (host, Harry or later plans)

- `HARRY-ACTIONS.md` "Reconcile": plan 04-30 is to add the line that the CI job runs the stand-in and must switch to Phase 1's `compose.base.yaml` when it lands (not added here).
- The tests' `host` project (every file, `CHAIN_TARGET=host`, `scripts/compose`) is a placeholder until 04-28.
- The full chain on Compose and the host `docker stats` are plan 04-29.

## Checkpoints auto-resolved (D-14)

None.

## Known Stubs

None.

## Threat Flags

None. T-04-75 (foreign and internal topics) is mitigated and proven by `foreign-topic-row-dropped-by-filter` with a row naming `connect-configs`; T-04-76 (secrets) by `platform/chain/ci/.secrets/` being git-ignored (`git check-ignore -q` exits 0) and written at job start. The ACL prohibition holds: the stand-in grants only what 4.10 and the generated `kafka/init.sh` state.

## Self-Check: PASSED

All listed files exist; commits 8237cd7 and ffce880 are on `claude/out-197-phase-4` and the green run is for ffce880. `grep -rc "@platformatic/kafka" platform/chain/src platform/chain/test` prints 0 for every file.
