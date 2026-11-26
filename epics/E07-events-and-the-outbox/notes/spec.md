# E07 · Events and the outbox · Spec

Build step 7 of the walking skeleton. Written 25–26 Nov 2026 in the E07 nightly run, ahead of E06 at Harry's request (decision log D-001). Nothing here changes a record.

Sources, by authority (`docs/process/overnight-project-instructions.md`, "Sources"):

- **M0007, M0010, M0025:** `docs/adr/0007`, `0010`, `0025`. Locked.
- **CP:** `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`. Cited as CP §n.
- **S2, S5:** `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md`.
- **C0011, C0012:** `docs/chassis/adr/0011`, `0012`, only the parts their "Superseded by" blocks leave standing.

## 1. Outcome

A chassis service writes a change and its event, command or audit record in one transaction. Debezium delivers it to Kafka with every envelope header, under a source name the platform stamps. Another service consumes it exactly once in effect, parks a failing key alone and redrives it in order. This is **S2's event half on Compose**.

### Exit criterion (CP §6, step 7, "Done when", word for word)

> **S2's event half on Compose:** a rollback publishes nothing; a commit always arrives with every header; a duplicate has no second effect; a poison key parks alone and redrives in order, **with no message lost to the inbox**; an event missing a required field is parked on receipt; an undeclared event type is refused at write; a record carrying another service's type on its own topic is dropped by the sender check; an edited committed schema revision fails CI; `outsideTransaction` mode commits the inbox row in its own transaction; a record that kills the process is parked after three deliveries; two outbox writers at one version, one refused by the unique index; an outbox row naming another service's topic is dropped by the connector filter; a forged record on a topic is dropped by the consumer's sender check, which logs its stable event code; the slot recovery runbook works, with a test-only Compose override, run by the chain test outside `scripts/up`, that sets a small `max_slot_wal_keep_size` so a slot can be invalidated on purpose; the generator writes the `cmd` alternative only when a service declares targets

"On Compose" means on the target host, from a clean checkout, with `scripts/up` (CP §6, preamble).

### Scope (CP §6, step 7, "What")

`chassis-events`; the platform init image (built, pushed and pinned); `platform/index.json` (generated); schema revision files and the Pages publish job; the generator for `kafka/init.sh`, `connect/*.json` and the connector containers; template v4 adds an event, and `sample` subscribes to its own `ev.sample.example` with a test-only handler that fails on request; the subscription is declared, so `kafka-init` grants `svc-sample` read; the platform chain test.

**Out of scope:** anything another step owns. That includes `trx.grant` and `permissions` (step 8), `authclaims.via` (P-5, step 8), the OpenFGA parts (step 8), the snapshot route and views (after the skeleton), pruning (after the skeleton, CP §4.2), alert rules (step 9), and the release signing pins and deploy checks (step 9).

### How this spec was made deeper (deeper-tasks, at Harry's request)

1. **What a top practitioner adds:** each "Done when" clause becomes a named, executable acceptance test with its failure injected on purpose (a crash, a forged record, an invalidated slot), so the test can fail, not just a statement that it passes.
2. **Rawest material:** the master records, the SQL and connector JSON in CP §4.2, and CP §4.10's generator table. The Linear project and epic plan are an index only and are not cited.
3. **Methods:** Given / When / Then per requirement; a failure-mode table (§4) of what breaks if each guard is missing; a traceability matrix (§5) from every R-, P-, K- and M-item to a requirement.
4. **Proof outside us:** the fresh-context reviewer (stage 2); `adr-check` in CI; and, in the build, the raw output of the chain test on Compose and of CI.

## 2. Dependencies (needed before the build, not before this spec)

