# Phase 4: Events through the outbox - Context

**Gathered:** 2026-12-01
**Status:** Ready for planning
**Linear:** [OUT-197](https://linear.app/outer-pale/issue/OUT-197) (parent issue; each GSD plan becomes a sub-issue of it)

<domain>
## Phase Boundary

`sample` writes a change and its event in one transaction; Debezium delivers it to Kafka with every `ce_*` header under a sender name the connector stamps; consumers absorb duplicates, drop forgeries, park a failing key alone and redrive it in order; committed schema revisions cannot be edited; a quiet database's slot keeps moving and an invalidated slot is recovered by a runbook with no event lost. Requirements EVT-01 to EVT-05. It covers design-checkpoint §6 step 7 and the E07 spec (E7-W-1 to W-14, E7-S-1 to S-5, E7-G-1 to G-10, E7-C-1 to C-16, E7-R-1 to R-3, E7-T-1, T-2). Phase 3 deferred two items here: C0023 A-6 (no commit without an event, Phase 3 D-15) and the data-migration helper (C0023 A-7, Phase 3 D-16). Both are in scope.

Not in this phase (E07 spec "Out of scope"): `trx.grant`, `permissions`, `authclaims.via` (P-5) and every OpenFGA part (Phase 5); the snapshot route and views, pruning of the outbox and inbox (after the skeleton); alert rules, the Collector's slot query and consumer-lag metric (Phase 6); wiring the init image's signing pin into `scripts/deploy` and `release.json` (Phase 7).

**Inferred, not discussed** (Harry, 1 Dec 2026): "all work according to GSD happens by inferring the result of earlier phases; assume it's fine and we can rectify later." Phases 1, 2 and 3 are assumed to pass their success criteria. Each decision names its source and what changes if an earlier phase turns out differently. This context was gathered in `--auto` mode: every gray area took the recommended option in one pass.

</domain>

<decisions>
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

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.** Authority order (`docs/process/overnight-project-instructions.md`): master ADRs, then the design checkpoint, then the scenarios, then the chassis ADRs.

### Phase scope
- `.planning/ROADMAP.md` "Phase 4" — goal, EVT-01 to EVT-05, success criteria, gate G3
- `.planning/REQUIREMENTS.md` — EVT-01 to EVT-05
- `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md` — S2 (E-3, E-4), S5 ("Debezium down", "A message keeps failing")

### Step 7 spec and plan (reference)
- `epics/E07-events-and-the-outbox/notes/spec.md` — requirements E7-W, S, G, C, R, T with tests; the 15-clause exit table; failure modes; traceability; OQ-1 to OQ-3 (answered here by D-13, D-19, D-05)
- `epics/E07-events-and-the-outbox/notes/plan.md` — issues C1 to C20b and S1 to S13 in dependency order (superseded as an issue list; reference only)
- `epics/E07-events-and-the-outbox/notes/reviews/` — spec and plan review rounds
- The E07 decision log D-005 to D-007 named in the ROADMAP is not in the repository ("kept in the project's run files", spec preamble; spec review r1 item 66). The OQ answers here are inferred from the spec's own proposals and the sources, not from that log.

### Design checkpoint (`epics/E01-design-the-service-chassis/notes/design-checkpoint.md`)
- §1.3 — rulings R-1 (prefix, event identities, schema URL), R-3, R-6, R-10, R-14
- §3.3, §3.4 — package split (`chassis-events`, `chassis-db` data-migration helper), template v4 files
- §4.2 — outbox table (with the 26 Nov errata), generated connector, heartbeat, sender stamp, ordering at bring-up, slot recovery, retrying and redrive, inbox and parking, consumer order, `outsideTransaction`
- §4.3 — slot constants, `<db>_cdc`, `pg_hba`
- §4.10 — generator table (`kafka/init.sh`, `connect/<svc>.json`, `platform/index.json`), init image, Kafka and Connect, `secrets-init`, connector repair
- §4.11 — testing the outbox; §4.12, §4.12b — `data` network, hardening; §4.13 — `@platformatic/kafka`; §4.14 — event identities, schema ownership, `<rev>`, who ships the DDL
- §4.17 — P-2, P-8, P-11, P-13
- §6 step 7 — "What" and "Done when"

### Master ADRs (locked)
- `docs/adr/0007-apache-kafka-for-events.md`, `docs/adr/0010-outbox-with-debezium.md`, `docs/adr/0025-event-contract.md`, `docs/adr/0016-opentelemetry.md` (traces across Kafka), `docs/adr/0026-testing-strategy.md`, `docs/adr/0027-release-and-versioning.md`, `docs/adr/0028-health-checks-and-graceful-shutdown.md`

### Chassis ADRs (Proposed; read with their "Superseded by" blocks; the checkpoint wins)
- `docs/chassis/adr/0011-messaging-broker.md` (per-key parking, retry schedule, command channel)
- `docs/chassis/adr/0012-outbox-inbox-and-envelope.md` (O-1 to O-5, N-1 to N-7, 12.1, S-1 to S-4)
- `docs/chassis/adr/0023-aggregates-and-views.md` (A-3, A-6, A-7)
- `docs/chassis/adr/0024-exception-tracking.md` (R-1, one report)

### Earlier phases (consumed, not rebuilt)
- `epics/E03-prove-the-host/notes/spec.md` — Phase 1's base stack, Kafka, Connect, K-3 to K-5
- `.planning/phases/02-a-person-reaches-a-chassis-service-through-the-edge/02-CONTEXT.md` — D-09, D-10, D-13 to D-16
- `.planning/phases/02-a-person-reaches-a-chassis-service-through-the-edge/02-04-SUMMARY.md`, `02-06-SUMMARY.md`, `02-08-SUMMARY.md`, `02-09-SUMMARY.md`, `02-11-SUMMARY.md`, `02-20-SUMMARY.md`, `02-30-SUMMARY.md` — declarations, log codes, generator and Compose labels, CI install, e2e
- `.planning/phases/03-tenant-scoped-data/03-CONTEXT.md` — D-01 to D-26 (D-15, D-16 hand A-6 and A-7 to this phase)
- `.planning/phases/03-tenant-scoped-data/03-01`, `03-05`, `03-07`, `03-08`, `03-09`, `03-12`, `03-15`, `03-16`, `03-17`, `03-18`, `03-19`, `03-20` `-SUMMARY.md` — chassis 0.1.5 interfaces, template v3, release path, Copier recopy
- `.planning/phases/03-tenant-scoped-data/HARRY-ACTIONS.md` — outstanding tags and the `include_dir hba.d` note

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `chassis:packages/chassis-events` — published as a placeholder at 0.1.x (`src/index.ts` exports a name only); Phase 4 fills it.
- `chassis:packages/chassis-db/src/tx.ts` (`makeTx`, `TrxExtras`, `TxContext`), `change.ts` (`runChange`, `runDelete`, `ChangeResult`), `aggregate.ts` (`defineAggregate`) — the seam for D-07, D-10, D-11.
- `chassis:packages/chassis-db/migrations/0001_idempotency.sql` and `src/migrate/` — the chassis track D-05 adds `0002_events.sql` to.
- `chassis:packages/chassis-core/src/report/reporter.ts` — `ContextKind` already includes `"message"`; exception reports for parking (D-26).
- `chassis:packages/chassis-core/src/declarations/schema.ts` and `schema/declarations.v1.json` — additive event fields; Setpiece's vendored copy in `platform/generate/schema/`.
- `chassis:packages/chassis-testing` — `startTestPostgres`, `conformance()`, `migrationGates` (the model for `schemaGates`, D-15).
- `chassis:packages/chassis-eslint-config` — the no-raw-db rule (03-03) is the model for the Kafka import rule (D-08).
- `chassis:template/` — v3; v4 adds `src/events/example.ts`. `.github/scripts/scratch-workspace.sh` holds the template catalog.
- Setpiece `platform/generate/` (`compose.ts`, `pg.ts`, `platform-services.ts`, `inputs.ts`, `main.ts`), `scripts/db-secrets.mjs`, `scripts/data-check`, `platform/e2e/`.

### Established Patterns
- Golden files plus `--check` for every generated file; `docker compose config` in CI.
- Gates proven red on a broken fixture for the named reason.
- API reports (`etc/*.api.md`) and changesets with each package change; patch releases on 0.1.x.
- Host check scripts written and linted in CI, run on the host in the last plans, with an EXIT trap undoing test rows.
- Every requirement cites a file and section; a punch-list item applies only in the step it names.

### Integration Points
- Phase 1's `compose.base.yaml`, `kafka-init`, `kafka/start.sh`, Connect worker, `scripts/up`, `scripts/compose`, `scripts/secrets-init` (not in this branch yet; D-01).
- `compose.services.yaml` gains `<svc>-connector` and the `connect`/`kafka-init` secret extensions; `pg/init.sql` already creates `<db>_cdc`.
- `services/sample` (template v3, chassis 0.1.5) moves to v4; `contracts/sample/` gains `schemas/` and `asyncapi.yaml`.
- `.github/workflows/services.yml` still resolves `release.yml@v0.1.3`, which does not exist (03-20); D-15 and D-16 avoid depending on tags.

</code_context>

<specifics>
## Specific Ideas

- Harry, 1 Dec 2026: "all work according to GSD happens by inferring the result of earlier phases; assume it's fine and we can rectify later."
- The exit criterion is §6 step 7 "Done when", word for word (E07 spec §1), proven clause by clause as the E07 spec's table assigns (chain on Compose, except clauses 8 and 15 in CI).
- Each clause's test injects its failure on purpose (a crash, a forged record, an invalidated slot), so the test can fail (E07 spec "How this spec was made deeper").

</specifics>

<deferred>
## Deferred Ideas

- `trx.grant`, `permissions`, P-5 (`authclaims.via`), the owned-types content of `platform/index.json`: Phase 5.
- Alert rules for consumer lag, slot lag and parked keys; the Collector's slot query; `svc-collector`: Phase 6.
- Wiring `IMAGE_INIT`'s signature pin into `scripts/deploy` and `release.json`; P-14 (`--remove-orphans`, deleting connectors not generated): Phase 7.
- Outbox and inbox pruning (7 days; N-2), the snapshot route, views: after the skeleton.
- A runner CLI for data migrations (D-11): when the first real backfill needs one.
- If Phase 1's Kafka, Connect or K-3 shape differs: reconcile in the plans that touch them (D-01).

</deferred>

---

*Phase: 04-events-through-the-outbox*
*Context gathered: 2026-12-01*
