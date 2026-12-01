# E07 · Events and the outbox · Plan

> **Superseded 30 Nov 2026.** This plan's issue list is retired, and its Linear issues are canceled. The work is now planned through GSD: see the matching phase in [`.planning/ROADMAP.md`](../../../.planning/ROADMAP.md), which has one Linear issue per phase. The plan stays as reference for that phase.

Issues for build step 7, in dependency order, from `spec.md` (merged in #12). Each issue is one PR of about 400 changed lines or fewer in one repository, names the requirements it meets and the test that proves it, and fits INVEST. Requirement ids are the spec's. Revised after plan review rounds 1 and 2 (`reviews/plan-r1.md`, `reviews/plan-r2.md`). Issue labels like C3b or S6a keep later numbers stable.

**Repositories** (README; CP §3.3): `chassis` is `Outer-Pale/chassis` (the `@outer-pale/chassis-*` packages, the template and the reusable workflow); `setpiece` is `Outer-Pale/set-piece-project` (the generator, the platform init image, `sample`, the fixture service and the chain test).

**Before any issue starts** (spec §2): E03, E04, E05 and E06 have passed their exit checks, and OQ-1 to OQ-3 are answered (decision log D-005 to D-007). Nothing here is built while the build is paused (D-001).

## Order

Chassis issues C1 to C20b come first, in the order listed, then one chassis release. Setpiece issues S1 to S5 need only C3 and C4 (the declarations and `platform/index.json` formats), so they can run beside C5 to C20b. S6a onward needs the release.

```
C1? ─ C2 ─ C3 ─ C3b ─ C4 ─ C5 ─ C6 ─ C7 ─ C8 ─ C9 ─ C10 ─ C11 ─ C12 ─ C13 ─ C14 ─ C15 ─ C16 ─ C17 ─ C18 ─ C20a ─ C20b ─ release
                └─ S1 ─ S2 ─ S3 ─ S4 ─ S5 ───────────────────────────────────────────────────────────────────┐
                                                      release ─ S6a ─ S6b ─ S7a ─ S7b, S8, S9, S12 ; S9 ─ S10 ─ S11 ; S6a ─ S13
```

## Chassis issues (`Outer-Pale/chassis`)

### C1 · chassis-db: the event tables migration *(only if E06 didn't ship them, OQ-3)*
- Needs: E06's `chassis-db`.
- Adds `chassis_outbox`, `chassis_heartbeat`, `chassis_inbox`, `chassis_parked`, `chassis_delivery`, the index `chassis_outbox_version` and the publication `chassis_outbox_pub`, with the `<db>_cdc` grants, to the `chassis_migrations` track.
- Meets: E7-W-3, W-4.
- Test: integration `chassis-tables-match-design` (schema snapshot against CP §4.2). **If C1 is skipped, C5 adds this test** against E06's tables.

### C2 · chassis-events: the envelope
- Needs: chassis-core's `ctx`.
- The TypeBox envelope; filling it from a request or message context; the `ce_type`, `ce_subject` and `ce_dataschema` formats.
- Meets: E7-W-14, W-8 (the builder), W-10 (formats), W-11.
- Test: unit `envelope-matches-cloudevents-schema`, `ce-type-format`, `dataschema-names-revision`.

### C3 · Declarations: the event fields in `declarations.json`
- Needs: `chassis declarations export` (step 3).
- `events(...)` in `defineService`: declared event types `{ type, major, rev, kind, schema }`, aggregates, subscriptions, command targets and accepted command senders, exported into `contracts/<svc>/declarations.json` in the C0020 20.1 format. This is what the generator reads (CP §4.10).
- Meets: E7-T-2, and the input for E7-G-1, G-2, G-4, G-6, G-9.
- Test: snapshot of the exported `declarations.json` for a fixture service; type test that a declaration without `kind` fails.

### C3b · Schema revisions and AsyncAPI export
- Needs: C3. Fixes the contract-package layout `schemas/<ce_type>/<rev>.json` that C6 and C12 read.
- Export `contracts/<svc>/schemas/<ce_type>/<rev>.json` (JSON Schema 2020-12, open content model; including chassis audit schemas) and `asyncapi.yaml`.
- Meets: E7-S-1 (export), S-5.
- Test: export fixture; `$schema` and open-model checks; AsyncAPI 3.1 validation.

### C4 · chassis-core: `platform/index.json` and the refusal to start without it
- Needs: C3.
- The file's schema (senders per service, tenant list, an owned-types field left empty until step 8), the start-up reader, and the refusal when a service that subscribes to commands has no file (P-13).
- Meets: E7-G-9 (chassis part).
- Test: unit `refuses-start-without-index`, on a command-subscriber fixture inside the chassis repo; schema test of a sample file.

### C5 · chassis-events: `trx.publish`
- Needs: C1 (or E06), C2, C3, C3b.
- The chassis sets the topic; the write-time type check; the schema check before commit; the version from `trx.change`, consecutive versions for several events, and a commit with a change and no event fails.
- Meets: E7-W-5 (events), W-6, W-7 (events), W-8 (integration), W-12; W-3 and W-4 if C1 was skipped.
- Size watch: if it grows past the limit, move `change-without-event-fails-commit` and consecutive versions into a C5b before C6.
- Test: integration `invalid-payload-fails-change` (event case), `envelope-from-context`, `change-without-event-fails-commit`, `several-events-take-consecutive-versions`; unit `undeclared-type-refused-at-write`, `topic-is-set-by-chassis`, `publish-requires-change-result`; type test that `trx.publish` has no topic parameter.

### C6 · chassis-events: `trx.command` and `trx.audit`
- Needs: C5.
- `trx.command` accepts only declared targets and validates against the receiver's contract package; `trx.audit` writes `audit.<svc>`; no aggregate version on either.
- Meets: E7-W-5 (commands, audit), W-7 (commands), W-13 (write part).
- Test: integration `invalid-payload-fails-change` (command case), `command-and-audit-rows`; unit `undeclared-target-refused`.

### C7 · chassis-testing: the outbox assertion helper and Kafka container
- Needs: C6.
- Meets: E7-C-16 (the helper), E7-W-9 (its integration test).
- Test: integration `second-writer-refused-by-unique-index`; the helper's own tests.

### C8 · Consumer: client, delivery count, message context, offset after commit
- Needs: C2, C7.
- `@platformatic/kafka` client; the delivery count in its own committed transaction; each record in `db.tx` with a `message` context; the offset committed after the database commit.
- Meets: E7-C-12 (client), C-8 (the count), C-10 (steps 1 and 4).
- Test: integration on real Kafka `delivery-count-committed-first`, `offset-after-db-commit`, `message-context-from-headers`.

### C9 · Consumer: inbox, duplicates, and handler publishes
- Needs: C8.
- The inbox read (step 3) and the inbox row on success (step 4); a handler's `trx.publish` in the inbox transaction; no path deletes inbox rows.
- Meets: E7-C-1, C-13, C-14.
- Test: integration `duplicate-no-second-effect`, `handler-publish-atomic-with-inbox`, `inbox-rows-not-deleted`.

### C10 · Consumer: the basic park
- Needs: C9.
- Parking a failed record in a fresh transaction with no inbox row, `on conflict do nothing`; the parked-key check that appends later records behind a parked key (step 2); parking at the third delivery, after an inbox check.
- Meets: E7-C-2 (park and append), C-8 (third delivery), C-10 (step 2).
- Test: integration `failed-record-parked-without-inbox`, `later-records-append-behind-parked-key`, `third-delivery-parks-without-handler`.

### C11 · Consumer: the sender check and unknown types
- Needs: C4, C10.
- Step 1a for events, audit and commands (declared senders from `platform/index.json`; the type part; handlers by (topic, type)); step 1b (skip unknown events and audit; park unknown commands with one exception report); stable event codes.
- Meets: E7-C-5, C-6 (logic), C-7 (skip and park).
- Test: integration `foreign-type-dropped`, `handler-chosen-by-topic-and-type`, `undeclared-sender-dropped`, `unknown-event-skipped`, `unknown-command-parked`.

### C12 · Consumer: the schema check on receipt
- Needs: C11.
- Step 1c: events against the highest installed revision of their major; commands against the receiver's own schema; missing or mistyped required fields park; unknown fields are ignored.
- Meets: E7-C-4.
- Test: integration `missing-field-parked` (event and command), `unknown-field-ignored`.

### C13 · Consumer: trace continuation and the Kafka import lint
- Needs: C8.
- Meets: E7-C-15 (span), C-12 (lint).
- Test: integration `consumer-span-continues-traceparent`; lint `no-kafka-import-outside-chassis-events`.

### C14 · Parking: retries, reports and the metric
- Needs: C12.
- The 1 s, 5 s, 30 s, 2 min schedule with jitter, five attempts, each counted in its own transaction; one report at the first park and one when attempts run out (C0024 R-1); the parked count per subscriber as a metric.
- Meets: E7-C-2 (retries, reports, metric).
- Test: integration `retry-schedule-and-reports` (with a test clock), `parked-metric`.

### C15 · Parking: redrive and the per-key lock
- Needs: C14.
- The redrive CLI (no HTTP route); `pg_advisory_xact_lock(hashtext(subscriber || ':' || partition_key))` shared with the parked-key check; a redriven record is checked against the inbox first.
- Meets: E7-C-3, C-2 (redrive in order).
- Test: integration `redrive-in-order`, `redrive-and-consumer-serialise`; unit `no-redrive-route`.

### C16 · Parking: pause on failure, and the start-up retry
- Needs: C15.
- Pause the partition and seek back when parking fails; retry unknown-type parked keys at start-up (P-11). Adds the full `consumer-step-order` suite now that every step exists.
- Meets: E7-C-10 (pause, full order), C-7 (start-up retry).
- Test: integration `parking-failure-pauses-partition`, `unknown-type-retried-at-startup`, `consumer-step-order` (one case per step, real Kafka).

### C17 · Discard
- Needs: C15, C3b.
- `chassis events discard <subscriber> <key>`, writing an audit record; the discard audit schema committed through C3b's export (chassis audit schemas).
- Meets: E7-C-11.
- Test: integration `discard-is-audited`; export diff shows the audit schema.

### C18 · `outsideTransaction` mode
- Needs: C15.
- The checks first; `commit(connection?)` and `commit(conn, { audit })`; the session lock on a dedicated connection; returning without `commit` is a failure.
- Meets: E7-C-9 (chassis part).
- Test: integration `outside-transaction-commit` with a fixture subscriber.

### C20a · Reusable workflow: export diff, revision checks, the Pages job
- Needs: C3b.
- Export-and-diff of `contracts/`; refuse an edited committed revision (merge-base tree); check each new revision against every earlier one of its major; the Pages full-site rebuild in one `concurrency` group.
- Meets: E7-S-1 (CI), S-2, S-3, S-4 (workflow).
- Test: CI fixtures `edited-revision-fails`, `breaking-rev-fails`, `additive-rev-passes`; workflow check of the `concurrency` group.

### C20b · Template v4
- Needs: C20a, C3.
- Template v4 adds `src/events/example.ts` (one state event).
- Meets: E7-T-1 (template part).
- Test: the template renders, and its generated service's CI passes.

**Chassis release.** A minor version of every package C1 to C20b changed: `chassis-core` (C3's declarations export, C3b, C4), `chassis-db` (if C1 ran), `chassis-events`, `chassis-testing`, the reusable workflow (C20a) and template v4 (C20b). Setpiece takes it through Renovate.

## Setpiece issues (`Outer-Pale/set-piece-project`)

### S1 · Generator: the connector config
- Needs: E05's generator, C3 (declarations format).
- `connect/<svc>.json` as CP §4.2, names substituted, `errors.tolerance=none`, the `cmd` alternative only with declared targets; refuses an aggregate named `audit` and a bad service name.
- Meets: E7-G-1, G-2, W-10 (generator part).
- Test: generator tests `cmd-alternative-only-with-targets`, `refuses-reserved-aggregate-and-bad-name`; snapshots for a fixture and a hyphenated name.

### S2 · Generator: `kafka/init.sh`
- Needs: S1.
- Topics with partitions and retention (R-10; `cmd.*` per OQ-2); `svc-*` users; read ACLs on declared topics and the group prefix.
- Meets: E7-G-4 (generated part), G-5, G-6.
- Test: generator snapshot of `kafka/init.sh`.

### S3 · Generator: the connector containers and secrets
- Needs: S2.
- `<svc>-connector` (only with `events(...)`): ordering, waits for Connect, 120 s give-up, CP §4.12b hardening; `connect` and `kafka-init` extended with each service's secrets.
- Meets: E7-G-7 (generated part), G-4 (secret extensions).
- Test: generator snapshots; `docker compose config` validates.

### S4 · Generator: `platform/index.json`, and the CI diff
- Needs: S3, C4 (file format).
- Meets: E7-G-9 (generated part), G-10.
- Test: generator snapshot; CI `pnpm platform:generate && git diff --exit-code`.

### S5 · The platform init image
- Needs: S3.
- `platform/images/init/` with curl, jq and the connector scripts; build, push, sign keyless from Setpiece's workflow, pin by digest; `${IMAGE_INIT:?}`; `build-local` writes the pinned line to `.env.dev`.
- Meets: E7-G-8; E7-G-7 (the connector scripts' behaviour: put the config, wait for `RUNNING`, restart a failed task, give up after 120 s).
- Test: `docker compose config` fails without `IMAGE_INIT`; `build-local` writes the line; exact-identity `cosign verify` passes and a wrong path fails; script tests against a stub Connect REST API for each outcome.

### S6a · `sample` on template v4
- Needs: the chassis release, S4, S5.
- `copier update` to v4; `sample` publishes its event, subscribes to `ev.sample.example` with a test-only handler that fails on request, declares the subscription, and has test-only paths that write an undeclared type and that exit the process in a handler. `sample`'s own tests use the outbox helper for E7-W-1 and E7-W-12. Generated files are regenerated and committed.
- Meets: E7-T-1, C-16 (use), W-1 and W-12 (`sample`'s helper tests), fixtures for W-6, C-2, C-8.
- Test: CI green after `copier update`; `sample`'s outbox-helper tests; generated-file diff clean.

### S6b · The command-subscriber fixture service
- Needs: S6a.
- A test-only service that accepts `sample`'s fixture command, has `sample` as its declared sender, and has an `outsideTransaction` subscriber. On `sample`'s side: it declares the fixture as a command target, adds a test-only path that calls `trx.command`, and takes the fixture's contract package. Both services' generated files (including `sample`'s connector, now with the `cmd` alternative) are regenerated and committed.
- Meets: fixtures for W-13, C-6, C-9; E7-G-9 (the real fixture refuses to start without `platform/index.json`).
- Test: CI green; generated-file diff clean; start-up test `fixture-refuses-start-without-index`.

### S7a · Chain test: the harness and the first delivery tests
- Needs: S6a. Runs on Compose on `harry-msi-server`.
- The chain harness: bring-up with `scripts/up`, an admin producer, direct owner inserts, a consumer probe.
- Meets: E7-W-1, W-2 (clauses 1, 2).
- Test: `rollback-publishes-nothing`, `commit-arrives-with-every-header`, `commit-survives-connector-restart`.

### S7b · Chain test: three kinds, undeclared types, a second writer
- Needs: S7a, S6b.
- Meets: E7-W-6, W-9, W-13 (clauses 6, 11).
- Test: `three-kinds-delivered`, `undeclared-type-on-compose`, `second-writer-on-compose`.

### S8 · Chain test: the connector filter and access rules
- Needs: S7a.
- Meets: E7-G-3, G-4 (re-checks), G-5, G-7 (ready) (clause 12).
- Test: `foreign-topic-row-dropped-by-filter`, `service-principal-cannot-produce`, `connect-producer-only-on-three-prefixes`, `kafka-init-idempotent`, `connector-container-ready`.

### S9 · Chain test: the consumer's sender checks and the trace
- Needs: S7a, S6b.
- Meets: E7-C-1, C-5, C-6, C-15 (clauses 3, 7, 13).
- Test: `duplicate-no-second-effect`, `foreign-type-dropped-on-compose`, `forged-record-dropped-with-event-code`, `undeclared-command-sender-dropped`, `command-target-mismatch-dropped`, `trace-continues-across-kafka`.

### S10 · Chain test: poison keys and missing fields
- Needs: S9.
- Meets: E7-C-2, C-4 (clauses 4, 5).
- Test: `poison-key-parks-alone-and-redrives-in-order`, `missing-field-parked-on-receipt`.

### S11 · Chain test: process killers, `outsideTransaction`, task restart
- Needs: S10.
- Meets: E7-C-8, C-9, G-7 (restart) (clauses 9, 10).
- Test: `process-killer-parked-at-third-delivery`, `outside-transaction-on-compose`, `failed-task-restarted-by-up`.

### S12 · Slot heartbeat and the recovery runbook
- Needs: S7a.
- The runbook script and its doc; the test-only Compose override with a small `max_slot_wal_keep_size`, applied outside `scripts/up`.
- Meets: E7-R-1, R-2, R-3 (clause 14).
- Test: `heartbeat-moves-quiet-slot`, `slot-recovery-runbook`.

### S13 · The first real schema publish
- Needs: S6a (committed revisions using the released workflow), OQ-1 (the domain).
- Meets: E7-S-4 (real publish).
- Test: the Pages URL for `sample`'s first revision returns the committed file byte for byte.

**Stage 6** then runs the exit criterion as one command (the chain suite S7a to S12, plus the CI clauses 8 and 15) and saves its raw output to `exit-evidence.md`. G3 is the gate at the end: park for Harry.

## Coverage (every requirement has an issue)

| Req | Issues | | Req | Issues | | Req | Issues |
|---|---|---|---|---|---|---|---|
| W-1 | S6a, S7a | | G-1 | S1 | | C-1 | C9, S9 |
| W-2 | S7a | | G-2 | S1 | | C-2 | C10, C14, C15, S10 |
| W-3 | C1 (or C5) | | G-3 | S8 | | C-3 | C15 |
| W-4 | C1 (or C5) | | G-4 | S2, S3, S8 | | C-4 | C12, S10 |
| W-5 | C5, C6 | | G-5 | S2, S8 | | C-5 | C11, S9 |
| W-6 | C5, S7b | | G-6 | S2 | | C-6 | C11, S9 |
| W-7 | C5, C6 | | G-7 | S3, S5, S8, S11 | | C-7 | C11, C16 |
| W-8 | C2, C5 | | G-8 | S5 | | C-8 | C8, C10, S11 |
| W-9 | C7, S7b | | G-9 | C4, S4, S6b | | C-9 | C18, S11 |
| W-10 | C2, S1 | | G-10 | S4 | | C-10 | C8, C10, C16 |
| W-11 | C2 | | S-1 | C3b, C20a | | C-11 | C17 |
| W-12 | C5, S6a | | S-2 | C20a | | C-12 | C8, C13 |
| W-13 | C6, S6b, S7b | | S-3 | C20a | | C-13 | C9 |
| W-14 | C2 | | S-4 | C20a, S13 | | C-14 | C9 |
| T-1 | C20b, S6a | | S-5 | C3b | | C-15 | C13, S9 |
| T-2 | C3 | | R-1 | S12 | | C-16 | C7, S6a |
| | | | R-2 | S12 | | | |
| | | | R-3 | S12 | | | |