| # | Needs | From | Source |
|---|---|---|---|
| DEP-1 | `chassis-db`: `db.tx`, `trx.change`, the `chassis_migrations` track, roles `<db>_owner`, `_app`, `_cdc` | E06, step 6 | CP §3.3, §4.3, §4.14 "Who ships the chassis tables' DDL" |
| DEP-2 | `chassis-core`, `chassis-http`, `chassis-testing`, templates v1 to v3, `sample` | E04 (steps 3, 4), E06 (step 6) | CP §6 steps 3, 4, 6 |
| DEP-3 | `compose.base.yaml` with Postgres (`wal_level=logical`), Kafka, Connect, `kafka-init`; `scripts/up`, `scripts/secrets-init`; K-3 and K-5 proven by hand | E03, step 1 | CP §6 step 1; §4.3; §4.10 |
| DEP-4 | The generator (`pnpm platform:generate`) for `compose.services.yaml` and `platform/services.txt` | E05, step 5 | CP §6 step 5; §4.10 |
| DEP-5 | The code repositories `Outer-Pale/chassis` and `Outer-Pale/setpiece`, with CI | E04, step 2 | CP §6 step 2; `README.md` |

On 25 Nov 2026 none of these exist: both code repositories have no commits (decision log D-001).

## 3. Requirements

IDs are `E7-<area>-<n>`. Each names its source and the test that proves it. "Chain test" is the platform test in Setpiece that runs the real Postgres, Debezium, Kafka and consumer chain (CP §4.11). Unit and integration tests follow M0026's layers as CP §4.11 assigns them.

### 3.1 Write side: outbox and envelope

**E7-W-1 · A rollback publishes nothing.** Source: CP §6 "Done when" (clause 1); M0010 Decision.
Given `sample` in `db.tx` calls `trx.change` and `trx.publish`, when the transaction rolls back, then no `chassis_outbox` row exists and no record reaches `ev.sample.example` within 30 s.
Test: chain test `rollback-publishes-nothing`.

**E7-W-2 · A commit always arrives with every header.** Source: CP §6 (2); CP §4.2 table and connector `table.fields.additional.placement`, `dropSource`, `source`, `spec`, `ctype`; M0025 "The envelope"; R-14.
Given a committed `trx.publish`, when the chain runs, then exactly one Kafka record arrives on `ev.sample.example` with: key = `aggregateid` as a plain string; body = the payload as plain JSON with no schema envelope; headers `ce_id`, `ce_type`, `ce_subject`, `ce_time`, `ce_dataschema`, `ce_tenantid`, `ce_aggregateversion`, `ce_correlationid`, `ce_causationid` and `ce_traceparent` (each when set), `ce_authtype`, `ce_authid`, `ce_authclaims`, `ce_source=sample`, `ce_specversion=1.0`, `content-type=application/json`. `ce_authid` is the caller's `sub` and `ce_authclaims` is `{"client_id": …}` (R-14).
And given the connector is restarted between commit and delivery, the record still arrives (at least once).
Test: chain tests `commit-arrives-with-every-header` (each header compared to its outbox column) and `commit-survives-connector-restart`.

**E7-W-3 · The chassis tables, heartbeat and publication are as CP §4.2.** Source: CP §4.2 "The table" and "Inbox and parking", step 1 (`chassis_delivery`); R-1 (`chassis_` prefix); CP §4.14 (chassis-db ships the DDL; see OQ-3).
Given a fresh service database after `<svc>-migrate`, when the schema is read, then `chassis_outbox`, `chassis_heartbeat`, `chassis_inbox`, `chassis_parked`, `chassis_delivery`, the unique index `chassis_outbox_version` and the publication `chassis_outbox_pub` match CP §4.2 column for column, and `<db>_cdc` has exactly the grants listed there.
Test: integration `chassis-tables-match-design` (a schema snapshot).

**E7-W-4 · Constant attributes are not columns.** Source: CP §4.2, first bullet after the table.
`ce_specversion`, `content-type` and `ce_source` are not columns of `chassis_outbox`; the connector adds them.
Test: covered by E7-W-3's snapshot and E7-W-2's header check.

