# Phase 4: exit evidence (partial, host half pending)

Harry's list for gate G3: [HARRY-ACTIONS.md](HARRY-ACTIONS.md).

Status on 2026-12-01: plan 04-29 (the host run on `harry-msi-server`) has not happened, because the host is a stop for Harry. This file was created by plan 04-30 from the SUMMARYs so the CI-proven rows are recorded honestly. No host output is claimed. Plan 04-29 adds the host sections (command, full output, date, commit hash) and fills in every row marked pending. Nothing here has been edited to hide a result.

Source of the clauses: design-checkpoint §6 step 7 "Done when", as the E07 spec §1 table assigns them (`epics/E07-events-and-the-outbox/notes/spec.md`).

## What the CI runs are

- The `chain` workflow runs the generated connector against real Postgres 18, Kafka 4.4 and Debezium Connect 3.7, but in a test-only stand-in (`platform/chain/ci/`: one network, no hardening, no `pg_hba`, no chassis packages). It is evidence, not the Compose proof the spec asks for.
- The chassis runs are integration tests of the consumer and writer code in `Outer-Pale/chassis` CI, also not the Compose proof.
- The host column is the proof the exit check needs: `scripts/chain-check` on `harry-msi-server`, plan 04-29.

## Done-when table

Chassis run ids are for the merge of the named plan. Chain runs: `chain` run 46631404431 (plan 04-26) and run 46638012664 (plan 04-37, commit cbf59e4).

| # | Clause | Test | CI proof | Host proof |
|---|--------|------|----------|------------|
| 1 | a rollback publishes nothing | `rollback.test.ts` (ci), `rollback-publishes-nothing` | `chain` run 46631404431 (stand-in) | pending: 04-29 on harry-msi-server |
| 2 | a commit always arrives with every header | `headers.test.ts` (ci) | `chain` run 46631404431 (stand-in) | pending: 04-29 on harry-msi-server |
| 3 | a duplicate has no second effect | `duplicate-no-second-effect` (host) | chassis run 46608589009 (04-13, inbox integration) | pending: 04-29 on harry-msi-server |
| 4 | a poison key parks alone and redrives in order, with no message lost to the inbox | `poison-key-parks-alone-and-redrives-in-order` (host) | chassis runs 46612189747 (04-18, parking) and 46615919229 (04-19, redrive) | pending: 04-29 on harry-msi-server |
| 5 | an event missing a required field is parked on receipt | `missing-field-parked-on-receipt` (host) | chassis run 46612189747 (04-18, schema-invalid parked) | pending: 04-29 on harry-msi-server |
| 6 | an undeclared event type is refused at write | `undeclared-type-refused-on-compose` (host) | chassis run 46605902414 (04-10, unit) | pending: 04-29 on harry-msi-server |
| 7 | another service's type on its own topic is dropped by the sender check | `foreign-type-dropped-on-compose` (host) | chassis run 46610500907 (04-15, integration) | pending: 04-29 on harry-msi-server |
| 8 | an edited committed schema revision fails CI | `edited-revision` gate in `schema-gates.test.ts` (13 tests) | chassis run 46604222239 (04-08, merge f25678b4a64d13774c1c0dfff42d61bec7a755fd); sample's and sample-sink's "schema revisions unchanged (EVT-04)" passed in `services` run 47921823644 (commit 8531bca, 7 Dec 2026) | not applicable (CI clause) |
| 9 | `outsideTransaction` mode commits the inbox row in its own transaction | `outside-transaction-on-compose` (host) | chassis run 46617805057 (04-33, integration, 7 tests) | pending: 04-29 on harry-msi-server |
| 10 | a record that kills the process is parked after three deliveries | `process-killer-parked-at-third-delivery` (host) | chassis run 46612189747 (04-18, third-delivery rule) | pending: 04-29 on harry-msi-server |
| 11 | two outbox writers at one version, one refused by the unique index | `second-writer-refused-by-unique-index` (ci) | `chain` run 46638012664 (stand-in) | pending: 04-29 on harry-msi-server |
| 12 | an outbox row naming another service's topic is dropped by the connector filter | `foreign-topic.test.ts` (ci) | `chain` run 46631404431 (stand-in) | pending: 04-29 on harry-msi-server |
| 13 | a forged record is dropped by the sender check, which logs its stable event code | `forged-record-dropped-with-event-code` (host) | chassis run 46610500907 (04-15, event codes) | pending: 04-29 on harry-msi-server |
| 14 | the slot recovery runbook works | `slot-recovery-runbook` (ci), with the test-only override outside `scripts/up` | `chain` run 46638012664 (stand-in; OQ-6 answered, DELETE offsets accepted) | pending: 04-29 on harry-msi-server |
| 15 | the generator writes the `cmd` alternative only when a service declares targets | `cmd-alternative-only-with-targets` in `connect.test.ts` | `generate` run 46604007159 (04-09, commit 69b4215) | not applicable (CI clause) |

## Other CI proofs (earlier evidence)

- 04-37: kafka-init idempotent, principals (`service-principal-cannot-produce`, `connect-producer-only-on-three-prefixes`), heartbeat moves a quiet slot: `chain` run 46638012664, 11 tests passed.
- 04-27: the Pages build job with `deploy: false` passed on the branch; the real Pages URL is pending Harry enabling Pages (HARRY-ACTIONS "After the OUT-197 merge").
- 04-21: chassis 0.1.6 published, publish run 46621941512.
- 04-35: template-check run 46625197787.

## Host sections (04-29)

Pending: 04-29 on harry-msi-server. Each section will hold the command, full output, date and commit hash for: `scripts/up` and the connector status, `scripts/chain-check`, and the final `compose ps` and `show max_slot_wal_keep_size` after the run. Reconcile commits, if any, are recorded there.
