# Phase 4: exit evidence

Harry's list and the gate G3 decision: [HARRY-ACTIONS.md](HARRY-ACTIONS.md).

Status on 2026-12-08: every clause has its proof. Plan 04-29 was re-planned on 7 Dec 2026 (Harry) to run the chain on Phase 1's real stack in GitHub Actions, in the `stack-chain` workflow, instead of on `harry-msi-server`. The stack column below is that run. The file was first created by plan 04-30 from the SUMMARYs with the stack rows pending; nothing here has been edited to hide a result.

Source of the clauses: design-checkpoint §6 step 7 "Done when", as the E07 spec §1 table assigns them (`epics/E07-events-and-the-outbox/notes/spec.md`).

## What the CI runs are

- The `chain` workflow runs the generated connector against real Postgres 18, Kafka 4.4 and Debezium Connect 3.7, but in a test-only stand-in (`platform/chain/ci/`: one network, no hardening, no `pg_hba`, no chassis packages). It is evidence, not the Compose proof the spec asks for.
- The chassis runs are integration tests of the consumer and writer code in `Outer-Pale/chassis` CI, also not the Compose proof.
- The stack column is the proof the exit check needs: `scripts/up --dev` brings Phase 1's whole stack up from a clean checkout on a GitHub Actions runner, then `scripts/chain-check` runs the `host` project of `platform/chain` against it (plan 04-29, workflow `.github/workflows/stack-chain.yml`).

## Done-when table

Chassis run ids are for the merge of the named plan. Chain runs: `chain` run 46631404431 (plan 04-26) and run 46638012664 (plan 04-37, commit cbf59e4).

| # | Clause | Test | CI proof | Stack proof (stack-chain run) |
|---|--------|------|----------|------------|
| 1 | a rollback publishes nothing | `rollback.test.ts` (ci), `rollback-publishes-nothing` | `chain` run 46631404431 (stand-in) | `rollback-publishes-nothing` passed, `stack-chain` run 48076636391 |
| 2 | a commit always arrives with every header | `headers.test.ts` (ci) | `chain` run 46631404431 (stand-in) | `commit-arrives-with-every-header` passed, `stack-chain` run 48076636391 |
| 3 | a duplicate has no second effect | `duplicate-no-second-effect` (host) | chassis run 46608589009 (04-13, inbox integration) | `duplicate-no-second-effect` passed, `stack-chain` run 48076636391 |
| 4 | a poison key parks alone and redrives in order, with no message lost to the inbox | `poison-key-parks-alone-and-redrives-in-order` (host) | chassis runs 46612189747 (04-18, parking) and 46615919229 (04-19, redrive) | `poison-key-parks-alone-and-redrives-in-order` passed, `stack-chain` run 48076636391 |
| 5 | an event missing a required field is parked on receipt | `missing-field-parked-on-receipt` (host) | chassis run 46612189747 (04-18, schema-invalid parked) | `missing-field-parked-on-receipt` passed, `stack-chain` run 48076636391 |
| 6 | an undeclared event type is refused at write | `undeclared-type-refused-on-compose` (host) | chassis run 46605902414 (04-10, unit) | `undeclared-type-refused-on-compose` passed, `stack-chain` run 48076636391 |
| 7 | another service's type on its own topic is dropped by the sender check | `foreign-type-dropped-on-compose` (host) | chassis run 46610500907 (04-15, integration) | `foreign-type-dropped-on-compose` passed, `stack-chain` run 48076636391 |
| 8 | an edited committed schema revision fails CI | `edited-revision` gate in `schema-gates.test.ts` (13 tests) | chassis run 46604222239 (04-08, merge f25678b4a64d13774c1c0dfff42d61bec7a755fd); sample's and sample-sink's "schema revisions unchanged (EVT-04)" passed in `services` run 47921823644 (commit 8531bca, 7 Dec 2026) | not applicable (CI clause) |
| 9 | `outsideTransaction` mode commits the inbox row in its own transaction | `outside-transaction-on-compose` (host) | chassis run 46617805057 (04-33, integration, 7 tests) | `outside-transaction-on-compose` passed, `stack-chain` run 48076636391 |
| 10 | a record that kills the process is parked after three deliveries | `process-killer-parked-at-third-delivery` (host) | chassis run 46612189747 (04-18, third-delivery rule) | `process-killer-parked-at-third-delivery` passed, `stack-chain` run 48076636391 |
| 11 | two outbox writers at one version, one refused by the unique index | `second-writer-refused-by-unique-index` (ci) | `chain` run 46638012664 (stand-in) | `second-writer-refused-by-unique-index` passed, `stack-chain` run 48076636391 |
| 12 | an outbox row naming another service's topic is dropped by the connector filter | `foreign-topic.test.ts` (ci) | `chain` run 46631404431 (stand-in) | `foreign-topic-row-dropped-by-filter` passed, `stack-chain` run 48076636391 |
| 13 | a forged record is dropped by the sender check, which logs its stable event code | `forged-record-dropped-with-event-code` (host) | chassis run 46610500907 (04-15, event codes) | `forged-record-dropped-with-event-code` passed, `stack-chain` run 48076636391 |
| 14 | the slot recovery runbook works | `slot-recovery-runbook` (ci), with the test-only override outside `scripts/up` | `chain` run 46638012664 (stand-in; OQ-6 answered, DELETE offsets accepted) | `slot-recovery-runbook` passed, `stack-chain` run 48076636391 |
| 15 | the generator writes the `cmd` alternative only when a service declares targets | `cmd-alternative-only-with-targets` in `connect.test.ts` | `generate` run 46604007159 (04-09, commit 69b4215) | not applicable (CI clause) |