**E7-W-5 · The chassis sets the topic, never service code.** Source: CP §4.2 "The chassis sets `topic`"; C0012 O-1.
`trx.publish` writes `ev.<svc>.<aggregate>` and `trx.audit` writes `audit.<svc>`. `trx.command(target, …)` writes `cmd.<target>` and accepts only declared targets. No public API takes a topic.
Test: unit `topic-is-set-by-chassis`; a type test that `trx.publish` has no topic parameter.

**E7-W-6 · An undeclared event type is refused at write.** Source: CP §6 (6); CP §4.2 "The chassis refuses at write time any event type not in the service's declarations".
Given `sample` declares only its `sample.example.*` types, when service code writes another type, then `trx.publish` throws before commit and no row is written.
Test: unit `undeclared-type-refused-at-write`.

**E7-W-7 · The payload is checked against its schema before commit.** Source: M0025 "An event is checked against its schema before the change commits"; C0012 O-2.
Given an invalid payload, the transaction fails and nothing is written.
Test: unit `invalid-payload-fails-change`.

**E7-W-8 · Envelope attributes come from context, never the caller.** Source: M0025 "A service sets none of these"; C0012 O-4; CP §4.14 "Actor".
`ce_tenantid`, `ce_authtype`, `ce_authid`, `ce_authclaims`, `ce_correlationid`, `ce_causationid` and `ce_traceparent` come from the request or message context. A person is `authtype=app_user`, `authid=<sub>`; a service is `authtype=service_account`, `authid=svc:<name>`.
Test: unit `envelope-from-context`, for a request context and a message context.

**E7-W-9 · Two outbox writers at one version: one is refused.** Source: CP §6 (11); CP §4.2 `chassis_outbox_version`; M0025 "The database refuses two writers at the same number".
Given two transactions inserting `kind='event'` rows with the same tenant, aggregate type, aggregate id and version, when both commit, then exactly one commits and the other fails on `chassis_outbox_version`.
Test: integration `second-writer-refused-by-unique-index`, inserting directly so that `trx.change`'s own 412 (step 6) is not what refuses it.

**E7-W-10 · Event identities.** Source: CP §4.14 (part of R-1); CP §4.2 "Service names".
`ce_type` is `<svc>.<aggregate>.<verb>.v<major>` for an event, `<target>.<command>.v<major>` for a command and `<svc>.audit.<action>.v<major>` for an audit record. `ce_subject` is the aggregate id, the command key or the actor's id. The generator refuses an aggregate named `audit` and any service name outside `[a-z][a-z0-9-]*`.
Test: unit `ce-type-format`; generator test `refuses-reserved-aggregate-and-bad-name`.

**E7-W-11 · `ce_dataschema` names the exact revision.** Source: CP §4.14 "`ce_dataschema`" and "Where `<rev>` comes from"; R-1.
`ce_dataschema` is `<base URL>/<svc>/<ce_type>/<rev>.json`, where `<rev>` is the revision the publisher validated against. The base URL is OQ-1.
Test: unit `dataschema-names-revision`.

### 3.2 Schemas and revisions

**E7-S-1 · Revisions are generated and committed.** Source: CP §4.14 "Where `<rev>` comes from" and "Who owns which schema" (audit records).
Each event type is declared in `src/events/*.ts` as `{ type, major, rev, schema }`. `chassis declarations export` writes `contracts/<svc>/schemas/<ce_type>/<rev>.json`, which is committed. Chassis-supplied audit schemas are exported into the service's own folder under its name.
Test: CI step that runs the export and `git diff --exit-code contracts/`.

**E7-S-2 · An edited committed schema revision fails CI.** Source: CP §6 (8); R-1 "CI refuses to change a published revision" and "against git (the merge-base tree), not against the live site".
Given a committed `<rev>.json`, when a change edits it, then CI fails.
Test: CI fixture `edited-revision-fails`.

