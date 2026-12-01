# Phase 4: Events through the outbox - Research

**Researched:** 2026-12-01
**Domain:** Transactional outbox over Postgres 18 and Debezium 3.7 to Kafka 4.4 (`apache/kafka`), a `@platformatic/kafka` consumer with inbox, per-key parking and redrive, JSON Schema revision gates, generator output (`connect/*.json`, `kafka/init.sh`, `<svc>-connector`, `platform/index.json`), in `Outer-Pale/chassis` and `Outer-Pale/set-piece-project`
**Confidence:** HIGH on tooling, versions, client API shape and the chassis code seams (run or read this session); MEDIUM on Debezium, Connect and Kafka behaviour (read from the design checkpoint, E07 spec and docs, not run: this environment has no Docker daemon); the Phase 1 to 3 hand-offs are assumed (D-01 to D-03), see the Assumptions Log

<user_constraints>
## User Constraints (from CONTEXT.md)

Copied verbatim from `/home/user/set-piece-project/.planning/phases/04-events-through-the-outbox/04-CONTEXT.md` (the `<decisions>` block: Phase Boundary, D-01 to D-37, Claude's Discretion). Harry's ruling of 1 Dec 2026 ("infer, don't ask; assume earlier phases are fine and we can rectify later") applies. The deferred ideas are copied at the end of the block.

### Phase Boundary

`sample` writes a change and its event in one transaction; Debezium delivers it to Kafka with every `ce_*` header under a sender name the connector stamps; consumers absorb duplicates, drop forgeries, park a failing key alone and redrive it in order; committed schema revisions cannot be edited; a quiet database's slot keeps moving and an invalidated slot is recovered by a runbook with no event lost. Requirements EVT-01 to EVT-05. It covers design-checkpoint §6 step 7 and the E07 spec (E7-W-1 to W-14, E7-S-1 to S-5, E7-G-1 to G-10, E7-C-1 to C-16, E7-R-1 to R-3, E7-T-1, T-2). Phase 3 deferred two items here: C0023 A-6 (no commit without an event, Phase 3 D-15) and the data-migration helper (C0023 A-7, Phase 3 D-16). Both are in scope.

Not in this phase (E07 spec "Out of scope"): `trx.grant`, `permissions`, `authclaims.via` (P-5) and every OpenFGA part (Phase 5); the snapshot route and views, pruning of the outbox and inbox (after the skeleton); alert rules, the Collector's slot query and consumer-lag metric (Phase 6); wiring the init image's signing pin into `scripts/deploy` and `release.json` (Phase 7).

**Inferred, not discussed** (Harry, 1 Dec 2026): "all work according to GSD happens by inferring the result of earlier phases; assume it's fine and we can rectify later." Phases 1, 2 and 3 are assumed to pass their success criteria. Each decision names its source and what changes if an earlier phase turns out differently. This context was gathered in `--auto` mode: every gray area took the recommended option in one pass.


## Implementation Decisions

### Building on Phases 1 to 3
- **D-01:** Assume Phase 1 passes: `compose.base.yaml` carries Postgres 18 (`wal_level=logical`, `max_replication_slots=16`, `max_wal_senders=16`, `max_slot_wal_keep_size=10GB` as fixed constants), Kafka 4.4 with `kafka/start.sh` and the SASL listeners, Connect (`quay.io/debezium/connect:3.7`, `connector.client.config.override.policy=None`, `producer.*` as `connect-producer`, high `producer.delivery.timeout.ms`), and `kafka-init` with the base ACL set of design-checkpoint §4.10 (`connect` on its internal topics and group; `connect-producer` write on `ev.`, `audit.`, `cmd.` only). K-3 passed with the connector JSON of §4.2 **including both errata of 26 Nov** (`ce_specversion` is an outbox column defaulting to `'1.0'`; `isMine` also matches `__debezium-heartbeat.cdc.<svc>`), and K-5 passed (`@platformatic/kafka` on Node 26 reads headers as a read-only principal that cannot produce). Phase 4 extends Phase 1's files and never writes its own copies. Source: ROADMAP Phase 1 SC-5; design-checkpoint §4.2, §4.3, §4.10; `epics/E03-prove-the-host/notes/spec.md`. **If Phase 1 differs:** the connector JSON Phase 1 proved on the host wins over the §4.2 text (K-3 is the evidence); the SASL mechanism, listener names and secret paths follow what Phase 1 ships; plans that touch `compose.base.yaml`, `kafka-init` or Connect reconcile the way 02-21 and 03-13 did.
- **D-02:** Assume Phase 2 passes, with the interfaces its SUMMARYs record: `http({ routes, logger, auth, lifecycle, db })` with `request.caller = { sub, client_id, tenant, scope, jti }`; `defineService` and `chassis declarations export` (02-09); declarations schema v1 with `additionalProperties: false` and the generator's vendored copy (02-04); log event codes named `chassis.<area>.<snake_case>` (02-06, 02-11); Problem base URL `https://outer-pale.github.io/set-piece-project/problems/<code>` (Phase 2 D-09); secrets at `/run/secrets/chassis/<name>` (Phase 2 D-10); the generator `generate(inputs) -> Map<path,string>` with `--check` and the `setpiece.config-hash` label (02-08); `platform/e2e` (02-30). If a Phase 2 interface has changed by the time Phase 4 executes, the planner uses the merged one; these decisions hold as behaviour, not signatures.
- **D-03:** Assume Phase 3 passes, on chassis **0.1.5**: `createDb`, `db.tx(ctx, fn)` taking its tenant only from `ctx.caller.tenant` and its timeout from the deadline; `trx.change` returning `{ version, row }`, `trx.delete` returning `{ version: n + 1 }`, `trx.afterCommit`; the request's transaction hooks (`CHASSIS_TX_HOOKS`, `before`/`after`, 03-12 and 03-15); `chassis migrate` with the chassis track shipped in `chassis-db/migrations/` (today only `0001_idempotency.sql`); `databaseReady`; `conformance()` with `database` and `aggregate` options (03-16); `migrationGates` (03-09); template v3 with the `examples` aggregate (03-19); `pg-init-services` creating `<db>_cdc login replication` and `pg/hba.d/services.conf` with its line (03-07). Phase 3's open items are assumed closed: the D-13 package grant, the chassis tags, `services` CI green. **If Phase 3 differs:** the seams in D-07 and D-10 attach to whatever hook mechanism `db.tx` has when Phase 4 starts; the chassis migration file number in D-05 is the next free one.
- **D-04 (CI first, host last):** As Phase 3 D-03, everything CI can prove comes first and runs in GitHub Actions (the cloud session has no Docker). New for Phase 4: a **CI chain job** in Setpiece runs the generated `connect/sample.json` against real containers (Testcontainers or `docker compose` on `ubuntu-latest`: Postgres 18 with `wal_level=logical`, `apache/kafka` 4.4, `quay.io/debezium/connect` 3.7) for the connector-level clauses (rollback publishes nothing, every header, foreign-topic row dropped, heartbeat moves a quiet slot, slot recovery, re-snapshot in `seq` order). This gives evidence before the host is free. The full chain test "on Compose" (E07 spec §1, "On Compose" means the target host from a clean checkout with `scripts/up`) runs on `harry-msi-server` last and is the exit evidence. Source: E07 spec §1 table; CLAUDE.md "Where work happens"; unattended-run lesson (containers run in Actions).

### Tables and package shape (spec OQ-3)
- **D-05 (OQ-3):** `chassis-db` ships every event table on the chassis track as one new file, `0002_events.sql` (`-- chassis:global`, no RLS, R-3): `chassis_outbox` exactly as design-checkpoint §4.2 **with the `ce_specversion text not null default '1.0'` erratum column**, the unique index `chassis_outbox_version`, `chassis_heartbeat`, the publication `chassis_outbox_pub` (`publish = 'insert, update'`), `chassis_inbox`, `chassis_parked`, `chassis_delivery`, and the `<db>_cdc` grants from §4.2 (select on outbox and heartbeat; insert, update on heartbeat). `chassis-events` ships no DDL. The tenancy conformance global list (Phase 3 D-21) gains the five tables. Source: design-checkpoint §4.14 "Who ships the chassis tables' DDL" (governs over §3.3); E07 spec OQ-3; E07 plan C1 (Phase 3 did not ship them). — **Reversibility:** one-way — a released chassis migration is immutable (MG-4), and the outbox column names are the connector's contract (`table.fields.additional.placement`) in every generated `connect/*.json`.
- **D-06:** `chassis-testing`'s `startTestPostgres` gains the `<db>_cdc` role and an option to start Postgres with `wal_level=logical`, so the publication and slot can be tested in chassis CI. Source: E07 spec E7-W-3; Phase 3 03-01 fixture.
- **D-07 (package direction):** `chassis-events` depends on `chassis-core` and `chassis-db`; `chassis-db` never imports `chassis-events`; `chassis-testing` imports neither (structural, as 03-16 did). `chassis-db` gains one generic seam through which `events(...)` adds `trx.publish`, `trx.command`, `trx.audit` and a before-commit check to every transaction of that `Db` (generalising Phase 3's request hooks; the planner picks the exact shape, e.g. a `createDb({ extensions })` option). No workspace cycle (02-14 hit `ERR_PNPM_TASK_CYCLE` once). Source: design-checkpoint §3.3; Phase 3 D-04. — **Reversibility:** costly — the dependency direction is in every service's `package.json` and the template.
- **D-08:** Only `chassis-events` imports a Kafka client: `@platformatic/kafka` 2.19 (or the newest 2.x the researcher clears; K-5 proved the line). A `chassis-eslint-config` rule bans Kafka client imports elsewhere, proven red on a fixture as 03-03 did. Source: design-checkpoint §4.13; M0007 Status; C0012 O-1; E07 spec E7-C-12.

### Write side
- **D-09:** `trx.publish(result, type, payload)` takes the value `trx.change` (or `trx.create`, D-10) returned, a declared type and a payload; it has no topic parameter. The chassis sets `topic = ev.<svc>.<aggregate>`, every `ce_*` column from context (`ce_authid = sub`, `ce_authclaims = {"client_id": …}`, R-14; person `app_user`, service `service_account` with `svc:<name>`), and `ce_aggregateversion` from the result, with several events for one change taking consecutive versions. It refuses an undeclared type and an invalid payload (validated against the declared revision) **before** inserting. `trx.audit` writes `audit.<svc>`; `trx.command(target, …)` accepts only declared targets and validates against the receiver's schema from its contract package. Source: E07 spec E7-W-5 to W-13; design-checkpoint §4.2, §4.14; M0025.
- **D-10 (A-6, Phase 3 D-15):** A-6 turns on now: a transaction in which `trx.change`, `trx.delete` or `trx.create` ran for an aggregate and no event was published for that result fails at commit, through the before-commit check of D-07. It applies to every `Db` that `events(...)` is registered on. Creates also publish: `chassis-db` gains `trx.create(aggregate, row)` returning the same `{ version: 1, row }` shape, so W-12 ("every change published, no gaps") covers version 1. Template v4 publishes on create, change and delete. Source: C0023 A-6 (ruled 19 Nov, I17); M0025 "Every change to a thing is published"; E07 spec E7-W-12. **If Phase 3's template v3 creates rows differently**, the planner keeps the rule (version 1 is published) and adapts the API.
- **D-11 (A-7, Phase 3 D-16):** The data-migration helper lives in `chassis-db` (design-checkpoint §3.3), typed structurally against the `publish` that `events(...)` adds, so `chassis-db` still imports nothing from `chassis-events`. It runs a backfill per tenant in `db.tx` with a system context (`authtype=service_account`, `authid=svc:<name>`), bumps each changed row's version through `trx.change` and publishes the declared event. Phase 4 delivers the helper and its integration test (each changed row gets version + 1 and one outbox row); no runner CLI, since the skeleton has no backfill to run. Plain SQL migrations stay structure-only (A-7). Source: C0023 A-7; design-checkpoint §3.3.
- **D-12 (envelope):** `chassis-events` holds a TypeBox schema of the envelope; the same code builds outbox rows and the headers consumer tests send (design-checkpoint §4.11). A request context fills `ce_correlationid` from the request's correlation id; a message context carries the incoming correlation id and sets `ce_causationid` to the incoming `ce_id`; `ce_traceparent` from the active span. Validated against the official CloudEvents JSON Schema in a unit test. Source: E07 spec E7-W-8, W-14; C0012 12.1.

### Schemas, revisions and the schema URL (spec OQ-1)
- **D-13 (OQ-1, schema base URL):** No owned domain is named in any source, so `ce_dataschema` uses R-1's stated no-domain form, matching Phase 2 D-09's Problem URIs: `https://outer-pale.github.io/set-piece-project/<svc>/<ce_type>/<rev>.json`. The base is fixed per repository in the service's `events(...)` declaration (template v4 writes it from a Copier answer), not an environment-overridable config value, because it is a permanent identifier. The generator refuses a service named `problems`, so schema paths never collide with Phase 2's Problem pages on the same Pages site. Source: design-checkpoint §1.3 R-1 ("If no domain is wanted"); E07 spec OQ-1; Phase 2 D-09. — **Reversibility:** one-way — `ce_dataschema` is permanent in every event (M0025); events written with this base on the host are test data, but the first real Pages publish and any event a product keeps fixes it for good. **Harry to confirm or name a domain before Phase 4 closes (G3).**
- **D-14:** Each event type is declared in `src/events/*.ts` as `{ type, major, rev, kind, schema }` (`kind` added because M0025 governs; a declaration without it does not compile). `chassis declarations export` writes `contracts/<svc>/schemas/<ce_type>/<rev>.json` (JSON Schema 2020-12, open content model, chassis audit schemas included under the service's name) and `contracts/<svc>/asyncapi.yaml` (AsyncAPI 3.1), all committed and diffed in CI. Source: design-checkpoint §4.14; E07 spec E7-S-1, S-5, T-2; C0012 S-1, S-2.
- **D-15 (revision checks without tags):** The revision rules (an edited committed revision fails; a new revision is checked against every earlier revision of its major; a breaking change needs a new major) ship as a `chassis-testing` gate, `schemaGates({ dir, baseRef })`, run from each service's own tests with `SCHEMAS_BASE_REF` set the way 03-20 set `MIGRATIONS_BASE_REF`, compared against git (the merge-base tree), each rule proven red on a fixture. The reusable workflow also runs it, but the proof does not depend on a tagged reusable workflow. The compatibility checker is the researcher's pick (C0012 S-3's tools are "to be confirmed"), logged. Source: R-1 ("against git, not against the live site"); E07 spec E7-S-2, S-3; unattended-run lesson (no tags; `services.yml` blocked on `release.yml@v0.1.3`).
- **D-16 (Pages job):** The Pages job (full-site rebuild of every committed revision of every service, one `concurrency` group) is in the chassis reusable workflow, and Setpiece calls it **pinned by full commit SHA** with a version comment, not by tag. It deploys only from `main`, so the real-URL check (E07 plan S13: `sample`'s first revision returns byte for byte) runs after the OUT-197 PR merges. Enabling Pages (source: GitHub Actions) on `Outer-Pale/set-piece-project` is a step for Harry. Source: R-1; E07 spec E7-S-4; unattended-run lessons. — **Reversibility:** reversible.

### Kafka, Connect and generation
- **D-17:** `pnpm platform:generate` writes `connect/<svc>.json` with every key of §4.2 (as proven by K-3, D-01), `<db>` and `<svc>` substituted, `errors.tolerance=none`, `heartbeat.interval.ms=60000`, and `isMine` = `^(ev\.<svc>\..+|audit\.<svc>|__debezium-heartbeat\.cdc\.<svc>)$` plus `|cmd\.(<targets>)` only when targets are declared. It refuses an aggregate named `audit` and keeps the `[a-z][a-z0-9-]*` service-name rule. Source: design-checkpoint §4.2 (both errata), §4.10; E07 spec E7-G-1, G-2, W-10.
- **D-18:** The generator writes `kafka/init.sh`: `ev.<svc>.<aggregate>` with 3 partitions and no time limit, `audit.<svc>` with no time limit (R-10), `cmd.<svc>` (D-19), the `__debezium-heartbeat.cdc.<svc>` topic (1 partition, short retention) with `connect-producer` WRITE and DESCRIBE on it, `svc-<name>` SCRAM users, and read ACLs on each service's declared topics plus its consumer-group prefix, no write. Safe to run twice. `scripts/secrets-init` writes each `svc-<name>` password (reading the declarations, as Phase 3's `db-secrets.mjs` does), and `compose.services.yaml` extends `connect` and `kafka-init` with each service's `<db>_cdc` and `svc-<name>` secrets. Source: design-checkpoint §4.10 (Kafka, `scripts/up` step 3), §4.2 heartbeat erratum; E07 spec E7-G-4 to G-6.
- **D-19 (OQ-2):** `cmd.*` topics keep messages for **30 days** (`retention.ms=2592000000`). Source: E07 spec OQ-2 proposal (C0011's 30-day default; R-10's 30-day baseline). — **Reversibility:** reversible — a topic config `kafka-init` changes on the next run. **Harry to confirm.**
- **D-20 (consumer names):** A subscriber is named `<svc>.<subscription>`; that name is the Kafka consumer group id and the `subscriber` column in `chassis_inbox`, `chassis_parked` and `chassis_delivery`. `svc-<name>` gets read on the group prefix `<svc>.`. Source: design-checkpoint §4.10 ("its own group prefix"), §4.2 inbox and parking. — **Reversibility:** costly — committed offsets, inbox rows and parked rows are keyed by it; a rename re-reads topics from the start (absorbed by the inbox, but slow) and strands parked rows.
- **D-21:** `<svc>-connector` is emitted only for a service that registers `events(...)`: on `data` only, from `${IMAGE_INIT:?}`, depending on `kafka-init` and `<svc>-migrate` completing, waiting for Connect healthy, putting the config, waiting until connector **and** task are `RUNNING`, restarting a failed task with `POST /connectors/<name>/restart?includeTasks=true&onlyFailed=true`, exiting non-zero after 120 s; `<svc>` depends on it; §4.12b hardening on it. The connector scripts are tested against a stub Connect REST API for each outcome. Source: design-checkpoint §4.2 "Ordering at bring-up", §4.10, §4.12b; E07 spec E7-G-7.
- **D-22 (init image):** `platform/images/init/` (curl, jq, the connector scripts) is built by a Setpiece workflow, pushed to GHCR, signed keyless with cosign, and pinned by digest as `${IMAGE_INIT:?}`; `scripts/build-local` writes the pinned line to `.env.dev`. During the phase the workflow runs on the phase branch, so the exact-identity check (`cosign verify` with issuer, repository `Outer-Pale/set-piece-project`, workflow path and ref) passes for that branch's ref and a different workflow path fails. The `refs/heads/main` identity of E7-G-8 is re-proven after the OUT-197 merge, and wiring the pin into `scripts/deploy` and `release.json` stays Phase 7 (P-2; §6 step 9). Source: P-2; E07 spec E7-G-8; unattended-run lessons (one PR at the end, no tags). **Harry:** the GHCR package is private by default, so the host needs a pull login or the package made public.
- **D-23:** The generator writes `platform/index.json` (tenant list from `deploy/tenants.yaml`, the senders each service accepts commands from, an owned-types field left empty until Phase 5), mounted read-only into every service with a hash label (P-4 pattern, Phase 3 D-14). `chassis-core` reads it at start-up when present; a service that subscribes to commands or owns types refuses to start without it (P-13). The mount path is Claude's discretion. Source: design-checkpoint §4.10 "Every service's platform context"; P-13; E07 spec E7-G-9.

### Consumer, inbox and parking
- **D-24:** The consumer runs each record exactly as design-checkpoint §4.2's numbered order: (1) the delivery count in its own committed transaction, parked at the third delivery after an inbox check (P-8 wording); (1a) the sender check including the type, handlers chosen by (topic, type); (1b) unknown event or audit types skipped, unknown commands parked with one report; (1c) the schema check against the highest installed revision of the major; (2) the parked-key check under `pg_advisory_xact_lock(hashtext(subscriber || ':' || partition_key))`; (3) the inbox read; (4) handler, inbox row, commit; offset committed after the database commit; parking in a fresh transaction with `on conflict do nothing`; if parking fails, pause the partition and seek back. Each record runs in `db.tx` with a `message` context: `caller.tenant = ce_tenantid`, actor from `ce_auth*`. Source: design-checkpoint §4.2; E07 spec E7-C-1 to C-10.
- **D-25 (stable event codes):** Drops and parks log with codes under the existing `chassis.<area>.<snake_case>` pattern, for example `chassis.events.sender_mismatch`, `chassis.events.type_mismatch`, `chassis.events.undeclared_command_sender`, `chassis.events.unknown_type_skipped`, `chassis.events.parked`, `chassis.events.parked_exhausted`; the exact list is fixed by the plan that writes them and documented beside the API report. Source: design-checkpoint §4.2 ("logs a stable event code, which alerts"); Phase 2 02-06. — **Reversibility:** costly — Phase 6's alert rules (and later dashboards) match these strings.
- **D-26:** Retries in the consumer process after 1 s, 5 s, 30 s and 2 min with jitter, five attempts in all, each counted in its own transaction; one exception report at the first park and one when attempts run out (C0024 R-1); a parked-count-per-subscriber metric. Redrive is a CLI only (`bin/redrive.js <subscriber> <key>`, no HTTP route); `chassis events discard <subscriber> <key>` writes an audit record whose type is `<svc>.audit.discard.v1`; unknown-type parked keys retry at start-up (P-11). A test clock is injectable. Source: design-checkpoint §4.2 "Retrying and redrive"; P-11; E07 spec E7-C-2, C-3, C-7, C-11. — **Reversibility (the discard type name):** one-way — a `ce_type` is permanent once an audit record carries it.
- **D-27:** `outsideTransaction` mode as §4.2: the checks first, `commit(connection?)` writes only the inbox row and deletes the delivery row in one transaction, `commit(conn, { audit })` adds the audit row there, returning without `commit` is a failure, the per-key lock is a session lock on a dedicated connection. Proven with a fixture subscriber in chassis CI and the command-subscriber fixture (D-29) on the host. Source: design-checkpoint §4.2; E07 spec E7-C-9.
- **D-28:** Kafka is reported in `/readyz` but does not fail it (R-6); a consumer reconnects by itself. The service reads its Kafka password from `/run/secrets/chassis/kafka-password` and connects as `svc-<name>` to `kafka:9092` (settings `kafka.brokers` etc. by 02-04's env rule). Source: R-6; Phase 2 D-10; design-checkpoint §4.10. If Phase 1's listener or SASL mechanism differs, these follow it.

### Template v4, `sample`, fixtures and checks
- **D-29:** Template v4 adds `src/events/example.ts` (one state event, kind `state`) and publishes `sample.example.created.v1`, `.changed.v1` and `.deleted.v1` on `ev.<svc>.example`; `sample` subscribes to its own topic with a test-only handler that fails on request, and has test-only paths that write an undeclared type and exit the process in a handler. Every test-only path and handler is off unless config `testing.faults` is true, which only the chain test's Compose override sets. A second test-only service, the **command-subscriber fixture** (name at Claude's discretion, e.g. `sample-sink`), built from template v4, declares `sample` as its one sender, takes `sample`'s fixture command, and subscribes in `outsideTransaction` mode; `sample` declares it as a command target, so `sample`'s connector gets the `cmd` alternative. Source: design-checkpoint §6 step 7, §3.4; E07 spec E7-T-1, C-6, C-9, W-13; E07 plan S6a, S6b.
- **D-30:** `sample` moves to v4 with `copier recopy` (as 03-20 had to: `copier update` refuses without template tags), keeping local files the way 03-20 did. Template v4 is tagged by Harry later, like v3. Source: 03-20 SUMMARY "Copier"; unattended-run lesson.
- **D-31 (chain test and runbook):** The platform chain test lives in Setpiece (next to `platform/e2e`), runs against the Compose stack on `harry-msi-server` (admin producer and owner inserts through `scripts/compose exec`, a consumer probe as `svc-sample`), one named test per E07 spec clause. The slot recovery runbook is a script (`stop`, `pg_drop_replication_slot('cdc_<db>')`, `DELETE /connectors/<name>/offsets`, `resume`) documented under `docs/`; the test-only Compose override that sets a small `max_slot_wal_keep_size` and a short heartbeat is applied by the chain test outside `scripts/up`. The exit evidence (chain output plus the CI clauses 8 and 15) goes to `04-EXIT-EVIDENCE.md` in this folder. Source: design-checkpoint §6 step 7, §4.2 "Recovery"; E07 spec E7-R-1 to R-3; Phase 3 D-24 pattern.
- **D-32:** `conformance()` grows the event checks the chassis can prove without Debezium (chassis tables and grants match §4.2, undeclared type refused, envelope from context, outbox helper assertions), each with a passing and a broken fixture; `chassis-testing` gains the outbox assertion helper and a Kafka Testcontainer. No Debezium runs in a service's own tests. Source: design-checkpoint §4.11, §4.14 (conformance grows per step); E07 spec E7-C-16.

### Delivery (unattended-run lessons)
- **D-33:** No git tags can be created in this environment. Chassis releases go by `changeset version` in a release PR, squash-merged, and `publish.yml` publishes on push to `main`; tags (`v0.1.x`, `template-v4`) are listed for Harry in this folder's `HARRY-ACTIONS.md`, and nothing in Phase 4 depends on them. Source: Phase 3 03-18, 03-19; unattended-run lesson.
- **D-34:** No local `read:packages` token and no Docker. Containers and Testcontainers run in GitHub Actions; Setpiece work uses dev-only local chassis tarballs under `.work/` (never committed, lockfile untouched) until the published packages resolve in CI. Source: Phase 2 D-15; 03-20; unattended-run lesson.
- **D-35:** Chassis work is one PR per plan in `Outer-Pale/chassis`, squash-merged when CI is green, `jit:run` before each (or skipped with its reason recorded). Chassis stays on **0.1.x** (patch changesets; Phase 3 D-25), so 0.2.0 stays Phase 7's upgrade proof; this overrides the E07 plan's "a minor version". `chassis-events` is one of the eight packages the Phase 2 D-13 grant covers, so no new grant is needed. Source: Phase 3 D-25, D-26; E04 plan (0.2.0 kept for step 9).
- **D-36:** Setpiece work lands on branch `claude/out-197-phase-4`, stacked on `claude/out-196-phase-3`, and ships as one PR for OUT-197 at the end of the phase. Titles are `<type>(04): … (OUT-197)` (`feat`, `fix`, `docs`, `ci`, `test`). Source: Phase 2 D-16; Phase 3 D-26; unattended-run lessons. The project CLAUDE.md title rule is still awaiting Harry (Phase 2 D-16).
- **D-37 (Harry's stops):** `harry-msi-server` availability for the host chain run; the GHCR pull for the init image (D-22); enabling Pages (D-16); confirming the schema base URL (D-13) and `cmd.*` retention (D-19); gate G3. Everything else is resolved by the orchestrator and recorded in each plan's SUMMARY, as in Phases 2 and 3.

### Claude's Discretion
- How the work splits into GSD plans. The E07 plan's issue list (C1 to C20b, S1 to S13) is the starting point, re-cut for GSD as Phases 2 and 3 did.
- The exact shape of the `chassis-db` extension seam (D-07), the `events(...)` declaration API and the additive declarations v1 fields (types, aggregates, subscriptions, command targets, accepted senders; `schemaVersion` stays 1, as Phase 3 D-07).
- The schema compatibility checker, the AsyncAPI validator, the Kafka Testcontainers module and versions; the researcher runs the package legitimacy checks.
- The command-subscriber fixture's name, the `platform/index.json` mount path, the chain test's file layout and the runbook script's name.
- Test parameters not from a source: the 30 s wait window, the shortened heartbeat interval and the small `max_slot_wal_keep_size` in the test override.


### Deferred Ideas (OUT OF SCOPE)
- `trx.grant`, `permissions`, P-5 (`authclaims.via`), the owned-types content of `platform/index.json`: Phase 5.
- Alert rules for consumer lag, slot lag and parked keys; the Collector's slot query; `svc-collector`: Phase 6.
- Wiring `IMAGE_INIT`'s signature pin into `scripts/deploy` and `release.json`; P-14 (`--remove-orphans`, deleting connectors not generated): Phase 7.
- Outbox and inbox pruning (7 days; N-2), the snapshot route, views: after the skeleton.
- A runner CLI for data migrations (D-11): when the first real backfill needs one.
- If Phase 1's Kafka, Connect or K-3 shape differs: reconcile in the plans that touch them (D-01).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| EVT-01 | A service's event is published only if its transaction commits, arrives with every `ce_*` header, and a duplicate delivery has no second effect (S2; M0010, M0025) | Outbox DDL and connector JSON quoted from design-checkpoint §4.2; `makeTx` hook seam read in `chassis-db/src/tx.ts`; A-6 check and `trx.create`; inbox ordering (§4.2 steps 1 to 4); `@platformatic/kafka` manual commit (`offset + 1n`, read from source); duplicate and rollback tests; the multi-event version hazard (OQ-4) |
| EVT-02 | A service can't publish as another service: the connector stamps the sender, and consumers drop records whose sender, topic or type don't match (S2 E-3, E-4) | `isMine` predicate, `InsertHeader` stamp, `connect-producer` ACL prefixes; consumer step 1a; generator refusals; forged-record and foreign-type tests; app-role privileges on `chassis_outbox` (Pitfall 2) |
| EVT-03 | A message that keeps failing is parked while other keys keep flowing, and parked messages redrive in order (S5; M0010) | `chassis_delivery`, `chassis_parked`, per-key advisory lock, retry schedule; the client has no seek (Pitfall 1) so "pause and seek back" becomes serial processing with no commit; redrive CLI; discard audit |
| EVT-04 | Event schemas are versioned in contract packages, and an edited committed revision fails CI (M0025) | `typebox/schema` `Compile` validates 2020-12 JSON Schema (run); compatibility checker pick and why `json-schema-diff` is rejected (run); AsyncAPI 3.1 parse (run); `schemaGates` modelled on `migrationGates`; Pages job |
| EVT-05 | A quiet database's replication slot keeps moving, and a lost slot is recovered by the runbook without losing events (S5) | Heartbeat erratum, `__debezium-heartbeat.cdc.<svc>`; PG 18 slot invalidation is checkpoint driven (PG docs); runbook steps; test override; re-snapshot in `seq` order |
</phase_requirements>

## Summary

The phase is mostly assembly of known parts, but ten facts established this session change how CONTEXT and the E07 spec should be executed. **(1)** `@platformatic/kafka` has **no `seek` and no per-partition pause** (grep of `dist` finds neither), so D-24's "if parking fails, pause the partition and seek back" must be built as serial per-partition processing in which the offset is simply not committed while parking is retried. **(2)** `@testcontainers/kafka` 12.2.2 is written for Confluent `cp-kafka` images (its start script and env are Confluent's), so the chassis Kafka fixture for `apache/kafka:4.4.0` should be a `GenericContainer`. **(3)** `json-schema-diff` 1.0.0 is draft-07 only, rejects `$schema: 2020-12`, and reports an added optional property as a removal under an open content model (run), so the compatibility checker (C0012 S-3, "to be confirmed") is a small structural checker in `chassis-testing`, not a library. **(4)** TypeBox's own `typebox/schema` `Compile` validates plain JSON Schema 2020-12 and the official CloudEvents schema (run), so `chassis-events` needs **no new runtime validator**. **(5)** "Several events for one change take consecutive versions" (E7-W-12, D-09) collides with the unique index `chassis_outbox_version` unless the row's own version is advanced as well: this is an open design decision (OQ-4), with a recommendation. **(6)** `<db>_app` gets `select, insert, update, delete` on every owner table by default privilege (read in `startTestPostgres`; Phase 3 pg init does the same), so the migration must revoke `update, delete, truncate` on `chassis_outbox` or service code can rewrite published history. **(7)** Slot invalidation by `max_slot_wal_keep_size` happens when WAL is removed at a **checkpoint** (PG 18 docs), so the E7-R-2 test must force a `CHECKPOINT`; PG 18 also adds `idle_replication_slot_timeout`, which must stay at its default. **(8)** `@platformatic/kafka` ships a new minor every few days (2.15 to 2.20 in 22 days); the package-legitimacy seam flags 2.20.0 as `SUS` ("too-new"), so pin exactly **2.19.0** (the line the design cleared, 7 days old) and add a human-verify checkpoint. **(9)** The Debezium 3.7 and `apache/kafka` 4.4.0 tags exist on their registries; the `3.7.1.Final` image was pushed **today** (1 Dec 2026), which Phase 1's digest pin governs. **(10)** `chassis-core` has no `events` declaration yet; the declarations schema is `additionalProperties: false` at every level, so Phase 4's additive fields must be added to the chassis schema and to Setpiece's vendored copy together.

The work splits into a chassis track (about 13 plans: tables, the `chassis-db` extension seam, declarations and `platform/index.json`, the envelope and `trx.publish/audit/command`, schema export and gates, the consumer in four slices, conformance, template v4, one 0.1.6 release) and a Setpiece track (generator output in three slices, the init image and connector scripts, a CI chain job, `sample` on v4 plus the command-subscriber fixture, the host chain test and runbook, the Pages job, host run, ship). The generator and init-image plans need only the declarations format, so they run beside the consumer slices; `sample` on v4 is the join point.

**Primary recommendation:** Build the `chassis-db` extension seam and `0002_events.sql` first (every later plan tests against them), keep the consumer strictly serial per stream, validate with `typebox/schema` at runtime, pin `@platformatic/kafka` at 2.19.0, run the connector-level clauses in a Docker-capable GitHub Actions job against `compose.base.yaml`'s own Postgres, Kafka and Connect services, and leave only the full `scripts/up` chain, the init-image pull and the real Pages URL for `harry-msi-server` and Harry.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Change and its event in one transaction | API / Backend (`chassis-db` + `chassis-events`) | Database (`chassis_outbox` in the same transaction) | The outbox row must commit with the change (M0010); `chassis-db` owns `db.tx`, `chassis-events` adds `trx.publish` through a seam (D-07) |
| Topic, sender stamp, topic filter | Platform (generated connector config, Connect) | Database (outbox columns), Kafka (ACLs) | Only the connector may set `ce_source`; the chassis sets `topic` at write time; `connect-producer` ACL is the second wall (§4.2) |
| Delivery to Kafka, slot health | Database (publication, slot) | Connect (Debezium), generated `<svc>-connector` | Debezium reads the WAL; the heartbeat keeps a quiet slot moving |
| Sender, type and schema checks on receipt | API / Backend (`chassis-events` consumer) | Platform (`platform/index.json` for declared senders) | The consumer is the second check (ADR 0025 "Negative"); the file is generated |
| Inbox, delivery count, parking, redrive | Database (`chassis_inbox`, `chassis_delivery`, `chassis_parked`) | API / Backend (consumer, CLI) | State must commit with the handler's effects; the offset is committed after the DB commit |
| Topics, users, ACLs, retention | Platform (generated `kafka/init.sh`, `kafka-init`) | Kafka | Only the generator knows every service's declared topics and subscriptions |
| Schema revisions and compatibility | Chassis CI (`chassis-testing` gate, reusable workflow) | Platform (Pages publish) | R-1: checked against git, not the live site |
| Schema and AsyncAPI export | API / Backend (`chassis declarations export`) | Repo (committed under `contracts/<svc>/`) | Generated from code, diffed in CI (E7-S-1, S-5) |
| Chain test, runbook | Host (`harry-msi-server`, Compose) | Actions (connector-level subset) | "On Compose" is the target host (E07 spec §1); the subset that needs only three containers runs in Actions |

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@platformatic/kafka` | **2.19.0** (exact pin; 2.20.0 is latest) | The only Kafka client (D-08) | Design checkpoint §4.13; engines `>= 22.22.0 || >= 24.6.0` [VERIFIED: `npm view`, 2.19.0 published 2026-11-24, 2.20.0 on 2026-11-25]; imports and loads on Node 26.14.0 [VERIFIED: ran `import('@platformatic/kafka')`]; SASL `SCRAM-SHA-512` exists in `SASLMechanisms` [VERIFIED: ran]; `Message.headers` is a `Map<Buffer,Buffer>` and `commit()` commits `offset + 1n` [VERIFIED: `dist/protocol/records.d.ts`, `messages-stream.js:710`]. **Not run against a broker** (no Docker here): [ASSUMED] until the CI chain job passes |
| `kysely` | 0.29.9 (already in `chassis-db`) | `trx.insertInto('chassis_outbox')` etc. | Phase 3 [VERIFIED: `chassis-db/package.json`] |
| `pg` | 8.23.1 (already in `chassis-db`) | Advisory-lock session connection for `outsideTransaction` | Phase 3 [VERIFIED: `chassis-db/package.json`] |
| `typebox` | ^1.4.7 (catalog) | Event schemas, the envelope, **and** the runtime JSON Schema validator via `typebox/schema` `Compile` | [VERIFIED: ran `Compile` on a plain 2020-12 schema: required missing gives false, unknown field gives true (open content model), `minimum` violated gives false; ran on the official CloudEvents `cloudevents.json`: valid event true, `specversion: 1` false, missing `id` false, `time: 'yesterday'` false] |
| `@opentelemetry/api` | ^1.10.0 (catalog) | `ce_traceparent` out (`propagation.inject`), consumer span as child, parked-count gauge | Already the chassis catalog [VERIFIED: `pnpm-workspace.yaml`] |
| Postgres | `postgres:18` (Testcontainers) with `-c wal_level=logical` | Publication and slot tests in chassis CI | `startTestPostgres` today starts `postgres:18` with no `-c` flags [VERIFIED: `chassis-testing/src/postgres.ts`] |
| Debezium Connect | `quay.io/debezium/connect:3.7` (Phase 1 pins the digest); `3.7.1.Final` tag pushed 2026-12-01 | Connector runtime | [VERIFIED: quay.io tag API: `3.7`, `3.7.1`, `3.7.1.Final` all `last_modified` 1 Dec 2026, 4 child manifests] |
| Kafka | `apache/kafka:4.4.0` (Docker Hub, pushed 2026-10-22; index digest `sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f`) | Broker | [VERIFIED: Docker Hub tags API] |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `testcontainers` | 12.2.2 (latest; Phase 3 used 12.2.1) | `GenericContainer` for `apache/kafka:4.4.0` | Chassis consumer integration tests (not `@testcontainers/kafka`, see Pitfall 3) [VERIFIED: `npm view`] |
| `ajv` + `ajv-formats` | 8.20.0 / 3.0.1 | **Test-only** (devDependency): validating built envelopes against the official CloudEvents draft-07 schema, a second opinion beside `typebox/schema` | Optional; `typebox/schema` already passed the same cases. Skip unless the planner wants an independent validator [VERIFIED: `npm view`, ran both] |
| `@asyncapi/parser` | 3.6.6 | **Test-only** (devDependency of the package that tests `declarations export`): validates `asyncapi.yaml` | E7-S-5; parsed a 3.1.0 document with no diagnostics [VERIFIED: ran]. Heavy tree (Stoplight Spectral); keep out of runtime dependencies |
| `@asyncapi/specs` | 6.11.1 | Ships `schemas/3.1.0.json` if a lighter check than the parser is wanted | Alternative to the parser [VERIFIED: listed `schemas/3.1.0.json`] |
| `cockatiel` | 4.0.0 | Not this phase (Phase 5's outbound client) | Listed so nobody pulls it in here |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `typebox/schema` `Compile` at runtime | `ajv` | Ajv adds a runtime dependency to every service for no gain; TypeBox is already there |
| A hand-written structural compatibility checker | `json-schema-diff` 1.0.0 | **Rejected (run):** it throws `no schema with key or ref "https://json-schema.org/draft/2020-12/schema"` on a 2020-12 schema, and once `$schema` is stripped it reports `removalsFound: true` for a schema that only adds an optional property to an open object (the semantic diff counts "a value with `c` of another type" as removed) |
| (same) | `@asyncapi/diff` 0.6.1 | Compares AsyncAPI documents with breaking/non-breaking classification; now lives in the `asyncapi/cli` monorepo. Not run this session; it classifies AsyncAPI-level changes, and the revision gate needs per-revision JSON files. Not recommended [ASSUMED] |
| `@testcontainers/kafka` KafkaContainer | `GenericContainer("apache/kafka:4.4.0")` | The module's constructor, start script and env are Confluent's (`cp-kafka`, `/tmp/testcontainers_start.sh`, `KAFKA_CONFLUENT_SUPPORT_METRICS_ENABLE`) [VERIFIED: read `build/kafka-container.js`]; `apache/kafka` is configured by `KAFKA_*` env with explicit listeners and "overriding any configuration disables all defaults" [CITED: hub.docker.com/r/apache/kafka] |

**Installation (chassis):**
```bash
pnpm --filter @outer-pale/chassis-events add --save-exact @platformatic/kafka@2.19.0
pnpm --filter @outer-pale/chassis-events add -D testcontainers@12.2.2 @asyncapi/parser@3.6.6   # parser may sit in chassis-core instead
```
`strictDepBuilds` and `allowBuilds` apply: `@platformatic/kafka` has no install script [VERIFIED: seam reports `postinstall: null`]; the scratch install here used `--ignore-scripts`, so run the real install once in the plan and read the pnpm output for `ERR_PNPM_IGNORED_BUILDS`.

**Version verification (run this session):**
```
npm view @platformatic/kafka   -> 2.20.0 (2026-11-25); 2.19.0 (2026-11-24); engines >=22.22.0 || >=24.6.0; license Apache-2.0; provenance slsa.dev/provenance/v1
npm view testcontainers        -> 12.2.2 (2026-11-19), engines >=22.22
npm view @asyncapi/parser      -> 3.6.6 (2026-10-16)
npm view @asyncapi/specs       -> 6.11.1 (2026-07-31)
npm view ajv / ajv-formats     -> 8.20.0 / 3.0.1
```

## Package Legitimacy Audit

Run: `gsd_run query package-legitimacy check --ecosystem npm <names>` this session.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| `@platformatic/kafka` | npm | first publish 2025-04-24 (about 19 months); latest 2.20.0 six days old | 680,723/wk | github.com/platformatic/kafka | **SUS** (reason `too-new`: the latest version is under 7 days old; maintainers include Matteo Collina; SLSA provenance attestation present) | Flagged. `[WARNING: flagged as suspicious — verify before using.]` The planner adds a `checkpoint:human-verify` task before the install. Pin **2.19.0** (design §4.13 cleared "2.19"); do not take 2.20.0 unless K-5 ran on it |
| `ajv` | npm | years | 503M/wk | github.com/ajv-validator/ajv | OK | Approved (test-only, optional) |
| `ajv-formats` | npm | 2024-03-30 | 199M/wk | github.com/ajv-validator/ajv-formats | OK | Approved (test-only, optional) |
| `@asyncapi/parser` | npm | latest 2026-10-16 | 1.75M/wk | github.com/asyncapi/parser-js | OK | Approved (test-only) |
| `@asyncapi/specs` | npm | latest 2026-07-31 | n/a | github.com/asyncapi | OK | Approved (optional) |
| `testcontainers` | npm | years | n/a | github.com/testcontainers/testcontainers-node | OK (cleared in Phase 3 at 12.2.1; 12.2.2 not separately checked) | Approved; re-run the seam at plan time for 12.2.2 |
| `@testcontainers/kafka` | npm | latest 2026-11-19 | 413,741/wk | github.com/testcontainers | **SUS** (`too-new`) | Not recommended (Confluent-only), so not installed |
| `json-schema-diff` | npm | 2025-11-21 | 338,245/wk | bitbucket.org/atlassian/json-schema-diff | OK | **Rejected on function**, not on legitimacy |
| `@asyncapi/diff` | npm | 2026-11-02 | n/a | asyncapi/cli | OK (seam check only ran for the first package batch; not re-run) | Not recommended |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** `@platformatic/kafka` (install behind `checkpoint:human-verify`; the same package was already named by the design checkpoint and by K-5, so the checkpoint is a confirmation of version 2.19.0, not a doubt about the package), `@testcontainers/kafka` (not used)

*Postinstall check:* `npm view @platformatic/kafka scripts.postinstall` printed nothing; the legitimacy seam reports `postinstall: null` for it, `ajv`, `ajv-formats` and `@asyncapi/parser`.

## Architecture Patterns

### System Architecture Diagram

```
 request (Kong -> sample)                                   message (Kafka record)
        |                                                          |
        v                                                          v
  db.tx(ctx = request)  ---------------------+     consumer loop (chassis-events, one per subscriber)
        |                                    |           |  1  delivery count (own tx, committed first)
        |  extension seam (D-07)             |           |  1a sender + type check -> DROP + event code
        v                                    |           |  1b unknown type: skip event/audit, park command
  trx.create / change / delete               |           |  1c schema check on receipt (highest rev of major)
        |  returns { version, row }          |           |  2  parked-key check (advisory lock on hash)
        v                                    |           |  3  inbox read -> skip duplicate
  trx.publish(result, type, payload)         |           |  4  db.tx(ctx = message): handler, inbox row, commit
  trx.audit / trx.command                    |           |     then offset commit (message.commit())
        |  before-commit check (A-6)         |           |  on failure: new tx -> chassis_parked (no inbox row)
        v                                    |           v
  Postgres (<db>): row + chassis_outbox ---- commit      Postgres (<db>): inbox / parked / delivery
        |
        |  WAL -> slot cdc_<db> -> Debezium (connect/<svc>.json: EventRouter, isMine filter, ce_source stamp)
        |  heartbeat query every 60 s -> __debezium-heartbeat.cdc.<svc> (moves a quiet slot)
        v
  Kafka: ev.<svc>.<aggregate> (3 partitions), audit.<svc>, cmd.<target>      <-- connect-producer only (ev./audit./cmd.)
        |
        +--> svc-<name> (read only, own group prefix "<svc>.")  -->  consumer loop above

 Generator (pnpm platform:generate) from declarations: connect/<svc>.json, kafka/init.sh, <svc>-connector,
 platform/index.json, secrets extensions.   CI: schemaGates(baseRef) on contracts/<svc>/schemas/**, export diff, Pages job.
```

### Recommended Project Structure

```
chassis/packages/
├── chassis-db/
│   ├── migrations/0002_events.sql        # D-05: five tables, index, publication, _cdc grants, app-role revokes
│   └── src/ extensions.ts, create.ts (trx.create), migrate-data.ts (D-11 helper, structural typing)
├── chassis-events/
│   ├── bin/redrive.js                    # CLI only (E7-C-3); published under "bin", files: ["dist","bin"]
│   └── src/ envelope.ts  events.ts (events(...), trx.publish/audit/command)  topics.ts
│        consumer/ loop.ts delivery.ts checks.ts park.ts retry.ts redrive.ts outside-tx.ts  codes.ts
├── chassis-core/src/declarations/        # additive `events` field; platform-index.ts (reader, P-13)
├── chassis-testing/src/                  # outbox-assert.ts, kafka.ts (GenericContainer), schema-gates.ts, schema-compat.ts
└── chassis-eslint-config/index.js        # no-kafka-import rule (model: the no-raw-db rule)
set-piece-project/
├── platform/generate/ connect.ts kafka-init.ts platform-index.ts (+ compose.ts additions)
├── platform/images/init/                 # curl, jq, connector scripts; tests against a stub Connect REST API
├── platform/chain/                       # chain tests (host) and ci-chain (Actions subset); runbook script lives in scripts/
├── contracts/sample/schemas/<ce_type>/<rev>.json, asyncapi.yaml
└── docs/ slot-recovery.md
```

### Pattern 1: the `chassis-db` extension seam (D-07, D-10)

**What:** `createDb({ ..., extensions })` where an extension is `{ attach(trx, ctx): Record<string, unknown>; beforeCommit?(trx, ctx): Promise<void> }`. `makeTx` calls `attach` after it builds `TrxExtras` and `beforeCommit` after `hooks.after`, inside the same transaction. `chassis-events` supplies the extension; `chassis-db` never imports it.
**Grounding:** `makeTx` today does `Object.assign(trx, extras)`, runs `hooks.before`, `fn(handle)`, then `hooks.after`, all inside `kysely.transaction().execute` [VERIFIED: `chassis-db/src/tx.ts`, lines "const handle = Object.assign(trx, extras)" to "await hooks.after(handle, value)"]. The after-commit loop runs after the transaction resolves. The new `beforeCommit` slot sits beside `hooks.after`.
**Needed state for A-6:** `ChangeState` is per transaction and only knows the claimed aggregate [VERIFIED: `change.ts`, `ChangeState { claimed }`]. Add a `results` list to it (each `trx.create/change/delete` pushes `{ aggregate, id, version }`); `trx.publish` marks one as published; the extension's `beforeCommit` throws `ChangeWithoutEventError` for any unmarked result. `chassis-db` itself only records results and calls the extensions; it does not know what "published" means.
**Message context:** `TxContext` is `{ caller?: { tenant? } }` plus symbol keys [VERIFIED: `tx.ts`]. A message context can be `{ caller: { tenant: ce_tenantid }, [Symbol.for("chassis.message")]: { id, source, type, correlationId, actor } }`; `makeTx` already reads only `caller.tenant` and the two symbols.
**Example (shape, not final):**
```typescript
// chassis-db
export interface TxExtension {
  attach(trx: Kysely<any>, ctx: TxContext, state: ChangeState): Record<string, unknown>;
  beforeCommit?(trx: Kysely<any>, ctx: TxContext, state: ChangeState): Promise<void>;
}
export interface CreateDbOptions { /* existing */ extensions?: readonly TxExtension[]; }
```

### Pattern 2: `trx.publish` and the envelope from context (D-09, D-12)

**What:** `trx.publish(result, type, payload)` looks `type` up in the service's declared event types (refuse before insert), validates `payload` with the compiled revision schema (`typebox/schema` `Compile`, cached per `type@rev`), derives the row, and inserts one `chassis_outbox` row with `kind='event'`, `topic = ev.<svc>.<aggregate>`, `aggregatetype`, `aggregateid`, `ce_aggregateversion = result.version`, and every `ce_*` column from context.
**Envelope columns, verbatim from the DDL:** `ce_subject`, `ce_time`, `ce_dataschema`, `ce_tenantid`, `ce_aggregateversion`, `ce_correlationid`, `ce_causationid`, `ce_traceparent`, `ce_authtype`, `ce_authid`, `ce_authclaims`, `ce_specversion` (default `'1.0'`, never set by code).
**Grounding for context sources:** correlation id is `request.id` in chassis-http (`reportException(..., { correlationId: request.id })`) and `traceparent` is parsed from the request header in `http.ts` [VERIFIED: grep of `chassis-http/src`]; `ContextKind` is `"request" | "message" | "job" | "system"` [VERIFIED: `chassis-core/src/report/reporter.ts:10`]. `ce_traceparent` for a request context should come from the active span (`propagation.inject`), not the raw header, so a missing header still gives a traceparent.
**`ce_authid` and `ce_authtype`:** person `app_user` with the Keycloak `sub`; service `service_account` with `svc:<name>`; `ce_authclaims` is `{"client_id": …}` as text (R-14, §4.14).

### Pattern 3: the consumer loop, serial per stream (D-24, D-26)

**What:** one `Consumer` per subscriber (`groupId = "<svc>.<subscription>"`), `consume({ autocommit: false, mode: "committed", fallbackMode: "earliest", topics })`, and a single async iterator over the stream that **awaits each record fully** before taking the next. Only after the DB commit (or a successful park, or a drop) call `await message.commit()`.
**Why serial:** the client exposes `pause()` on the whole `MessagesStream` and no seek [VERIFIED: grep of `dist` for "seek" has no hits; `messages-stream.d.ts` has `pause(): this`]. A record that cannot be handled **or parked** is retried in place with backoff and **never committed**; later records are simply not read. That is the same guarantee as "pause and seek back" (no later offset is committed past it) with no seek. If the process dies meanwhile, Kafka redelivers from the last commit and the inbox absorbs duplicates.
**Group membership while retrying:** `Consumer` options carry `heartbeatInterval`, `sessionTimeout`, `heartbeatStallTimeout` [VERIFIED: `types.d.ts` `GroupOptions`]. Whether heartbeats keep running while the loop awaits a long retry is [ASSUMED]; the integration test `parking-failure-pauses-partition` must hold the loop for longer than `sessionTimeout` and assert no rebalance.
**Concurrency:** keep it at 1 per subscriber in the skeleton. Per-partition concurrency would need per-partition ordering and per-partition commit tracking; defer (OQ-10).
**Offsets:** `message.commit()` is bound to `offset + 1n` [VERIFIED: `messages-stream.js:710`], so committing record N implies everything before it; this is why the loop must be serial.
**Example (shape):**
```typescript
const stream = await consumer.consume({ autocommit: false, mode: "committed", fallbackMode: "earliest", topics, sessionTimeout: 30_000, heartbeatInterval: 3_000 });
for await (const message of stream) {
  await handleOne(message);          // steps 1 to 4 of §4.2; throws only if even parking failed
  await message.commit();            // after the DB commit; Kafka commit failure => redelivery, inbox absorbs it
}
```
`headers` arrive as `Map<Buffer, Buffer>`; the envelope code decodes `ce_*` with `stringDeserializers` or by hand and validates the decoded set with the TypeBox envelope schema (D-12). Use the same envelope code to build headers in consumer tests (§4.11).

### Pattern 4: delivery count and parking transactions (§4.2 step 1, 2, 4)

**What:** three small transactions per record, each `db.tx` with the message context:
1. `insert into chassis_delivery ... on conflict (subscriber, topic, kafka_partition, kafka_offset) do update set deliveries = chassis_delivery.deliveries + 1 returning deliveries`, committed before anything else. At `deliveries >= 3`: inbox check first; if not handled, park without running the handler.
2. The handling transaction: `pg_advisory_xact_lock(hashtext(subscriber || ':' || partition_key))`, parked-key check, inbox read, handler, `insert into chassis_inbox`, `delete from chassis_delivery`, commit.
3. On failure: a **fresh** transaction inserting `chassis_parked ... on conflict do nothing`, deleting the delivery row.
**Grounding:** DDL and numbering are design-checkpoint §4.2 "Inbox and parking" (lines 383 to 439 of the file; table definitions quoted in the CONTEXT D-05 reference). `hashtext` returns `int4`, so two keys can share a lock; that serialises two keys unnecessarily and is harmless [ASSUMED from Postgres behaviour; verify in the redrive integration test].
**Retry timer:** the consumer process retries each parked key after 1 s, 5 s, 30 s, 2 min with jitter; a test clock is injectable (D-26). Retries are driven from a timer, not from the Kafka loop, and take the same per-key lock.

### Pattern 5: `outsideTransaction` mode (D-27)

**What:** the chassis does the checks first. `commit(connection?)` runs one transaction on the connection the handler passes that writes only the inbox row and deletes the delivery row; `commit(conn, { audit })` adds the audit outbox row there. The per-key lock is `pg_advisory_lock` on a dedicated `pg.Client` taken from the pool for the whole handler; release in `finally`. A handler that returns without `commit` is a failure.
**Grounding:** §4.2 "`outsideTransaction` mode" (lines 424 to 437). `chassis-db` exposes `pool` on `Db` [VERIFIED: `pool.ts`, `readonly pool: pg.Pool`], so `chassis-events` can check out a client without a second pool. The raw-db lint (03-03) forbids importing `pg` outside `chassis-db`, so the dedicated-connection helper belongs in `chassis-db` (a `db.session(fn)` that yields a locked client typed structurally), which `chassis-events` calls. Plan for it in the seam plan, not in the consumer plan.

### Pattern 6: generator additions (D-17 to D-23)

**What:** three new pure builders next to `buildInitSql`/`buildHba`, each `declarations -> string`, registered in `generate()` in `main.ts` (which today returns the Map of paths to contents and checks staleness with `--check`) [VERIFIED: `platform/generate/main.ts`]:
- `connect/<svc>.json`: the §4.2 JSON with `<db>`/`<svc>` substituted, `errors.tolerance=none`, and `isMine` per D-17. Golden files for `sample` and a hyphenated fixture; a test that no value contains whitespace around `,` in `table.fields.additional.placement` (DBZ-7142, below).
- `kafka/init.sh`: topics (create with `--if-not-exists`, then `kafka-configs.sh --alter --add-config` every run so a changed retention applies), `svc-<name>` SCRAM users, ACLs. Must be safe to run twice (E7-G-5 test reads `kafka-configs.sh --describe`).
- `platform/index.json`: tenant list from `deploy/tenants.yaml`, accepted senders per service, empty owned-types.
**Declarations additions (recommendation, additive, `schemaVersion` stays 1):**
```jsonc
"events": {                                   // optional; presence means "this service uses events(...)"
  "aggregates": ["example"],
  "types": [{ "type": "sample.example.created.v1", "aggregate": "example", "kind": "state", "major": 1, "rev": 1 }],
  "subscriptions": [{ "subscriber": "sample.example", "topic": "ev.sample.example" }],
  "commandTargets": [],                       // targets this service sends to (generator: cmd alternative)
  "acceptsCommandsFrom": []                   // declared senders (platform/index.json)
}
```
`kind` is `"notification"` or `"state"` [VERIFIED: docs/adr/0025-event-contract.md, "Each event type declares its kind: a notification, carrying ids and a little context, or state, carrying everything a consumer may see."]. Setpiece's vendored `platform/generate/schema/declarations.v1.json` must stay byte-identical to chassis-core's `schema/declarations.v1.json` (03-07 summary).

### Pattern 7: schema revisions, gates and the compatibility rule (D-14, D-15)

**What:** `schemaGates({ dir, baseRef })` in `chassis-testing`, modelled on `migrationGates` [VERIFIED: exports `ADDITIVE_RULES, ENFORCED_RULES, migrationGates` in `chassis-testing/src/index.ts`]. Rules, each proven red on a fixture: (a) a file present at `git merge-base HEAD <baseRef>` must be byte-identical (an edited committed revision fails); (b) a new `rev` of a major is compared with **every** earlier rev of that major; (c) a breaking change needs a new major (a new `v2` type name and folder).
**Compatibility rule** (from ADR 0025: "Within a version, only additions. A new optional field is allowed. Removing, renaming or retyping a field is not."): for each earlier revision `old` and the new revision `new`, fail if any property in `old.properties` is absent from `new.properties`, any property's `type`/`enum`/`format`/`items` narrows or changes, or any property in `new.required` is not in `old.required` (a new required field; ADR 0025 allows "a new optional field" only, so a new required field is treated as breaking: [ASSUMED] reading, confirm with Harry or accept as conservative). Fail closed on any keyword outside the subset TypeBox emits for objects, strings, numbers, integers, booleans, arrays, `enum`, `const`, `anyOf`, `format`.
**Why not a library:** see Alternatives (run, `json-schema-diff` rejected). This is about 60 lines, so it is a deliberate, tested, in-repo checker, not a hand-rolled substitute for a suitable library.
**Revision files:** `contracts/<svc>/schemas/<ce_type>/<rev>.json`, each `$schema` 2020-12, no top-level `additionalProperties: false` (E7-S-1). `<rev>` in `ce_dataschema` is the revision the publisher validated against.

### Pattern 8: the CI chain job (D-04) and what runs where

**What:** one Setpiece workflow job on `ubuntu-latest` that starts **only** `postgres`, `kafka`, `kafka-init`, `connect` from `compose.base.yaml` (+ the generated `compose.services.yaml` subset it needs), runs `pnpm platform:generate` output (`connect/sample.json`) through the real `<svc>-connector` script, and runs the connector-level clauses (1, 2, 12, 14, 15 parts, heartbeat, re-snapshot order). Using Phase 1's own compose file keeps SASL, ACLs, `connect-producer` and `connector.client.config.override.policy=None` identical to the host. The full `scripts/up` chain (all 20+ containers) and the Keycloak/Kong path stay on `harry-msi-server`.
**Docker in Actions:** Phase 3 already relies on Docker on `ubuntu-latest` for Testcontainers (03-20 summary, "Docker is available on ubuntu-latest"). Runner memory for Postgres + Kafka + Connect is [ASSUMED] adequate (Phase 1 records `docker stats` per container: read it before sizing; a private repository's standard runner has less RAM than a public one, [ASSUMED]).
**Script tests:** the connector scripts (put config, wait `RUNNING`, restart failed task, give up at 120 s) are tested against a stub Connect REST API (D-21) in plain Node or `jq`+`curl` under `bats`-free shell tests; no Docker.

### Pattern 9: slot recovery and the test-only override (D-31, EVT-05)

**What:** the runbook script performs the four §4.2 steps with `curl` to Connect and `psql` to Postgres; the test override sets `max_slot_wal_keep_size` small and `heartbeat.interval.ms` short.
**Slot invalidation is checkpoint driven:** PG 18 docs: `wal_status` `unreserved` means "the slot no longer retains the required WAL files and some of them are to be removed at the next checkpoint. This typically occurs when max_slot_wal_keep_size is set to a non-negative value"; `lost` means "this slot is no longer usable"; `invalidation_reason` values are `wal_removed`, `rows_removed`, `wal_level_insufficient`, `idle_timeout` [CITED: postgresql.org/docs/18/view-pg-replication-slots.html]. The page does not say the slot flips at the checkpoint itself, so the chain test must: stop the connector, write enough WAL (a `generate_series` insert into an unpublished table plus `pg_switch_wal()`), run `CHECKPOINT`, then **poll** `pg_replication_slots` for `wal_status = 'lost'` (or `invalidation_reason = 'wal_removed'`) with a timeout. [ASSUMED] that this sequence invalidates the slot within a few seconds; the CI chain job is where this is first proven.
**`idle_timeout` (new in PG 18):** invalidation after `idle_replication_slot_timeout`. Its default is [ASSUMED] to be 0 (disabled); the base `postgres` command must not set it, and the E7-R test asserts `invalidation_reason = 'wal_removed'`, not merely "invalidated".
**Connect offsets reset:** `PUT /connectors/<name>/stop`, `DELETE /connectors/<name>/offsets` (KIP-875: the connector must exist and be STOPPED [CITED: cwiki.apache.org KIP-875 via search result]), `PUT /connectors/<name>/resume`. Whether Debezium's Postgres connector accepts the reset (a source connector without `alterOffsets` could answer 400/500) is proven only by E03 plan K-3 on the host, a plan not a result [VERIFIED: `epics/E03-prove-the-host/notes/spec.md:204` "its offsets deleted and it is resumed (the §4.2 recovery steps 1, 3 and 4), then the rows are published again in `seq` order"]. The CI chain job is the first automated proof (OQ-6); a 400 there is a stop-and-ask, with the fallback "delete the connector's key from `connect-offsets`" documented but unproven.

### Anti-Patterns to Avoid
- **Seeking or pausing partitions that the client cannot seek or pause:** process serially instead (Pattern 3).
- **Letting service code set `topic`, `ce_source` or any `ce_*`:** the public API has no such parameters (E7-W-5, type test).
- **An inbox row on failure or park:** the inbox row is written only when the handler succeeds (R2-D8), or a redriven record looks like a duplicate.
- **Deleting from `chassis_inbox`:** no code path in step 7 (E7-C-13).
- **Importing a Kafka client outside `chassis-events`:** lint rule on a fixture (D-08).
- **Putting the Pages job or revision gate behind a tag:** tags cannot be created here (D-33); use SHA pins and `baseRef`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Kafka protocol, SASL, consumer groups, offset commit | A client or a wrapper over `kafkajs`-style APIs | `@platformatic/kafka` 2.19.0 | The design chose it; K-5 proved the read-only principal |
| JSON Schema validation at runtime and in CI | A validator | `typebox/schema` `Compile` (run) | Already in the dependency tree; handles 2020-12, formats, unknown fields |
| CloudEvents envelope validation in the unit test | A hand check | The official `cloudevents.json` (draft-07) compiled with `typebox/schema` or Ajv | [VERIFIED: fetched `cloudevents/spec` `cloudevents/formats/cloudevents.json`, `$schema` draft-07, `required: ["id","source","specversion","type"]`] |
| AsyncAPI document validity | A schema walker | `@asyncapi/parser` 3.6.6 or `@asyncapi/specs` 3.1.0 schema | Parsed 3.1.0 in this session |
| The outbox relay | A polling publisher | Debezium `EventRouter` with the generated connector | ADR 0010; K-3 |
| Per-key mutual exclusion | App-level locks | `pg_advisory_xact_lock(hashtext(...))` and, for `outsideTransaction`, a session lock | §4.2; survives crashes, no extra service |
| Keyless image signing and identity pinning | Custom signing | `cosign` keyless via the workflow's OIDC identity | P-2; E7-G-8 |
| Schema compatibility between revisions | A semantic JSON Schema subset-checker | The small structural checker above, with fail-closed on unknown keywords | The only library tried gives false positives on an open model |

**Key insight:** every piece that guards a *guarantee* (outbox atomicity, sender stamp, inbox, lock) is either a Postgres feature or Debezium config; the code the phase writes is the glue plus the tests that inject the failures.

## Runtime State Inventory

Not a rename or migration phase. Omitted, with one note: Phase 4 adds tables to every database-bearing service through the chassis migration track (`0002_events.sql`), so a service already migrated at 0.1.5 receives them on its next `<svc>-migrate` run (chassis track "behind" is applied, Phase 3 D-09). The connector's committed offsets live in Connect's `connect-offsets` topic, keyed by connector name: renaming a connector later would orphan them.

## Common Pitfalls

### Pitfall 1: the client has no seek and no per-partition pause
**What goes wrong:** D-24's "pause the partition and seek back" cannot be coded as written. A plan that names `consumer.seek` fails at typecheck.
**Why it happens:** `@platformatic/kafka` 2.20.0 exposes `MessagesStream.pause()` (whole stream) and `mode: "manual"` with `offsets`, nothing per partition [VERIFIED: `dist` grep].
**How to avoid:** serial processing, no commit while parking is failing, retry parking with backoff in place. If a future need for restarting at an offset arises, close the stream and open a new one with `mode: "manual"` and `offsets`.
**Warning signs:** a plan task that imports a `seek` symbol; a test that expects a rebalance.

### Pitfall 2: `<db>_app` can rewrite the outbox
**What goes wrong:** `startTestPostgres` and the generated `pg/init.sql` both run `alter default privileges for role <db>_owner in schema public grant select, insert, update, delete on tables to <db>_app` [VERIFIED: `chassis-testing/src/postgres.ts`; `pg/init.sql`], so service code (or an injected query) can `update` or `delete` published rows, or `truncate`. Debezium ignores deletes, and `table.op.invalid.behavior` defaults to `warn` for updates [CITED: debezium.io outbox-event-router page], so a rewrite would silently diverge Kafka from the database.
**How to avoid:** `0002_events.sql` ends with `revoke update, delete, truncate on chassis_outbox from <db>_app` (use `format('%I', current_database() || '_app')` in a `do` block, as the `_cdc` grant does). Pruning (after the skeleton) must then run as the owner or with a dedicated grant. Add a conformance check (D-32): `<db>_app` has only `select, insert` on `chassis_outbox`. This is a recommendation beyond the checkpoint's text ("Rows are kept"); flag in the Assumptions Log.
**Warning signs:** the schema snapshot test (E7-W-3) lists `UPDATE` for the app role on the outbox.

### Pitfall 3: `@testcontainers/kafka` is a Confluent module
**What goes wrong:** `new KafkaContainer("apache/kafka:4.4.0")` fails or hangs; its env and starter script are Confluent's.
**How to avoid:** `GenericContainer("apache/kafka:4.4.0")` with a fixed free host port mapped to 9092 and `KAFKA_ADVERTISED_LISTENERS=PLAINTEXT://localhost:<port>`, listeners/controller/quorum env set explicitly (all defaults are disabled once any override is set) [CITED: hub.docker.com/r/apache/kafka]. PLAINTEXT is enough for consumer logic; the SASL path is proven in the chain job against Phase 1's compose. [ASSUMED] the exact env set works first time; the Kafka fixture plan proves it in CI.

### Pitfall 4: several events for one change versus the unique index
**What goes wrong:** E7-W-12 and D-09 say "several events for one change take consecutive versions" and "`ce_aggregateversion` equals the row's new version". With one `trx.change` the row moves to `n+1` once. Two events at `n+1` and `n+2` leave the row at `n+1`; the **next** change returns `n+2` and its event collides with the earlier second event on `chassis_outbox_version (ce_tenantid, aggregatetype, aggregateid, ce_aggregateversion)`, failing a legitimate commit.
**How to avoid:** decide in the seam plan (OQ-4). Recommended: a second `trx.publish` for the same result **advances the row's version** in the same transaction (`update <table> set version = version + 1 where id = $id and version = $current`), returns a new `ChangeResult` handle and uses it; the unit test `several-events-take-consecutive-versions` then asserts row version equals the last event's version. Alternative: forbid more than one event per change in the skeleton (the spec's test then changes). Needs Harry or the orchestrator's rule; unattended default: recommended option.

### Pitfall 5: the Debezium header and time rendering
**What goes wrong:** (a) whitespace in `table.fields.additional.placement` breaks the router (DBZ-7142, per search result); (b) K-3's erratum already showed `InsertHeader` literals are parsed with `Values` ("`1.0` becomes the integer 1, a quoted literal keeps its quotes") [VERIFIED: design-checkpoint §4.2 erratum text]; (c) `ce_time` is a `timestamptz` column, so its header rendering (Debezium `ZonedTimestamp`, ISO-8601) must be checked against CloudEvents' RFC 3339 `time` [ASSUMED rendering; the chain test `commit-arrives-with-every-header` compares each header to its column and validates the assembled event against `cloudevents.json`].
**How to avoid:** generated placement string has no spaces (golden test); every header asserted by value in the chain test; the connector JSON stays exactly the §4.2 text that K-3 proved (D-01).

### Pitfall 6: `kafka-topics --if-not-exists` does not change retention
**What goes wrong:** D-19 says `cmd.*` retention "reversible: a topic config `kafka-init` changes on the next run", but `--create --if-not-exists` skips existing topics, so a changed `retention.ms` never applies; and the broker default (`log.retention.hours`, 168 h) deletes `ev.*` and `audit.*` after a week unless `-1` is set on the topic (R-10: "no time limit").
**How to avoid:** `kafka/init.sh` runs `kafka-configs.sh --alter --entity-type topics --entity-name <t> --add-config retention.ms=<n>` on every run after the create; the E7-G-5 test reads configs with `--describe` after two runs. [ASSUMED] `retention.ms=-1` plus `retention.bytes=-1` is the "no limit" spelling on 4.4; check in the chain job.

### Pitfall 7: extending `connect` and `kafka-init` recreates them
**What goes wrong:** adding a service adds secrets to `connect` and `kafka-init` in `compose.services.yaml`; the next `scripts/up` recreates `connect`, which restarts every connector. §4.10 says they are not started in step 2, so a first bring-up is unaffected, but a later run on a live host restarts connectors (briefly), then `<svc>-connector` repairs failed tasks.
**How to avoid:** accept, state it in the runbook, and make the E7-G-7 `failed-task-restarted-by-up` test the safety net.

### Pitfall 8: vendored declarations schema drift
**What goes wrong:** the generator's copy of `declarations.v1.json` must equal the chassis copy; `additionalProperties: false` means a service exporting `events` before the generator copy is updated is rejected (03-07 hit this with `database`).
**How to avoid:** update both in the same change (the Setpiece plan hand-copies, then adds a test that the copy equals the installed chassis-core's schema when installed, as 03-20 did with `cmp`).

### Pitfall 9: `chassis_outbox` and `chassis_delivery` are global, not tenant-scoped
**What goes wrong:** the tenancy conformance check (TN-1, Phase 3) requires `tenant_id` leading keys and RLS on every non-global public table [VERIFIED: 03-16 summary]. The five new tables are `-- chassis:global`, so they must be added to the committed global list or the check fails; they also carry no RLS, so `<db>_app` can read other tenants' outbox rows (R-3 accepts this for chassis tables).
**How to avoid:** `0002_events.sql` first line `-- chassis:global` as `0001` does [VERIFIED: `0001_idempotency.sql`]; extend `CHASSIS_GLOBAL_TABLES` in `chassis-testing` (D-05).

### Pitfall 10: chassis `pnpm test` has no `chassis-events` test script
**What goes wrong:** `pnpm -r --if-present test` skips packages without a `test` script [VERIFIED: root `package.json`], and `chassis-events/package.json` has only `build` and `check`. New tests would not run in CI.
**How to avoid:** Wave 0 adds `"test": "tsc -p tsconfig.json && vitest run"` as `chassis-db` has, plus the `@outer-pale/chassis-testing` devDependency; keep `chassis-testing` free of any `chassis-events`/`chassis-db` import (03-16 pattern).

### Pitfall 11: the moving `@platformatic/kafka` line
**What goes wrong:** Renovate proposes 2.20, 2.21 every few days; the chassis `minimumReleaseAge: 4320` (3 days) lets each through [VERIFIED: `pnpm-workspace.yaml`].
**How to avoid:** exact pin (`--save-exact`) and a Renovate rule that makes it manual for this package until K-5-style evidence exists for the new line.

### Pitfall 12: GitHub Pages and the schema URL
**What goes wrong:** `ce_dataschema` becomes a permanent identifier (M0025) under `https://outer-pale.github.io/set-piece-project/…` (D-13). Pages from a private repository is available on the GitHub Team plan (spec E7-S-4 says the org is on Team) but the published site is public [ASSUMED for the visibility; verify when enabling]. The schema files therefore become world-readable.
**How to avoid:** note in HARRY-ACTIONS; the schemas carry no secrets by design; D-13 already asks Harry to confirm the base.

## Code Examples

### Runtime validation of an event revision (run this session)
```typescript
// Source: run on typebox@1.4.7 in /home/user/chassis (this session)
import * as Schema from "typebox/schema";
const check = Schema.Compile(revisionJson);          // plain JSON Schema 2020-12 object read from contracts/<svc>/schemas/...
check.Check({ id: "x" });                            // false when a required field is missing; unknown fields are accepted
```

### Official CloudEvents schema in a unit test (run this session)
```typescript
// Source: https://raw.githubusercontent.com/cloudevents/spec/main/cloudevents/formats/cloudevents.json (draft-07)
const ce = Schema.Compile(cloudeventsJson);
ce.Check({ specversion: "1.0", id: "a", source: "sample", type: "sample.example.created.v1", time: "2026-12-01T10:00:00.123456Z" }); // true
ce.Check({ ...ev, specversion: 1 });                 // false
```
Build the CloudEvents object from the headers by dropping the `ce_` prefix (`ce_id` to `id`, `ce_tenantid` to `tenantid`); the extension attributes this design uses (`tenantid`, `aggregateversion`, `correlationid`, `causationid`, `traceparent`, `authtype`, `authid`, `authclaims`) are all lowercase alphanumeric, as CloudEvents attribute names require [ASSUMED from the CloudEvents attribute-name rule; the schema accepts them as additional properties].

### Postgres with logical decoding in chassis tests
```typescript
// Source: Testcontainers PostgreSqlContainer API (existing in startTestPostgres); the flag is the new part
new PostgreSqlContainer("postgres:18").withCommand(["postgres", "-c", "wal_level=logical"]) // [ASSUMED] works; prove in the first fixture plan
// plus per service: create role <db>_cdc login replication password '...'; grant connect on database <db> to <db>_cdc
```

### The outbox DDL and connector keys (quoted, design-checkpoint §4.2, read this session)
```sql
create table chassis_outbox (                -- chassis:global
  seq            bigint generated always as identity primary key,
  id             uuid   not null unique,
  kind           text   not null check (kind in ('event','command','audit')),
  topic          text   not null,
  aggregatetype  text,
  aggregateid    text   not null,
  type           text   not null,
  payload        jsonb  not null,
  ce_subject     text   not null,
  ce_time        timestamptz not null default now(),
  ce_dataschema  text   not null,
  ce_tenantid    text   not null,
  ce_aggregateversion bigint,
  ce_correlationid text,
  ce_causationid text,
  ce_traceparent text,
  ce_authtype    text   not null,
  ce_authid      text   not null,
  ce_authclaims  text,
  ce_specversion text   not null default '1.0'
);
create unique index chassis_outbox_version on chassis_outbox
  (ce_tenantid, aggregatetype, aggregateid, ce_aggregateversion) where kind = 'event';
create table chassis_heartbeat (id int primary key, at timestamptz not null);   -- chassis:global
create publication chassis_outbox_pub for table chassis_outbox, chassis_heartbeat with (publish = 'insert, update');
```
The migration file must follow the Phase 3 file rules: the first line `-- chassis:global`, then `set local lock_timeout = '5s'; set local statement_timeout = '30s';` as `0001_idempotency.sql` does [VERIFIED: that file], so the squawk gates and `migrationGates` stay green.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Polling publisher or app-level relay | Debezium outbox event router | ADR 0010 | Atomic with the change; connector config is the contract |
| ZooKeeper-based Kafka | KRaft combined mode, `apache/kafka` official image | Kafka 4.x | Single node, `kafka-storage.sh format` in `kafka/start.sh` (Phase 1) |
| Slot silently grows | PG 17+ `invalidation_reason`, PG 18 `idle_replication_slot_timeout` | PG 17 and 18 | The runbook test can assert the reason; the idle timeout must stay off |
| Connect offsets only via topic surgery | `PUT /stop`, `DELETE /offsets`, `PUT /resume` | KIP-875 (Kafka 3.5+) | The runbook is three REST calls plus a slot drop |
| JSON Schema draft-07 tooling | 2020-12 | n/a | `json-schema-diff` is draft-07 only; TypeBox 1.x validates 2020-12 |

**Deprecated/outdated:**
- `@testcontainers/kafka` for non-Confluent images: not applicable here.
- CloudEvents' official JSON schema is draft-07 even though our revisions are 2020-12: use each with its own validator and do not cross-reference.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Phases 1 to 3 pass as CONTEXT D-01 to D-03 describe (Postgres 18 with logical decoding, Kafka 4.4 SASL listeners, Connect 3.7, ACL set, K-3 and K-5 proven, chassis 0.1.5 interfaces) | whole document | The chain job and generator plans must reconcile with the real `compose.base.yaml`, which is **not on this branch** (checked: no `compose.base.yaml`, `kafka/` or `connect/` directories) |
| A2 | `@platformatic/kafka` 2.19.0 works against `apache/kafka:4.4.0` over `SASL_PLAINTEXT` SCRAM-SHA-512 on Node 26 as K-5 reports; heartbeats continue while the loop awaits a long retry | Standard Stack, Pattern 3 | Consumer plans need a different loop structure or a client bump |
| A3 | A forced `CHECKPOINT` after enough WAL invalidates a slot beyond a small `max_slot_wal_keep_size` within seconds, and `retention.ms=-1` plus `retention.bytes=-1` is "no limit" on Kafka 4.4 | Pattern 9, Pitfall 6 | Test parameters change; runbook test flakes |
| A4 | Debezium 3.7's Postgres connector accepts `DELETE /connectors/<name>/offsets` (reset) | Pattern 9 | Runbook step 3 needs a different mechanism (OQ-6) |
| A5 | `<db>_app` should lose `update, delete, truncate` on `chassis_outbox` (not stated in the checkpoint) | Pitfall 2 | Low: adds a conformance check and a migration line; reversible before release only (a released migration is immutable) |
| A6 | A new required field in a later revision counts as breaking (ADR 0025 names only the optional-field addition) | Pattern 7 | A looser rule would accept it; consumers validating against the highest revision would park old events |
| A7 | "Several events for one change" is implemented by advancing the row version per extra event | Pitfall 4 | If the spec meant something else, the test and API change; **one-way once released** (event versions are permanent) |
| A8 | `ce_time` renders as RFC 3339 through the EventRouter header path | Pitfall 5 | The CloudEvents `time` check in the chain test fails; fix by a text column or a format change (one-way: column type in a released migration) |
| A9 | `hashtext` collisions only serialise keys unnecessarily | Pattern 4 | None for correctness |
| A10 | `ubuntu-latest` can run Postgres, Kafka and Connect together within time and memory; Pages from a private repository on Team publishes a public site | Pattern 8, Pitfall 12 | Chain job split into smaller jobs; Harry decides on Pages visibility |
| A11 | The `GenericContainer` env set for `apache/kafka:4.4.0` and `-c wal_level=logical` on the Postgres container work first time | Pitfall 3, Code Examples | An extra fixture iteration in CI |
| A12 | `@asyncapi/diff` classifies AsyncAPI-level changes only | Alternatives | None; not recommended either way |

## Open Questions (RESOLVED)

1. **OQ-4: more than one event per change.**
   - What we know: E7-W-12 and D-09 require consecutive versions; the unique index refuses a repeated version; `trx.change` bumps once.
   - What's unclear: whether the row version should advance per extra event (Pitfall 4).
   - Recommendation: advance the row version in the same transaction; record as a one-way decision in the seam plan; note for Harry at G3.
   - Resolved: plan 04-05 (Task 2, `advanceVersion`), used by 04-10. A second `trx.publish` for the same result advances the row's version in the same transaction; a delete result cannot take a second event. Rating: one-way (published event versions are permanent, M0025). Listed for Harry in HARRY-ACTIONS.
2. **OQ-5: `trx.create` shape.** Phase 3's template creates rows through a Kysely insert (03-19 summary, `POST` route). D-10 adds `trx.create(aggregate, row)` returning `{ version: 1, row }`. Recommendation: `insert ... returning *` with `version` defaulting to 1 from the table, and `claim` the aggregate as `change` does; adapt template v4's POST route to it.
   - Resolved: plan 04-05 (Task 2). `trx.create(agg, row)` is one insert returning the row, version 1 from the table default, tenant from `chassis.tenant_id`, claiming the aggregate; template v4's POST uses it (04-22). Rating: costly (template and every service call it).
3. **OQ-6: Connect offset reset on Debezium.** Proven only by the host plan K-3. Recommendation: the CI chain job is the first automated run; if it answers 400, stop the plan and record the fallback.
   - Resolved: plan 04-37 (CI chain test `slot-recovery-runbook`) is the first automated run; `scripts/slot-recovery` (04-17) exits 3 on a non-2xx reset and the plan stops and reports; the fallback is documented, unproven, in `docs/runbooks/slot-recovery.md`. Rating: reversible.
4. **OQ-7: CI chain job size.** Phase 1's `docker stats` memory table decides. Recommendation: start with Postgres, Kafka, Connect only; add `kafka-init` and the connector script; no Keycloak or Kong.
   - Resolved: plan 04-26. The CI job starts only Postgres, Kafka, the base and generated kafka-init, Connect and the connector one-shot (no Keycloak or Kong) and records `docker stats`. Rating: reversible.
5. **OQ-8: Debezium image tag and digest.** `3.7.1.Final` was pushed 1 Dec 2026. Recommendation: whatever digest Phase 1 pinned; do not bump in this phase.
   - Resolved: plan 04-26. The CI stand-in pins `quay.io/debezium/connect:3.7` and `apache/kafka:4.4.0` by digest read at run time; no bump beyond Phase 1's pin, whose digest wins on the host. Rating: reversible.
6. **OQ-9: partition count and consumer concurrency.** `ev.*` has 3 partitions; one serial consumer reads all three. Recommendation: one consumer instance, serial, in the skeleton; revisit with load.
   - Resolved: plan 04-13. One serial consumer instance per subscriber reading all three partitions. Rating: reversible.
7. **OQ-10: parked metric API.** `chassis-core` configures OTLP metrics through `@opentelemetry/sdk-node` ("sends traces and metrics over OTLP", `telemetry/register.ts:6`) but exports no meter helper. Recommendation: `chassis-events` calls `metrics.getMeter('@outer-pale/chassis-events')` from `@opentelemetry/api` and registers an observable gauge `chassis.events.parked` read from `select count(*) from chassis_parked group by subscriber`; naming is for Phase 6 to adopt.
   - Resolved: plan 04-34. Observable gauge `chassis.events.parked` from `metrics.getMeter("@outer-pale/chassis-events")`, attribute `subscriber`; Phase 6 adopts or renames it. Rating: reversible.
8. **OQ-11: `kind` values.** CONTEXT D-14 and the spec say `kind`; ADR 0025 gives "notification" and "state". Recommendation: those two literals.
   - Resolved: plan 04-02. `kind` is `"notification" | "state"` in the declarations schema and required by `defineEvent`'s type (04-10). Rating: costly (part of every declared event type).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | everything | yes | 26.14.0 | none needed |
| pnpm | chassis and Setpiece | yes | 12.25.1 | none needed |
| Docker daemon | Testcontainers, chain job | **no** (CLI 29.9.3 present, `/var/run/docker.sock` absent) | none | GitHub Actions `ubuntu-latest` (D-34) |
| `psql` client | scripts, schema probes | yes (client 16.15 only; no server) | 16.15 | Testcontainers in Actions |
| `copier` | `copier recopy` for `sample` v4 | **no** | none | The orchestrator used `/home/user/chassis/template` with a copier install in Phase 3 (03-20); re-establish or install per task |
| `cosign` | init-image identity check | **no** | none | Run in Actions (`sigstore/cosign-installer`), not locally |
| `gh` | PRs, Actions logs | yes | 2.89.0 | none needed |
| `jq`, `curl` | connector scripts and probes | yes | 1.7, 8.5.0 | none needed |
| Network to npm, quay.io, Docker Hub, GitHub raw | version checks | yes | n/a | none needed |
| GitHub Packages `read:packages` token | installing chassis packages in Setpiece locally | no (D-34) | n/a | Local tarballs under `.work/` as in 03-20; CI uses `GITHUB_TOKEN` |
| `harry-msi-server` | host chain run | Harry's stop (D-37) | n/a | Record the run as pending in `04-EXIT-EVIDENCE.md`, as Phase 3 did |

**Missing dependencies with no fallback:** none for planning; the host chain run needs Harry.
**Missing dependencies with fallback:** Docker, `copier`, `cosign` (Actions or local installs).

## Validation Architecture

> `workflow.nyquist_validation` is `true` in `.planning/config.json` (read this session).

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest ^5.1.2 (chassis catalog); Testcontainers 12.2.2 with `postgres:18` and `apache/kafka:4.4.0`; `node --test` for Setpiece scripts; shell tests against a stub Connect REST API for the connector scripts |
| Config file | chassis root `vitest.config.ts` (`projects: ["packages/*"]`, `passWithNoTests`); Setpiece per package (`platform/generate/vitest.config.ts`) |
| Quick run command | `pnpm --filter @outer-pale/chassis-events test` (chassis, containers only in CI); `pnpm --dir platform/generate test` (Setpiece, no containers) |
| Full suite command | `pnpm -r test && pnpm -r check` (chassis); `pnpm --dir platform/generate test && pnpm platform:generate --check && node --test scripts/test/` (Setpiece) |

Where: **C** chassis CI, **S** Setpiece CI, **X** Setpiece Actions chain job (containers), **H** `harry-msi-server`, **L** local (no Docker).

### Phase Requirements to Test Map
| Req ID | Behavior (E07 clause) | Test Type | Automated Command | Where | File Exists? |
|--------|-----------------------|-----------|-------------------|-------|--------------|
| EVT-01 | 1 rollback publishes nothing | integration (outbox helper) + chain | `pnpm --filter @outer-pale/chassis-events test -- publish`; chain `rollback-publishes-nothing` | C, X, H | no, Wave 0 |
| EVT-01 | 2 every header arrives | chain | `pnpm --dir platform/chain test -- commit-arrives-with-every-header` (X subset; H full) | X, H | no |
| EVT-01 | 3 duplicate no second effect | integration (real Kafka) + chain | `… chassis-events test -- duplicate`; chain `duplicate-no-second-effect` | C, H | no |
| EVT-01 | 6 undeclared type refused at write | unit | `… chassis-events test -- undeclared-type-refused-at-write` | C, L | no |
| EVT-01 | 11 two writers at one version | integration + chain | `… chassis-events test -- second-writer-refused-by-unique-index` | C, H | no |
| EVT-01 | A-6: change without event fails commit; `trx.create` | integration | `pnpm --filter @outer-pale/chassis-db test -- extensions create` | C | no |
| EVT-01 | outbox tables, grants, app-role privileges match design | schema snapshot | `… chassis-db test -- events-tables` | C | no |
| EVT-02 | 7 foreign type on own topic dropped | integration + chain | `… chassis-events test -- foreign-type-dropped`; chain `foreign-type-dropped-on-compose` | C, H | no |
| EVT-02 | 12 foreign-topic outbox row dropped by the connector | chain | chain `foreign-topic-row-dropped-by-filter` | X, H | no |
| EVT-02 | 13 forged record dropped with event code | chain | chain `forged-record-dropped-with-event-code` | H | no |
| EVT-02 | 15 `cmd` alternative only with targets; refuses `audit` aggregate and bad names | generator unit | `pnpm --dir platform/generate test -- connect` | S, L | no |
| EVT-02 | service principal cannot produce; `connect-producer` three prefixes | chain | chain `service-principal-cannot-produce`, `connect-producer-only-on-three-prefixes` | X, H | no |
| EVT-02 | Kafka import banned outside `chassis-events` | lint fixtures | `pnpm --filter @outer-pale/chassis-eslint-config test` | C, L | no |
| EVT-03 | 4 poison key parks alone, redrives in order, no message lost to inbox | integration (clock) + chain | `… chassis-events test -- parking redrive`; chain `poison-key-parks-alone-and-redrives-in-order` | C, H | no |
| EVT-03 | 5 missing required field parked on receipt | integration + chain | `… chassis-events test -- schema-on-receipt` | C, H | no |
| EVT-03 | 10 process killer parked at third delivery | chain | chain `process-killer-parked-at-third-delivery` | H | no |
| EVT-03 | 9 `outsideTransaction` commits inbox row in its own transaction | integration + chain | `… chassis-events test -- outside-transaction` | C, H | no |
| EVT-03 | parking failure holds the loop with no commit | integration | `… chassis-events test -- parking-failure-pauses-partition` | C | no |
| EVT-03 | redrive and consumer serialise (per-key lock); redrive has no HTTP route | integration + unit | `… test -- redrive-and-consumer-serialise no-redrive-route` | C | no |
| EVT-04 | 8 edited committed revision fails CI; breaking rev fails; additive passes | gate fixtures | `pnpm --filter @outer-pale/chassis-testing test -- schema-gates` | C | no |
| EVT-04 | export diff clean; `$schema` 2020-12; open content model; AsyncAPI valid | CI step + unit | `pnpm --filter @outer-pale/chassis-core test -- declarations-export`; Setpiece `git diff --exit-code contracts/` | C, S | no |
| EVT-04 | Pages job: one concurrency group; real URL byte for byte | workflow check; post-merge | workflow lint test; manual after merge (Harry enables Pages) | S, H | no |
| EVT-05 | heartbeat moves a quiet slot | chain | chain `heartbeat-moves-quiet-slot` (short interval override) | X, H | no |
| EVT-05 | 14 runbook recovers an invalidated slot; re-snapshot in `seq` order | chain with override | chain `slot-recovery-runbook` | X, H | no |
| (G-1, G-4..G-10) | connector, init.sh, connector container, index.json, init image goldens | generator goldens | `pnpm --dir platform/generate test`; `docker compose config` job | S | no |
| (G-7) | connector script outcomes against a stub Connect REST API | script tests | `node --test platform/images/init/test/` | S, L | no |
| (G-8) | init image signed; exact identity passes, wrong path fails | workflow | Actions job with `cosign verify` | S | no |
| (T-1, T-2) | `sample` on v4; `kind` required at compile time | type test, template-check | `pnpm --filter sample test`; `template-check.yml` | C, S | no |

### Sampling Rate
- **Per task commit:** the owning package's quick test (no container where possible: envelope, topics, generator goldens, schema compat, lint fixtures are all container-free).
- **Per wave merge:** `pnpm -r test` in the changed repo plus the touched CI jobs; container suites run only in Actions.
- **Phase gate:** both repos green, CI chain job green, host chain output saved to `04-EXIT-EVIDENCE.md` (D-31) or listed as pending with the exact command.

### Wave 0 Gaps
- [ ] `chassis-events` `test` script, vitest wiring, `@outer-pale/chassis-testing` devDependency (Pitfall 10)
- [ ] `chassis-testing`: `startTestPostgres` option for `wal_level=logical` and the `<db>_cdc` role (D-06); Kafka `GenericContainer` fixture; outbox assertion helper; `schemaGates` and the structural compat checker with red fixtures
- [ ] `chassis-eslint-config` `no-restricted-imports` entry for `@platformatic/kafka` outside `chassis-events` (the rule file is `index.js` with a `paths` list; the exemption for `chassis-events` is a second config block with `files`) and its fixture test
- [ ] Setpiece: `platform/images/init/` and its stub-Connect test harness; `platform/chain/` (vitest or `node --test`) with a Compose helper; Docker-capable CI job `chain`
- [ ] Framework installs: `pnpm --filter @outer-pale/chassis-events add --save-exact @platformatic/kafka@2.19.0` (behind the SUS checkpoint), `testcontainers@12.2.2`, `@asyncapi/parser@3.6.6` (dev)

## Security Domain

> `security_enforcement` applies (Phase 3 recorded ASVS level 1, `security_block_on` high).

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Kafka SASL `SCRAM-SHA-512` for `svc-<name>`, `connect`, `connect-producer`; secrets as files, no trailing newline (Phase 1/§4.10) |
| V3 Session Management | no | Consumer groups are not sessions |
| V4 Access Control | **yes** | `connect-producer` writes only `ev.`, `audit.`, `cmd.` and the heartbeat topic; `svc-<name>` read-only on declared topics and own group prefix; `<db>_cdc` select on two tables only; `<db>_app` insert-only on `chassis_outbox` (Pitfall 2); per-service `isMine` pattern |
| V5 Input Validation | **yes** | JSON Schema check before commit (write) and on receipt (consumer); `ce_type`/topic derivation; service-name regex `[a-z][a-z0-9-]*`; refusal of aggregate `audit` and service `problems` |
| V6 Cryptography | yes | Keyless cosign for the init image (workflow OIDC identity); SCRAM verifiers by Phase 3; no custom crypto |
| V7 Error handling and logging | **yes** | Stable event codes `chassis.events.*` (D-25); one exception report per park and per exhaustion; no payload in drop logs beyond ids |
| V8 Data protection | yes | Outbox payloads and `chassis_parked` bodies hold business data and are never pruned in the skeleton (retention gap, as Phase 3 noted for idempotency); `ce_authclaims` holds only `client_id` |
| V9 Communications | note | Kafka `SASL_PLAINTEXT` and Postgres on internal Docker networks are not TLS; accepted skeleton risk (§4.15 states related accepted risks; no ADR names the Kafka hop) [ASSUMED] |
| V10 Malicious code and supply chain | yes | Exact pins, `minimumReleaseAge`, `allowBuilds`, the SUS checkpoint on `@platformatic/kafka`, images by digest, SHA-pinned reusable workflow (D-16) |
| V13 API | yes | Connect's REST API is unauthenticated: it must stay on `data` only; the init image reaches it from `data`; no HTTP redrive route |
| V14 Configuration | yes | Connector and one-shot containers hardened per §4.12b (`cap_drop`, non-root, `read_only`, `mem_limit`) |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| A service publishes as another service | Spoofing | Connector-stamped `ce_source`; `connect-producer`-only ACLs; consumer sender and type check (E7-C-5, C-6) |
| Outbox row naming another service's topic or a Connect internal topic | Tampering | `isMine` filter; chassis sets `topic`; ACL prefixes; E7-G-3 |
| Service code rewrites or deletes published outbox rows | Tampering | Revoke `update, delete, truncate` from `<db>_app` (Pitfall 2) |
| Forged record produced by a compromised principal | Spoofing | Only Connect and `admin` can produce; consumer drops and logs the code; alert in Phase 6 |
| Poison message stalls a partition | Denial of service | Delivery count at three, parking per key, retries with jitter, redrive CLI |
| Process-killing record loops forever | Denial of service | Committed delivery count (E7-C-8) |
| Replay or duplicate delivery | Repudiation / Tampering | Inbox (subscriber, source, id); offset committed after DB commit |
| Slot grows until disk fills or is invalidated | Denial of service | Heartbeat; `max_slot_wal_keep_size=10GB` constant; runbook; Phase 6 alert |
| Unauthenticated Connect REST reachable by a service | Elevation of privilege | `data` network only; K-6; the chain tests do not widen it |
| Redrive abused over HTTP | Elevation of privilege | CLI only through `scripts/compose exec`; no route (E7-C-3) |
| Schema edited after publication | Tampering | `schemaGates` against git; Pages rebuild from committed files |
| Supply chain: new client package | Tampering | SUS checkpoint, exact pin, provenance present |
| Unsigned or wrongly signed init image | Tampering | Exact `cosign verify` identity (issuer, repository `Outer-Pale/set-piece-project`, workflow path, ref) |

## Sources

### Primary (HIGH confidence)
- Run this session: `npm view` for `@platformatic/kafka` (2.15 to 2.20 dates), `testcontainers`, `@testcontainers/kafka`, `ajv`, `ajv-formats`, `@asyncapi/parser`, `@asyncapi/specs`, `@asyncapi/diff`, `json-schema-diff`; `gsd_run query package-legitimacy check`; `import('@platformatic/kafka')` on Node 26.14.0; `json-schema-diff` on 2020-12 and draft-07 inputs; `typebox/schema` `Compile` on a plain schema and on the official `cloudevents.json`; Ajv draft-07 on the same; `@asyncapi/parser` parse of a 3.1.0 document; quay.io tag API for `debezium/connect` (3.7, 3.7.1, 3.7.1.Final); Docker Hub tag API for `apache/kafka` (4.4.0) and `postgres` (18 tags exist); environment probes (`docker`, `psql`, `pnpm`, `copier`, `cosign`)
- Chassis code read at `/home/user/chassis` main (0.1.5, template v3): `chassis-db/src/{tx,change,pool,index}.ts`, `migrations/0001_idempotency.sql`, `migrate/run.ts`; `chassis-testing/src/{postgres,index}.ts`; `chassis-core/src/{define-service,declarations/schema,index}.ts`, `report/reporter.ts` (`ContextKind`), `lifecycle/state.ts`; `chassis-eslint-config/index.js`; root `package.json`, `vitest.config.ts`, `pnpm-workspace.yaml`, `.github/workflows/ci.yml`
- `@platformatic/kafka@2.20.0` tarball: `README.md`, `dist/clients/consumer/{types.d.ts,messages-stream.js,messages-stream.d.ts}`, `dist/protocol/records.d.ts`, `dist/network/connection.d.ts`
- `@testcontainers/kafka@12.2.2` tarball: `build/kafka-container.{js,d.ts}`
- Repository: `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` §4.2 (lines 248 to 439), §4.3, §4.10 (637 to 784), §4.11, §4.12 and §4.12b, §4.13, §4.14, §4.17, §6 step 7; `epics/E07-events-and-the-outbox/notes/spec.md` and `plan.md`; `epics/E03-prove-the-host/notes/spec.md` (K-3, line 204); `docs/adr/0025-event-contract.md`; Setpiece `platform/generate/{main,compose,pg,platform-services}.ts`, `pg/init.sql`, `pg/hba.d/services.conf`, `.github/workflows/{generate,services}.yml`, `scripts/db-secrets.mjs`; Phase 3 SUMMARY files 03-07, 03-16, 03-19, 03-20 and `HARRY-ACTIONS.md`; `.planning/config.json`

### Secondary (MEDIUM confidence)
- https://www.postgresql.org/docs/18/view-pg-replication-slots.html (`wal_status`, `invalidation_reason`, checkpoint wording)
- https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html (option names and defaults; `table.fields.additional.placement` syntax `column:header:alias`; `table.op.invalid.behavior` default `warn`; DELETE filtered)
- https://hub.docker.com/r/apache/kafka (`KAFKA_` env rule, "overriding any configuration disables all defaults", advertised listener for host access)
- https://raw.githubusercontent.com/cloudevents/spec/main/cloudevents/formats/cloudevents.json (fetched; draft-07)
- KIP-875 (cwiki.apache.org, via search result): DELETE offsets requires the connector to exist and be STOPPED

### Tertiary (LOW confidence)
- Web search results on Debezium DBZ-7142 (whitespace in `fields.additional.placement`) and on `idle_replication_slot_timeout` default; not opened in full
- Whether Debezium's Postgres connector implements the offset-reset hook (A4)

## Recommended Plan Shape

Numbering is the planner's. One PR per chassis plan (about 400 changed lines), squash-merged when CI is green, `jit:run` before each (or skipped with the reason). Setpiece plans commit on `claude/out-197-phase-4` (D-36). Chassis stays on 0.1.x: one release PR to **0.1.6** at the end of the chassis track (D-35).

| Wave | Chassis track (C) | Setpiece track (S) |
|------|-------------------|--------------------|
| 1 | **C1** `chassis-db` `0002_events.sql` (five tables, index, publication, `_cdc` grants, app-role revokes), `startTestPostgres` logical and `_cdc` option, global-table list, schema snapshot test (W-3, W-4, D-05, D-06). **C2** declarations additive `events` field in chassis-core, `platform/index.json` reader and P-13 refusal, vendored-schema note (G-9, T-2). **C3** SUS checkpoint, add `@platformatic/kafka@2.19.0` and the Kafka-import lint with fixture (D-08, C-12) | **S1** generator: `connect/<svc>.json` plus refusals, goldens for `sample` and a hyphenated fixture, vendored schema updated (G-1, G-2, W-10). Needs only the declarations shape from C2 |
| 2 | **C4** `chassis-db` extension seam, `trx.create`, per-transaction results, A-6 before-commit hook, `db.session` for locked connections, multi-event version decision (D-07, D-10, OQ-4, W-12) needs C1. **C5** `chassis-events` envelope (TypeBox), `ce_type`/`ce_dataschema` formats, CloudEvents unit test (W-14, W-10, W-11, D-12) | **S2** generator: `kafka/init.sh`, `secrets-init` `svc-<name>` passwords, `connect`/`kafka-init` secret extensions (G-4, G-5, G-6) |
| 3 | **C6** `events(...)` with `trx.publish/audit/command`, write-time checks, schema-before-commit, envelope from context, outbox assertion helper (W-5 to W-9, W-13, C-16) needs C4, C5. **C7** schema export (`contracts/<svc>/schemas`, `asyncapi.yaml`), `schemaGates` and the compat checker with red fixtures (S-1, S-2, S-3, S-5, D-14, D-15) needs C2 | **S3** generator: `<svc>-connector` entries with hardening, `platform/index.json`, label hashes (G-7, G-9). **S4** init image: connector scripts, stub-Connect tests, workflow build and sign, `build-local` line (G-8, D-21, D-22) |
| 4 | **C8** consumer 1: Kafka fixture, client wiring, delivery count, message context, offset after commit, inbox, handler publishes in the inbox transaction (C-1, C-8 count, C-10, C-13, C-14) needs C6. **C9** reusable workflow Pages job and export-diff steps, pinned for Setpiece by commit SHA (S-4, D-16) needs C7 | **S5** Actions chain job and clause tests for connector-level clauses plus heartbeat and slot recovery runbook script and doc (W-1, W-2, G-3, G-4 checks, R-1, R-2, R-3, D-04, D-31) needs S1 to S4 |
| 5 | **C10** consumer 2: sender and type checks, unknown types, schema check on receipt, event codes (C-4, C-5, C-6, C-7, D-25) needs C8 | |
| 6 | **C11** consumer 3: parking, retries with clock, reports, parked-count gauge, redrive CLI and lock, discard audit, start-up retry, parking-failure hold (C-2, C-3, C-11, D-26) needs C10 | |
| 7 | **C12** consumer 4: `outsideTransaction`, trace continuation, Kafka reported in `/readyz` without failing it, drain registration (C-9, C-15, D-27, D-28) needs C11. **C13** `conformance()` event checks with passing and broken fixtures (D-32) | |
| 8 | **C14** template v4 (`src/events/example.ts`, create/change/delete publish, test-only fault paths behind `testing.faults`), `template-check` with Kafka (T-1, D-29) needs C12, C13 | |
| 9 | **C15** release PR 0.1.6 (changesets, API reports, publish on merge; no tag) (D-33, D-35) | |
| 10 | | **S6** `sample` on v4 via `copier recopy`, catalog bump, regenerate and commit generated files and `contracts/sample/schemas`, `asyncapi.yaml`; the command-subscriber fixture service (T-1, D-29, D-30) needs C15, S3 |
| 11 | | **S7** host chain test files (one named test per clause), runbook wiring, checks written and linted in CI (D-31). **S8** call the Pages job by SHA, Setpiece schema publish, Harry's Pages action recorded |
| 12 | | **S9** host run on `harry-msi-server` and `04-EXIT-EVIDENCE.md`, `HARRY-ACTIONS.md` (tags, GHCR pull, Pages, base URL, retention) (D-37). **S10** ship: jit:run and the one PR for OUT-197 |

Notes for the planner:
- C1, C2, C3 and S1 do not depend on each other and can start together; S1 hand-copies the declarations schema field to the vendored schema in the same plan.
- A-6 turns on in C4 for any `Db` that registers `events(...)`; `sample` v3 has no `events(...)`, so it keeps passing until S6.
- Everything that needs Docker is proven by pushing and reading CI; write each container test to **fail, not skip**, without a runtime (Phase 3 rule, C0010 10.8).
- Each chassis plan updates `etc/*.api.md` and adds a patch changeset.

## Project Constraints (from CLAUDE.md)

- Node 22 for the repo's ADR scripts; services run Node 26 (`.node-version` is 26). `node scripts/adr-check.mjs` is the only required CI check and must pass before a PR; never edit `docs/chassis/adr-combined.md` (generated) or `docs/adr/` (locked) without Harry.
- Authority order: master ADRs, design checkpoint (rulings R-0 to R-16, punch list P-1 to P-15), scenarios, chassis ADRs; cite a file and section for every requirement or decision. Linear text and epic plans are indexes, never sources.
- ADR 0017 in the chassis set was removed on purpose (`KNOWN_GAPS`): do not reuse the number.
- Anything needing Docker runs on `harry-msi-server`; the cloud environment has no Docker daemon (confirmed: no `/var/run/docker.sock`).
- Planning is in `.planning/`, committed; GSD plans become Linear sub-issues of OUT-197. Scratch and review reports go in `.work/` (never committed).
- Commit and PR titles: CONTEXT D-36 uses `<type>(04): … (OUT-197)`; the CLAUDE.md `docs(<EPIC>)` rule is still awaiting Harry (Phase 2 D-16).
- Claude may squash-merge its own PRs once CI is green; run `jit:run` before a PR opens.
- Done means a check passed: each plan names the command it ran and what it printed.
- Surgical changes: do not refactor adjacent Phase 2 or 3 code except where D-10 (`trx.create`) and D-07 (the seam) force it.
- Treat design talk as work in progress; D-13 (schema base URL), D-19 (`cmd.*` retention), the Pages action and gate G3 are Harry's stops (D-37).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. Versions from the registries, packages installed and exercised on Node 26.14.0; the one unrun piece is the client against a real broker (A2).
- Architecture: MEDIUM. Chassis seams are read from code; the extension seam, multi-event versioning (OQ-4) and the serial consumer are recommendations; connector and Connect behaviour rests on the design checkpoint and K-3, which are Phase 1's evidence and not on this branch.
- Pitfalls: HIGH for those marked VERIFIED (no seek, Confluent-only Testcontainers module, `json-schema-diff` behaviour, default privileges, `if-present` test script), MEDIUM for A3, A4, A8 and A10.

**Research date:** 2026-12-01
**Valid until:** 2026-12-08 for `@platformatic/kafka` and Debezium tags (both move weekly); 2026-12-31 for the design findings.