## Other CI proofs (earlier evidence)

- 04-37: kafka-init idempotent, principals (`service-principal-cannot-produce`, `connect-producer-only-on-three-prefixes`), heartbeat moves a quiet slot: `chain` run 46638012664, 11 tests passed.
- 04-27: the Pages build job with `deploy: false` passed on the branch; the real Pages URL is pending Harry enabling Pages (HARRY-ACTIONS "After the OUT-197 merge").
- 04-21: chassis 0.1.6 published, publish run 46621941512.
- 04-35: template-check run 46625197787.

## Stack run (04-29)

- Workflow `stack-chain`, run 48076636391, commit ef3a35a, 8 Dec 2026. Evidence artifact `stack-chain-evidence` (`.work/stack-state.txt`, `.work/chain-evidence.txt`).
- Command: `scripts/up --dev`, then `scripts/chain-check` with `.env.dev` sourced (`CHAIN_TARGET=host`).
- Result: all 26 host tests passed. Besides the clauses above: `slot-override-matches-base-command`, `commit-survives-connector-restart`, `heartbeat-moves-quiet-slot`, `kafka-init-idempotent`, `service-principal-cannot-produce`, `connect-producer-only-on-three-prefixes`, `three-kinds-delivered`, `person-actor-in-headers`, `connector-container-ready`, `failed-task-restarted-by-up`, `trace-continues-across-kafka`, `undeclared-command-sender-dropped`, `command-target-mismatch-dropped`.

Reconcile with Phase 1's stack (PR #45, squash a3f6d39 on the Phase 4 branch; PR #58 for the trace test):

- The chain's Kafka console tools run in a test-only `chain-kafka` container (`platform/chain/overrides/kafka-tools.yaml`) with the Kafka client secrets, because Phase 1's `kafka` container mounts only its own.
- Host `psql` signs in as the superuser over TCP and uses `SET ROLE`, because Phase 1's `pg_hba` has no local socket trust.
- The person's tenant is read from Keycloak's organization claim; the test password and Kong certificate come from `secrets/`.
- Log queries select by the `service` field, because Loki's `service_name` label is not the service.
- After a test recreates `sample`, the tests wait until Kong routes to it again (Kong's health checker marks it down first).
- `trace-continues-across-kafka` reads the trace id from the record's `ce_traceparent`. Kong forwarded an unsampled `traceparent` at its default 1% rate, so no spans were exported; `compose.base.yaml` now sets `KONG_TRACING_SAMPLING_RATE: "1.0"` and `KONG_TRACING_INSTRUMENTATIONS: all`, the same lines as Phase 6's 06-07. Whether `sample` adopts a caller's trace at its edge stays Phase 6.
- Kong starts after the routed services again (`depends_on` in the generated Compose file): without it Kong kept the failed DNS lookup for `sample` and the `edge` workflow got 503.
- `chain-check` refuses a deployed host (`/etc/setpiece/deployed`).