**E7-S-3 · A new revision is checked against every earlier revision of its major.** Source: M0025 "CI checks each schema against every earlier schema of its version"; R-1; CP §4.14.
A `rev+1` that removes, renames or retypes a field fails CI; one that adds an optional field passes. A breaking change needs a new major.
Test: CI fixtures `breaking-rev-fails` and `additive-rev-passes`.

**E7-S-4 · The Pages publish job.** Source: R-1 ("Every Pages deploy rebuilds the full site", "one `concurrency` group"); CP §4.14 last bullet.
The reusable workflow's Pages job publishes every committed revision of every service in the repository, as a full-site rebuild, in one `concurrency` group.
Test: a workflow check that the job has one `concurrency` group and builds from all of `contracts/*/schemas/`; one real publish whose URL returns the committed file byte for byte (needs OQ-1).

### 3.3 Connector, Kafka and generation

**E7-G-1 · The generated connector matches CP §4.2.** Source: CP §4.2 "The generated connector" and "Names"; CP §4.2 "`errors.tolerance=none`"; CP §4.10 table.
`pnpm platform:generate` writes `connect/<svc>.json` with every key in CP §4.2, `<db>` (hyphens to underscores) and `<svc>` substituted, and `errors.tolerance=none`.
Test: generator snapshot test for `sample` and for a hyphenated fixture name.

**E7-G-2 · The `cmd` alternative only when targets are declared.** Source: CP §6 (15); CP §4.2 `predicates.isMine.pattern`.
With no declared command targets, `isMine` is `^(ev\.<svc>\..+|audit\.<svc>)$`. With targets `a` and `b`, it adds `|cmd\.(a|b)`.
Test: generator test `cmd-alternative-only-with-targets`.

**E7-G-3 · An outbox row naming another service's topic is dropped by the connector filter.** Source: CP §6 (12); CP §4.2 "Only outbox records are routed" (R2-D3).
Given a row in `sample`'s outbox with `topic=ev.other.thing`, and one with `topic=connect-configs`, inserted directly as the owner, when the connector runs, then nothing appears on either topic and the next valid row still arrives.
Test: chain test `foreign-topic-row-dropped-by-filter`.

**E7-G-4 · Only Connect produces, and only on `ev.`, `audit.` and `cmd.`.** Source: CP §4.2 "Only Kafka Connect can produce"; CP §4.10 Kafka and Kafka Connect; M0007 Context ("stop one service publishing under another's name").
`kafka/init.sh` grants `connect-producer` write on those prefixes only, and each `svc-<name>` read on its declared topics and its own group prefix, with no write. The worker sets `connector.client.config.override.policy=None`.
Test: chain test `service-principal-cannot-produce` (as `svc-sample`); generator snapshot of `kafka/init.sh`.

**E7-G-5 · Topics and retention.** Source: CP §4.10 Kafka (`kafka-init` creates topics); R-10.
`kafka-init` creates `ev.<svc>.<aggregate>` with 3 partitions, `cmd.<svc>` and `audit.<svc>`. `ev.*` and `audit.*` have no time limit. `cmd.*` retention is OQ-2. A second run changes nothing.
Test: chain test `kafka-init-idempotent`, reading topic configs with `kafka-configs.sh --describe`.

**E7-G-6 · The declared subscription grants `svc-sample` read.** Source: CP §6 step 7 "What" (R10-R M4).
Given `sample` declares a subscription to `ev.sample.example`, the generated ACLs grant `svc-sample` read on it.
Test: generator snapshot; the chain tests consume as `svc-sample`.

**E7-G-7 · The `<svc>-connector` container.** Source: CP §4.2 "Ordering at bring-up" and "`<svc>-connector`"; CP §4.10 "Generator rules"; CP §4.10 "Connector repair".
Emitted only for a service that uses `events(...)`. It runs on `data` from the init image, depends on `kafka-init` and `<svc>-migrate` completing, puts the config, waits until the connector and its task are both `RUNNING`, restarts a failed task with `POST /connectors/<name>/restart?includeTasks=true&onlyFailed=true`, and exits non-zero after 120 s. `<svc>` depends on it.
Test: chain tests `connector-container-ready` and `failed-task-restarted-by-up` (fail a task, run `scripts/up`, the task is `RUNNING`).

**E7-G-8 · The platform init image.** Source: CP §6 step 7 "What"; CP §4.10 ("Step 7 builds, pushes and pins it with curl, jq and the connector scripts"); P-2.
`platform/images/init/` builds an image with curl, jq and the connector scripts. It is pushed to GHCR, pinned by digest and named everywhere as `${IMAGE_INIT:?}`. `scripts/build-local` pulls the pinned digest into `.env.dev`. It is signed by Setpiece's own workflow (P-2; see OQ-4). The deploy-time identity pin is step 9.
Test: `docker compose config` fails with `IMAGE_INIT` unset; a CI job pushes it and records the digest; `cosign verify` against Setpiece's workflow identity.

**E7-G-9 · `platform/index.json`.** Source: CP §4.10 "Every service's platform context"; P-13.
The generator writes the types each service owns, the senders each service accepts commands from, and the tenant list. It is mounted read-only into each service. After step 7, a service that subscribes to commands or owns types refuses to start without it.
Test: generator snapshot; unit `refuses-start-without-index` for a fixture that subscribes to commands.

**E7-G-10 · Generated files match in CI.** Source: CP §4.10 "CI fails if any generated file differs from what is committed"; CP §5 row 35.
Test: CI step `pnpm platform:generate && git diff --exit-code`.

### 3.4 Consumer: checks, inbox and parking

**E7-C-1 · A duplicate has no second effect.** Source: CP §6 (3); C0012 N-1; CP §4.2 consumer step 3.
Given a record already handled, when it is delivered again with the same `source` and `id`, then the handler does not run and nothing changes.
Test: chain test `duplicate-no-second-effect` (replay the record, and kill the consumer after the database commit and before the offset commit).

**E7-C-2 · A poison key parks alone and redrives in order, with no message lost to the inbox.** Source: CP §6 (4); C0011 per-key parking (still stands); CP §4.2 "Retrying and redrive" (R6-R2) and "Inbox and parking" (R2-D8).
Given keys A and B on one partition and `sample`'s test-only handler set to fail for A, when A1, B1, A2, B2, A3 are delivered, then A1 is parked, A2 and A3 are appended behind it with no inbox row, and B1 and B2 are handled. Retries run after 1 s, 5 s, 30 s and 2 min with jitter, five attempts in all; then A stays parked, is reported, and counts in the parked metric. When the failure is switched off and redrive runs for `sample` and A, then A1, A2, A3 are handled in that order, each gets an inbox row, and none is skipped as a duplicate.
Test: chain test `poison-key-parks-alone-and-redrives-in-order`.

**E7-C-3 · Redrive is a CLI only, under the per-key lock.** Source: CP §4.2 "Redrive is a CLI only" and "Redrive and the consumer's parked-key check both take the per-key lock".
There is no HTTP route for redrive; it is `node /app/node_modules/@outer-pale/chassis-events/bin/redrive.js <subscriber> <key>`. Redrive and the parked-key check both take the per-key lock on `hashtext(subscriber || ':' || partition_key)`.
Test: unit `no-redrive-route`; integration `redrive-and-consumer-serialise` (a concurrent redrive and a new record for the same key strand no row).

**E7-C-4 · An event missing a required field is parked on receipt.** Source: CP §6 (5); M0025 "sets aside an event with a missing or wrongly typed required field"; CP §4.2 step 1c.
A subscribed record with a required field missing or mistyped is parked. One with extra unknown fields is handled. Validation uses the highest revision of that major installed in the consumer.
Test: chain test `missing-field-parked-on-receipt`; unit `unknown-field-ignored`.

**E7-C-5 · The sender check drops a record carrying another service's type on its own topic.** Source: CP §6 (7); CP §4.2 step 1a (R14-1).
A record on `ev.sample.example` with `ce_source=sample` and a `ce_type` starting `permissions.` is dropped: its delivery row is deleted, nothing is parked, and a stable event code is logged. Handlers are chosen by (topic, type).
Test: consumer integration test against real Kafka, headers built by the envelope code (CP §4.11), `foreign-type-dropped`.

**E7-C-6 · A forged record is dropped by the sender check, which logs its stable event code.** Source: CP §6 (13); CP §4.2 "The consumer checks the sender".
A record produced as `admin` onto `ev.sample.example` with `ce_source=other` is dropped, not parked, and the log line carries the stable event code. On `cmd.<me>`, `ce_source` must be a declared sender from `platform/index.json`.
Test: chain test `forged-record-dropped-with-event-code`.

**E7-C-7 · Unknown types.** Source: CP §4.2 step 1b (C0012 N-7; R13 design M-2; R14 design M-2); P-11.
An event or audit type or major the consumer does not subscribe to is skipped: delivery row deleted, no inbox row, nothing parked. An unknown command type or major on `cmd.<me>` is parked and alerts. Parked keys that failed as an unknown type are retried automatically at start-up.
Test: unit `unknown-event-skipped` and `unknown-command-parked`; integration `unknown-type-retried-at-startup`.

**E7-C-8 · A record that kills the process is parked at the third delivery.** Source: CP §6 (10); CP §4.2 step 1 (R8-1); P-8.
Given a handler that exits the process, at the record's third delivery it is parked without running the handler. The count lives in `chassis_delivery`, committed in its own transaction before the handler starts. At the third delivery the inbox is checked first, so an already handled record is skipped, not parked.
Test: chain test `process-killer-parked-at-third-delivery`.

**E7-C-9 · `outsideTransaction` mode commits the inbox row in its own transaction.** Source: CP §6 (9); CP §4.2 "`outsideTransaction` mode" and "Redrive and the consumer's parked-key check" (session lock).
The chassis runs the delivery-count, sender, schema, parked-key and inbox-read checks first. `commit(connection?)` runs one transaction that writes only the inbox row and deletes the delivery row. A handler that returns without calling `commit` is a failure. `commit(conn, { audit })` writes the audit outbox row in that same transaction. The per-key lock is a session lock on a dedicated connection.
Test: integration `outside-transaction-commit`, with a fixture subscriber (`permissions` itself is step 8).

**E7-C-10 · The order of work per record, and the offset after commit.** Source: CP §4.2 "The consumer runs each record in `db.tx` with a `message` context, in this order" and the paragraphs after it.
Steps 1, 1a, 1b, 1c, 2, 3, 4 run in that order, in `db.tx` with a `message` context (tenant from `ce_tenantid`, actor from `ce_auth*`). Parked rows use `on conflict do nothing`. A retried or redriven parked record is checked against the inbox first. If parking fails, the partition pauses and seeks back. The Kafka offset is committed after the database commit.
Test: unit tests per step with a fake transport; integration `parking-failure-pauses-partition`.

**E7-C-11 · Discard.** Source: P-11.
`chassis events discard <subscriber> <key>` removes a parked head that can never succeed, and writes an audit record.
Test: integration `discard-is-audited`.

**E7-C-12 · The Kafka client.** Source: CP §4.13; CP §3.3 (`chassis-events`); M0007 "To confirm".
`chassis-events` uses `@platformatic/kafka` 2.19 on Node 26, reading headers as a read-only principal. Only `chassis-events` imports a Kafka client.
Test: lint rule `no-kafka-import-outside-chassis-events`; the chain tests consume as `svc-sample`.

### 3.5 Slot health and recovery

**E7-R-1 · The heartbeat moves the slot on a quiet database.** Source: CP §4.2 "Heartbeat (R2-D6)".
Given no writes to `sample` for longer than two heartbeat intervals while another database writes, `confirmed_flush_lsn` for `cdc_sample` still advances.
Test: chain test `heartbeat-moves-quiet-slot` (the test may shorten `heartbeat.interval.ms` through its override).

**E7-R-2 · The slot recovery runbook works.** Source: CP §6 (14); CP §4.2 "Recovery when the slot is invalidated"; S5 "Debezium down".
Given a test-only Compose override, applied by the chain test outside `scripts/up`, that sets a small `max_slot_wal_keep_size`, when the connector is stopped and WAL is written until `cdc_sample` is invalidated, then the runbook (stop the connector, `pg_drop_replication_slot('cdc_sample')`, `DELETE /connectors/<name>/offsets`, resume) brings it back to `RUNNING`, the snapshot re-sends the retained rows, and consumers absorb the duplicates.
Test: chain test `slot-recovery-runbook`. The runbook is a script the test calls, documented in `docs/`.

**E7-R-3 · A re-snapshot comes out in `seq` order.** Source: CP §4.2 `snapshot.select.statement.overrides`; CP §5 row 10.
Test: part of `slot-recovery-runbook` (asserts each key's records arrive in `seq` order).

### 3.6 Template and sample

**E7-T-1 · Template v4 adds an event.** Source: CP §6 step 7 "What"; CP §3.4 (`src/events/example.ts`: one event schema, kind state, from step 7).
Template v4 adds `src/events/example.ts` with one state event. `sample` publishes it on `ev.sample.example`, subscribes to it with a test-only handler that fails on request, and declares that subscription.
Test: `copier update` from v3 to v4 on `sample` leaves CI green; the chain tests above run against `sample`.

**E7-T-2 · Each event type declares its kind.** Source: M0025 "Each event type declares its kind".
Test: a type test that a declaration without `kind` does not compile.

## 4. Failure modes (what each guard stops)

| If this were missing | What would go wrong | Requirement |
|---|---|---|
| The outbox write in the same transaction | A crash between change and publish loses or invents an event | E7-W-1, W-2 |
| The connector's `allow` filter | An outbox row could reach another service's topic or a Connect internal topic | E7-G-3 |
| `connect-producer`'s prefix ACLs | The same, if the filter were wrong | E7-G-4 |
| Connector-stamped `ce_source` | A service could send a command as another service (E-4) | E7-W-4, C-6 |
| The type part of the sender check | `ev.sample.*` could carry `permissions.*` types (R14-1) | E7-C-5 |
| The committed delivery count | A record that kills the process loops for ever | E7-C-8 |
| An inbox row only on success | A redriven message is mistaken for a duplicate and lost | E7-C-2 |
| The per-key lock | Redrive and the consumer race and strand a row | E7-C-3 |
| The heartbeat | A quiet database's slot falls behind and is invalidated | E7-R-1 |
| The unique index | Two writers at one version both publish | E7-W-9 |
| The write-time type check | An undeclared topic stalls the connector (`errors.tolerance=none`) | E7-W-6 |

## 5. Traceability matrix

Every item that CP §5 and §6 give step 7.

| Item | What it gives step 7 | Requirement |
|---|---|---|
| M0007 | Kafka; no publishing under another's name; per-key parking is the chassis's work | E7-G-4, G-5, C-2, C-5, C-6, C-12 |
| M0010 | The outbox, read by Debezium's router | E7-W-1, W-2, W-3, G-1, G-7, R-1, R-2 |
| M0025 | Envelope; schema checks before commit and on receipt; changes within a version; versions without gaps; kinds | E7-W-2, W-7, W-8, W-9, W-11, S-1, S-2, S-3, C-4, T-2 |
| C0011 (parking) | Per-key parking, the retry schedule, redrive | E7-C-2, C-3, C-11 |
| C0012 (12.2, 12.4) | Outbox rules O-1 to O-5; inbox rules N-1 to N-7 | E7-W-5, W-7, W-8, C-1, C-4, C-7 |
| R-1 | `chassis` prefix; event identities; schema URL with one immutable file per revision; the Pages job | E7-W-3, W-10, W-11, S-1, S-2, S-4 |
| R-10 | `ev.*` and `audit.*` kept without limit | E7-G-5 |
| R-14 | `authid` = `sub`; `authclaims` = `{"client_id": …}`; the `ce_authclaims` column | E7-W-2, W-3, W-8 |
| P-2 | `IMAGE_INIT`; `build-local` pulls it; signed by Setpiece's workflow | E7-G-8 |
| P-8 | "Parked at the third delivery" | E7-C-8 |
| P-11 | Audited discard; unknown-type parked keys retried at start-up | E7-C-7, C-11 |
| P-13 | Refuse to start without `platform/index.json` | E7-G-9 |
| K-3 | Every header delivered as designed (proven by hand in step 1) | E7-W-2, repeated with the generated connector |
| K-5 | `@platformatic/kafka` on Node 26 reads headers as a read-only principal (step 1) | E7-C-12, G-4 |
| CP §5 row 9 | Change and event in one transaction | E7-W-1 |
| CP §5 row 10 | Commit order per aggregate, including after a re-snapshot | E7-R-3 |
| CP §5 row 11 | No publishing under another service's name | E7-G-4, C-5, C-6 |
| CP §5 row 12 | Envelope attributes as headers | E7-W-2 |
| CP §5 row 13 | Schema check before commit and on receipt | E7-W-7, C-4 |
| CP §5 row 14 | A duplicate has no second effect | E7-C-1 |
| CP §5 row 15 | A failing key parks alone; redrive keeps order | E7-C-2 |
| CP §5 row 16 | A second writer is refused (the index; `trx.change` is step 6) | E7-W-9 |
| CP §5 row 17 | Every event names its actor | E7-W-2, W-8 |
| CP §5 row 18 | A message context has a kind, tenant and actor | E7-C-10 |
| CP §5 row 30 | Traces across Kafka (`ce_traceparent`) | E7-W-2, W-8 |
| CP §5 row 33 | Audit records kept durably (the R-10 part) | E7-G-5 |
| CP §5 row 35 | Generated files match | E7-G-10 |

Touching events but owned by other steps: P-5 and `trx.grant` (step 8), CP §5 row 34 alert rules (step 9), P-14 (step 9), pruning (after the skeleton).

## 6. Open questions

**OQ-1 · The schema base URL.** R-1 accepted "a domain you own, for example `https://schemas.<your-domain>/…`", with a fallback of `https://outer-pale.github.io/<repo>/…`. No domain is named in any source. `ce_dataschema` is permanent (M0025), so it must be ruled before the first event is published. Needs Harry.

**OQ-2 · Retention of `cmd.*` topics.** R-10 sets `ev.*` and `audit.*` only, and CP §4.10's "Retention follows R-10" does not cover commands. C0011's 30-day default was a NATS stream setting, in a part its "Superseded by" block withdraws. Needs Harry.

**OQ-3 · Where the outbox, inbox, parked and delivery tables' migrations land.** CP §4.14 says `chassis-db` ships every `chassis_*` table and `chassis-events` ships none. Step 6 builds `chassis-db`, but its "Done when" names none of these tables. So either E06 ships them or E07 adds them to `chassis-db`; the sources don't say which.

**OQ-4 · Which workflow signs the init image.** CP §4.10 says it "is built and signed the same way as service images" (the chassis's reusable workflow). P-2, the later item settled in step 7, says it "is signed by Setpiece's own workflow and gets its own exact identity pin". This spec follows P-2 (E7-G-8). Logged for confirmation.
