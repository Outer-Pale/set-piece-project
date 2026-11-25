# E01 · Design checkpoint · Review log

Companion to `design-checkpoint.md` and `checkpoint-scenarios.md`.

**Critical** means one of these:

- a contradiction between accepted decisions
- a scenario that cannot complete
- a requirement with no home
- a choice that would be expensive to reverse after the first build

Anything else is major or minor. The loop stops after a round with no critical finding left open. A critical finding counts as closed when the design settles it, or when it becomes a named ruling for Harry with a recommendation and a build step it blocks.

---

## Round 0 · Drafting pass and external evidence (24 Nov 2026)

### Evidence that does not depend on the reviewer

| Check | Result |
|---|---|
| `node scripts/adr-check.mjs` | 24 records pass the format check |
| `node scripts/adr-trace.mjs` | All 291 requirements trace to a record. 144 name no check. It reads chassis records only, so it cannot see master overrides |
| `node scripts/adr-build.mjs --check` | The combined file matches the records |
| Vendor facts, from primary sources (vendor docs, GitHub releases, Docker Hub, npm registry) | See the table below |

| Item | Finding | Source |
|---|---|---|
| Kong open source | The line ends at 3.9.x. 3.9.5 was released 19 Nov 2026, and `kong:3.9` was updated 20 Nov. No 3.10+ open-source release. "Free mode" was removed in Enterprise 3.10. Unlicensed Enterprise 3.15+ has a read-only admin API | github.com/Kong/kong/releases; hub.docker.com library/kong; developer.konghq.com/gateway/changelog |
| Kong external auth | Not in open source. `request-callout` is Enterprise. Open source has `pre-function` (sandboxed Lua; `resty.http` must be listed in `untrusted_lua_sandbox_requires`) | Kong plugin sources and docs |
| Kong health checks | Active and passive upstream checks are documented with no tier restriction | developer.konghq.com health checks page |
| Debezium outbox router | Additional columns can be placed as headers (`column:header:alias`). There is no topic allowlist. Expected columns are id, aggregatetype, aggregateid, type, payload. The key is aggregateid. `plugin.name` defaults to `decoderbufs`. `publication.autocreate.mode` defaults to `all_tables`, which needs superuser. One connector per database; one Connect worker runs many | debezium.io reference, stable (3.7) |
| OpenFGA | A preshared key gives full access, with no scopes. Access control is experimental, needs OIDC and is "not recommended for production use" | openfga.dev configuration and access-control docs; source |
| Kafka | `apache/kafka` 4.4 runs combined KRaft mode. SCRAM is seeded at format time. `StandardAuthorizer` handles ACLs. Default heap 1 GiB | Docker Hub; Kafka docs |
| Kafka clients | `@platformatic/kafka` 2.19 is tested on Node 26. `@confluentinc/kafka-javascript` has no Node 26 prebuilds | npm registry; GitHub CI |
| DBOS | 5.7. LISTEN by default; falls back to polling behind a transaction pooler | npm; docs.dbos.dev |
| Keycloak | The `organization` claim is keyed by alias. The id is added only with "Add organization id" on the mapper. `at+jwt` is a per-client option since 26.2 | keycloak.org server admin guide; release notes |

### Findings

| Id | Severity | Finding | Outcome |
|---|---|---|---|
| D-1 | **Critical** | The ten-plus flagged chassis records still describe Kubernetes, NATS, the polling relay and the registry. An agent building from them builds the wrong thing | Settled: design 4.1 (a "Superseded by" block on each, step 0) |
| G-1 | **Critical** | Kong's open-source edition is frozen at 3.9.x and has no forward-auth plugin. M0006's premises do not hold as written | **Ruling R-0 for Harry.** Recommended: Kong 3.9.x plus `pre-function` Lua, with a revisit trigger. Blocks step 1 |
| E-1 | **Critical** | The outbox table in C0012 does not fit Debezium's router: one JSON headers column, no `aggregateid`, `type` or `payload` | Settled: design 4.2 (new table) |
| E-2 | **Critical** | A connector created without a snapshot loses rows written before it existed | Settled: 4.2 (connector created before the service; `snapshot.mode=initial`) |
| E-3 | **Critical** | With Debezium the broker sees one producer, so M0007's "stop one service publishing under another's name" has no mechanism | Settled: 4.2 (chassis sets topic; per-connector principal and ACLs) |
| E-4 | **Critical** | `ce_source` is written by the sender, and the permissions service decides outbox grants by sender (W-3). That is spoofable | Settled: 4.14 (connector drops and re-inserts `ce_source`) |
| N-1 | **Critical** | Kafka Connect's REST API is open and resolves secret files. Any service that can reach it can publish as any service | Settled: 4.13 (Connect on `data` only, REST on localhost) |
| A-1 | **Critical** | Read-only OpenFGA for services (W-6) has no mechanism on Compose, and a preshared key is full access | **Ruling R-8 (OUT-5).** Recommended: OpenFGA on the `authz` network, reached through Kong's read-only route. Does not change `chassis-authz`'s interface |
| R1-M6 | **Critical** | `augur` is baked into table names, settings, headers and markers that go into every database and event | **Ruling R-1.** Blocks step 3 |
| U-1 | **Critical** | C0021 21.3 and 21.4, and C0022 22.1 and 22.2, have no ruling, yet the chassis's context, token source and database API depend on them | **Rulings R-2 to R-5,** with recommendations |
| X4 | Major | The idempotency store keeps error responses inside a transaction that rolls back | Settled: 4.5 |
| X9, R-6 | Major | Readiness that fails on every dependency makes the one-host platform flap | Ruling R-6 (recommended) |
| X10 | Major | A 30 s request against a 20 s drain | Ruling R-7 (recommended) |
| E-5 | Major | "Fall back to the outbox if the call fails" cannot be decided inside the transaction | Settled: S2 (command always written) |
| A-2 | Major | A revoke's provisional version can block a later grant at the same version | **Sent to OUT-5.** Safe direction; reconciliation repairs it |
| N-2 | Major | `/authorize` must accept only Kong | Settled: S1 and 4.13 |
| J-1 | Major | Jobs would run on every instance | Settled: 4.8 |
| B-1 | Major | `fga-init` and `permissions` start-order coupling | Settled: S7 |
| B-2 | Minor | Live secret rotation does not work with bind-mounted files | Settled: S7 (restart instead; deviation from C0014 X-3) |
| T-1 | Major | Debezium in every service's tests | Settled: 4.11 |
| H-1, S-1, D-3 | Minor | Token life against timeouts; breaker numbers; no pooler | Settled in place |

**Round 0 leaves no critical finding open in the design itself.** Four critical findings are now rulings for Harry: G-1/R-0, A-1/R-8, R-1, and U-1/R-2 to R-5. Each has a recommendation and the build step it blocks.

---

## Round 1 · Three independent reviewers (24 Nov 2026)

Each reviewer read the raw records and version 1 of the design. None saw round 0's findings.

| Reviewer | Lens | Critical | Major | Minor |
|---|---|---|---|---|
| Design (`egm-design`) | Soundness, contradictions, trust boundaries | 1 | 4 | 3 |
| Implementation readiness (`egm-implementation-readiness`) | Can an agent build each step without inventing design? | 2 | 9 | 4 |
| Simplicity (`egm-zoom-out`) | Weight beyond what the skeleton needs | 1 | 5 | 5 |

After de-duplication there are **two distinct critical findings**.

| Id | Severity | Finding | Raised by | Outcome in version 2 |
|---|---|---|---|---|
| R1-1 | **Critical** | Connectors were created before the migration that creates their table and publication. `connect-init` through `compose exec` could not be ordered by `depends_on`. A clean bring-up never publishes | All three | **Settled.** Per service: migrate, then a one-shot connector container that waits for `RUNNING`, then the service, all generated into `compose.services.yaml` (design 4.2, S7) |
| R1-2 | **Critical** | The read-only OpenFGA route through Kong went against M0022 ("checks go straight … no extra hop"). It was either reachable from the internet or blocked by `edge-auth`, and it put Kong on every check's start-up path | Design, readiness, zoom-out | **Settled.** Recommendation R-8 changed to a stated interim (C): direct checks as M0022 requires, the key as a secret file, and lint forbidding writes. W-6 stays open in OUT-5. The Kong route and the `authz` network are removed |
| R1-3 | Major | The outbox lost its commit-order column. A re-snapshot could reorder commands and audit records. Re-creating a connector under the same name skips the snapshot | Design | Settled: `seq` restored; the snapshot reads `order by seq`; the recovery steps are stop, delete offsets, restart (4.2) |
| R1-4 | Major | A retried revoke ran before the idempotency check, and could store a later version than the real change | Design | Settled: a short idempotency read happens before any call outside the transaction. The revoke's key comes from the request key, and its version is `If-Match` + 1 (4.5) |
| R1-5 | Major | The idempotency key was not scoped, so another caller's response could be replayed, across tenants later | Design | Settled: the key is (tenant, caller, client, route, key) (4.5) |
| R1-6 | Major | Connector config incomplete: topic replacement, publication name, slot name, `ce_type` | Readiness, design | Settled: full generated connector in 4.2 |
| R1-7 | Major | One refused row (a broker ACL refusal) would stop a service's whole stream | Readiness | Settled by removing the cause: only `connect` produces, and namespace is checked by the consumer, which drops and alerts |
| R1-8 | Major | `chassis_parked` was keyed by a `seq` that no longer existed | Readiness | Settled: keyed by topic, partition and offset (4.2) |
| R1-9 | Major | Build steps depended on later packages; S1 "end to end" was in step 5 | Readiness | Settled: the template grows per step; idempotency moves to step 6; step 5 is S1's identity half (section 6) |
| R1-10 | Major | Idempotency table undefined; `lock_timeout` unset | Readiness, zoom-out | Settled and simplified: DDL given; 100 ms lock timeout gives 409; only 2xx stored (4.5) |
| R1-11 | Major | Kong to `edge-auth` contract unspecified | Readiness | Settled (4.6). The shared secret is dropped as unnecessary |
| R1-12 | Major | No way to deliver the OpenFGA store id and model id | Readiness | Settled: `fga.env`, a non-secret override (M0013) |
| R1-13 | Major | No admin principal to bootstrap Kafka SCRAM | Readiness | Settled: `admin` and `connect` seeded at format; `kafka-init` does the rest (4.10) |
| R1-14 | Major | A principal per connector, client overrides and per-service write ACLs were more than needed | Zoom-out | Simplified: one producer principal, read-only service principals, a consumer-side sender check |
| R1-15 | Major | Onward tokens and S4 not needed in the skeleton | Zoom-out | Accepted: moved after the skeleton; R-4 no longer blocks |
| R1-16 | Major | Jobs, pruning, `actsFor` and S3 not needed in the skeleton | Zoom-out | Accepted, with a note that pruning must land before the first production use. R-2 no longer blocks |
| R1-17 | Minor | Refusal-audit count cannot reach Kafka | Design | New ruling R-12 (first refusal per minute recorded; repeats counted in a metric) |
| R1-18 | Minor | Kong timeout equal to the service's; health check in distroless; header names; constant columns; hand-written base Compose; CI with two homes; count of flagged records; section order; TLS source | Several | All fixed in version 2 |

**Round 1 leaves no critical finding open in the design.** Version 2 goes to round 2.

---

## Round 2 · Two fresh reviewers on version 2 (24 Nov 2026)

Neither reviewer saw this log.

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Design and trust (`egm-design`) | 4 | 6 | 4 |
| Build readiness (`egm-implementation-readiness`) | 0 | 9 | 4 |

| Id | Severity | Finding | Outcome in version 3 |
|---|---|---|---|
| R2-D1 | **Critical** | `edge-auth` and Keycloak shared no network, so the JWKS fetch failed and S1 could not complete. otel-lgtm was on no network | **Settled:** Keycloak and otel-lgtm are on `services`. Internal JWKS URL, public issuer (4.12) |
| R2-D2 | **Critical** | Secret files, SCRAM seeds and `fga.env` were written by containers but needed before Compose creates containers. A clean `up` failed. R-5 implied secrets built in CI | **Settled:** `scripts/secrets-init` on the host, then `fga-init` through `compose run`, then `up`, all inside `scripts/up` (4.10). R-5 reworded |
| R2-D3 | **Critical** | The `topic` column is free text and one producer principal can write anywhere, including Connect's own config and offset topics, so a service could inject a connector or move another's offsets | **Settled in two layers:** a `Filter` with a `TopicNameMatches` predicate per connector allows only that service's namespace; the connector producer principal `connect-producer` can write only `ev.`, `audit.` and `cmd.`; auto-creation of topics is off (4.2) |
| R2-D4 | **Critical** | On public routes the client's Keycloak token passed through to the service, against M0012, which also undid the reason `/v1/authorize` needs no secret | **Settled:** the `pre-function` always removes `Authorization` and `Cookie` (4.6) |
| R2-D6 | Major | No heartbeat, so a quiet database's slot holds WAL until it is invalidated | Settled: `chassis_heartbeat` plus `heartbeat.action.query`; non-outbox records are filtered (4.2) |
| R2-D7 | Major | Recovery reused an invalidated slot; pruning could delete undelivered rows | Settled: drop the slot in the runbook; prune only with a live slot and a fresh heartbeat (4.2) |
| R2-D8 | Major | Parked messages took an inbox row, so redrive would skip them | Settled: an inbox row is written only when the handler succeeds (4.2) |
| R2-D9 | Major | R-10 kept only `audit.*`; the trail is built from all events | Settled: R-10 now covers `ev.*` too |
| R2-D10 | Major | No home for the type-ownership and sender lists; no stdout collection; no source for the connector alert | Settled: `platform/index.json`; Collector `filelog`; `sqlquery` on `pg_replication_slots` (4.10) |
| R2-R2 | Major | Postgres privileges insufficient (`CONNECT`, `USAGE`, default privileges, publication ownership); static grant SQL; hyphenated names | Settled: `pg-init` SQL, `format()` grant, name rule (4.2, 4.3) |
| R2-R3 | Major | No delivery rule for the chassis's own migrations | Settled: a separate tracking table, run first, both checked by readiness (4.3) |
| R2-R4, R2-R5 | Major | Converters missing; Connect worker config, config provider and SASL prefixes unstated | Settled (4.2, 4.10) |
| R2-R6 | Major | Kafka bootstrap did not fit the image | Settled: overridden command and the full settings list (4.10) |
| R2-R8 | Major | Done-when tests still depended on later steps | Settled: steps 1, 3, 6, 7 and 9 reworded (section 6) |
| R2-R9 | Major | Idempotency: `lock_timeout` left on, unique-violation race, headers not stored, 2xx-only departs from C0009 R-3, missing-key 400, revoke key derivation | Settled (4.5); new ruling R-13 |
| Others | Minor | Exec-form health check; health routes exempt; route template value; `untrusted_lua=on`; Keycloak audience, organisation scope and `client_id` mappers; Kafka `ANONYMOUS` super user and replication factors; `openfga-migrate`; file-name drift; `COMPOSE_FILE`; the actor's `client_id` (new ruling R-14); S1 still minting onward tokens | All fixed |

**Round 2 leaves no critical finding open in the design.** Version 3 goes to round 3.

---

## Round 3 · Two fresh reviewers on version 3 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Design and trust | 3 | 9 | 5 |
| Build readiness | 3 | 8 | 9 |

**Boundary used from this round on.** Exact product configuration, meaning every Kafka, Connect, Kong or Compose key, is what step 1 produces, commits and proves. A missing configuration key is **critical** only if it hides a design decision, for example where a secret lives or what an exposed port allows. Otherwise it is major, and step 1's tests catch it.

| Id | Severity | Finding | Raised by | Outcome in version 4 |
|---|---|---|---|---|
| R3-1 | **Critical** | Kafka's PLAINTEXT controller listener bound to every interface, with `ANONYMOUS` as a super user. A service could create ACLs and publish as another service, defeating M0007 and W-3 | Both (one rated it major) | **Settled:** `CONTROLLER://127.0.0.1:9093`, quorum on localhost; K-5 asserts 9093 is unreachable from `services` |
| R3-2 | **Critical** | Compose checks `env_file` when it loads the project, so a missing `fga.env` broke every command on a clean checkout | Both | **Settled:** `required: false`; `secrets-init` writes an empty file; step 2 of `scripts/up` uses the base file only |
| R3-3 | **Critical** | One-shot containers were not safe to repeat. `pg-init` failed on a second run, and `fga-init` made a new, empty store on every deploy, losing every permission | Both | **Settled:** `pg-init` with `\gexec` and `alter role … password`; `fga-init` finds the store by name, writes a model only when it changed, and runs under a profile. Step 1 runs `scripts/up` twice |
| R3-4 | **Critical** | Step 1's `scripts/up` needed files that only steps 5 and 8 create | Readiness | **Settled:** `scripts/up` includes those files only once they exist |
| R3-5 | Major (reclassified) | Kafka configuration incomplete: format arguments, inter-broker SASL, protocol map. Passwords in the command line | Readiness | Passwords are read at run time by a start script (a design point, M0013). The full configuration is step 1's output, under the boundary above |
| R3-6 | Major | Connector used `<svc>` for the database, user and slot, which breaks `edge-auth` | Both | Settled: `<db>` everywhere except topics |
| R3-7 | Major | `ce_authclaims` not placed as a header | Both | Settled |
| R3-8 | Major | The stored response did not exist before commit when S2 calls after commit | Readiness | Settled: response built inside `db.tx`; `trx.afterCommit` |
| R3-9 | Major | Base containers need per-service secrets that only the generator knows | Readiness | Settled: `compose.services.yaml` extends `connect` and `pg-init` |
| R3-10 | Major | Trailing newlines and special characters in secrets | Readiness | Settled: alphanumeric, no newline |
| R3-11 | Major | Kong's `pre-function` would break Keycloak's sign-in | Design | Settled: no `pre-function` on Keycloak routes |
| R3-12 | Major | Rollback runs an older migrate image against a newer schema | Design | Settled: migrate accepts a database that is ahead; step 9 proves a rollback |
| R3-13 | Major | Public routes conflict with M0012 | Design | Settled: no public service routes in the skeleton; `public: true` waits for a master amendment |
| R3-14 | Major | Failed Connect tasks are never restarted | Design | Settled: the connector container restarts failed tasks, with a timeout |
| R3-15 | Major | Connect's client override policy lets a connector switch principal | Design | Settled: `None` |
| R3-16 | Major | Scenario S2 contradicted 4.2 on consumer order and principal | Both | Settled |
| Others | Minor | 23505 needs a new transaction and a hash check; publication should publish inserts and updates only; revoke `_app` on migration tables; monitoring role; redrive advisory lock; `Filter` is silent; recovery uses `stop`; wait for the task; `--wait` and one-shots; Kong timeouts on Services; Collector `user: 0`; `platform/index.json` in the generator table; step 0 rulings up to R-14 | Both | All fixed |

**Round 3 leaves no critical finding open in the design.** Version 4 goes to round 4.

---

## Round 4 · Two fresh reviewers on version 4 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Design and trust | 2 | 6 | 2 |
| Build readiness | 4 | 6 | 0 |

Two of round 4's critical findings (R4-1, R4-2) were **introduced by a round 3 fix**: the revoke on the migration tracking tables.

| Id | Severity | Finding | Outcome in version 5 |
|---|---|---|---|
| R4-1 | **Critical** | Revoking everything on the tracking tables from `<db>_app` made `/readyz` fail for ever | **Settled:** revoke writes only, and keep `select` |
| R4-2 | **Critical** | That revoke named `pgmigrations` before node-pg-migrate had created it, so the first migration failed on a clean database | **Settled:** `chassis migrate` creates both tracking tables first, and revokes after both tracks |
| R4-3 | **Critical** | Run base-only, `pg-init` would have to run the per-service SQL without the per-service secrets | **Settled:** a base `pg-init` (Keycloak, OpenFGA, monitor) and a generated `pg-init-services` |
| R4-4 | **Critical** | `edge-auth`'s authorize, JWKS and service-token routes cannot carry an internal token, and no route kind allowed them | **Settled:** `auth: 'none-internal'`, allowed only in `edge-auth` and never routed by Kong. Route facts come from `clients.json`, not the request body |
| R4-5 | **Critical** | Migrate containers, built from service images, sat on `data` and could rewrite their connector through Connect's REST API, which defeats the `ce_source` stamp | **Settled:** `data` holds only Postgres, Kafka, Connect, the connector containers and `kafka-init`. Connector containers run a pinned platform image. K-6 tests from a migrate container and from Keycloak |
| R4-6 | **Critical** | The tenant id was Keycloak's run-time organisation UUID. Rebuilding Keycloak would orphan every row, and the cost of fixing it later is very high | **Settled:** a platform-owned tenant id in `deploy/tenants.yaml`, set by `keycloak-init` as an organisation attribute, checked by `edge-auth` |
| Majors | Major | Grafana open to services, and how Harry reaches it; `pg_hba` allowing a physical backup with a `_cdc` password; failed connector tasks after an outage; images by digest; disk alert source; Keycloak routes not scoped; step 3 not on Compose; key format; route facts in `clients.json`; scenario drift; predicate name; an empty `cmd` alternative | All settled (4.3, 4.6, 4.10, 4.12, section 6, scenarios) |

**Round 4 leaves no critical finding open in the design.** Version 5 goes to round 5.

---

## Round 5 · Two fresh reviewers on version 5 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Design and trust (read all 29 master records) | 4 | 11 | 0 |
| Build readiness | 5 | 9 | 0 |

**What kind of findings these are.** Two of the design reviewer's criticals (R5-1, R5-3) are real design errors, and R5-1 was introduced by a round 4 fix. The readiness reviewer's five are **build-orchestration gaps**: steps whose start-up wiring was unstated, where the builder would have had to invent it. They are cheap to settle, and all are settled below.

| Id | Severity | Finding | Outcome in version 6 |
|---|---|---|---|
| R5-1 | **Critical** | The Collector ran as root with the host root mounted and took input from every service, so it was effectively root on the host (Docker socket, secrets, signing key) | **Settled:** an OTLP Collector with no host mounts, and a host Collector on `ops` with only the log directory, `/proc`, `/sys` and a probe directory, and no socket. K-6 tests it |
| R5-2 | **Critical** | In `permissions`, a grant and a revoke could interleave and a late grant could undo a revoke, against M0022 | **Settled:** a per-relationship session advisory lock across compare, write and store (4.5b). Step 8 tests the race |
| R5-3 | **Critical** | Person ids are Keycloak's user UUIDs and end up in tuples and permanent events. The design wrongly claimed nothing changes when Keycloak is rebuilt | **Ruling R-15 for Harry.** Recommended: accept Keycloak's ids, and rebuild Keycloak only by restoring it with its users. The false sentence is corrected. Must be ruled before step 8 |
| R5-4 | **Critical** | M0018's measurement "at the gateway" and M0016's trace "through the gateway" had no home | **Settled:** Kong's `prometheus` and `opentelemetry` plugins; matrix rows 40 and 41 |
| R5-R1 | **Critical** | `kafka-init` cannot use a curl image | **Settled:** the `apache/kafka` image and its admin tools |
| R5-R2 | **Critical** | Step 1 tested generator output | **Settled:** moved to step 7 |
| R5-R3 | **Critical** | `edge-auth` had no tenant list in step 5 | **Settled:** `deploy/tenants.yaml` mounted into `edge-auth`; array claim shape |
| R5-R4 | **Critical** | `pg_hba` and slot settings had no home, and any per-service override of Postgres would recreate it on every run | **Settled:** base `pg_hba` with `include_dir`, generated `hba.d`, `pg_reload_conf()`, fixed slot constants, and nothing in the services file overrides a container started in step 2 |
| R5-R5 | **Critical** | `${IMAGE_*}` had no local source before step 9 | **Settled:** `scripts/build-local`, `${…:?}`, the naming rule; `release.json` becomes a CI artefact |
| Majors | Major | Stale "extends `pg-init`"; Kong and the Collector not reloading changed config; `compose.dev.yaml` placement; generator emitting containers early; `pgmigrations` shape; published-port wording; Connect worker passwords; a Kafka principal for consumer lag; Keycloak test users; Keycloak reachable from services; base images by tag; secrets for off-the-shelf products; `trx.grant` and declared targets; restart policy after a reboot; `CONNECT` on base databases; Keycloak client registration routed | All settled in 4.3, 4.4, 4.6, 4.10 and 4.12, or folded into step 1's proof (K-6) |

**Round 5 leaves no critical finding open in the design.** R-15 is a ruling for Harry, with a recommendation and the step it blocks. Version 6 goes to round 6.

---

## Round 6 · Two fresh reviewers on version 6 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Design and trust (all master records, ten chassis records) | 2 | 11 | 5 |
| Build readiness | 4 | 8 | 0 |

The design reviewer confirmed that S1, S2, S5 and S7 now complete. It found no contradiction with a master record, and no master requirement without a home, apart from the outbox-depth metric. It also found no wrong recommendation among the rulings.

| Id | Severity | Finding | Outcome in version 7 |
|---|---|---|---|
| R6-1 | **Critical** | A service image running as root keeps `NET_RAW`, can ARP-spoof the bridge, and can read Keycloak and service tokens in transit | **Settled:** the generator writes `cap_drop: [ALL]`, `no-new-privileges`, a non-root user, a read-only root, and memory and pids limits. `idp` and `data` are internal networks. K-6 checks that no raw socket can be opened (4.12b) |
| R6-2 | **Critical** | A revoke's version came from the client's `If-Match`, so one request could block every later re-share | **Settled:** a short read of the stored version, 428 or 412 before any call, and the version is stored + 1 (4.5) |
| R6-R1 | **Critical** | Step 7 tested `trx.grant`, which step 8 builds | **Settled:** moved to step 8 |
| R6-R2 | **Critical** | How parked keys are retried and redriven was not stated | **Settled:** C0011's schedule, run by the consumer's own timer; redrive by CLI through `compose exec` only (4.2) |
| R6-R3 | **Critical** | No step generated `edge-auth/clients.json` | **Settled:** its route part in step 5, its `calls` part in step 8 |
| R6-R4 | **Critical** | Step 1 tested OpenFGA store reuse before `fga-init` exists | **Settled:** moved to step 8 |
| Majors | Major | Advisory locks are re-entrant within one session; the permissions outbox handler would call OpenFGA inside a transaction; outbox depth; Kong rate limits; Connect tasks failing while Kafka is down; the actor on direct grant calls; event identity formats; resource limits; secret file modes; `public` and `service` in the authorize body; how redrive is invoked; whether `edge-auth` has a database; stale single-Collector text; Keycloak settings listed in two places; who owns the chassis DDL; the refusal window; conformance before step 9; `permissions` in `calls`; `compose.dev.yaml` in `scripts/up` | All settled in 4.2, 4.5, 4.5b, 4.6, 4.10, 4.12b, 4.16, section 6 and the scenarios |
| Minors | Minor | Diagram network for Keycloak; "plain `docker compose up`"; `hba.d` missing from the generator table; Grafana admin secret; rule-file format | All fixed |

**Round 6 leaves no critical finding open in the design.** Version 7 goes to round 7.

---

## Round 7 · Two fresh reviewers on version 7 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Design and trust (all master records, 12 chassis records) | 1 | 7 | 3 |
| Build readiness | 1 | 6 | 8 |

The design reviewer found that S1, S2 and S5 complete, and S7 completes apart from R7-1. It found no contradiction with a master record. The readiness reviewer found that steps 1 to 6, 8 and 9 have everything they need.

| Id | Severity | Finding | Outcome in version 8 |
|---|---|---|---|
| R7-1 | **Critical** | `scripts/up` loaded `compose.dev.yaml` whenever it existed, so a deploy would run mounted, unsigned source (against M0027). **Introduced by a round 6 fix.** | **Settled:** loaded only with `--dev`; `scripts/deploy` refuses it; from step 5 the file holds overrides only, checked in CI |
| R7-2 | **Critical** | The schema base URL in every event's permanent `ce_dataschema` was said to be decided, but was not | **Folded into ruling R-1,** with a recommendation (`https://outer-pale.github.io/schemas`, published from contract packages by the reusable workflow). It blocks step 7 |
| Majors | Major | Kong rate limit runs after the `edge-auth` call; a lock connection returned still locked, and a version that could go backwards; the permissions event missing on the outbox path, and its numbering; grants on an aggregate other than the one changed; incomplete identity formats (command, audit, subject, service actor); the host Collector cannot list Docker's log directory without root; capabilities left on off-the-shelf containers; a parked record re-parked in a loop; stale `.env`; no crash-loop guard on records; OpenFGA cannot read a secret from a file; which engine evaluates alert rules | All settled (4.2, 4.5, 4.5b, 4.6, 4.10, 4.12b, 4.15) |
| Minors | Minor | The connector should wait for `kafka-init`; Lua sandbox; client addresses behind Docker; stale text about secrets, `pg-init` and `release.json`; the diagram linking `edge-auth` to Postgres; rollback missing from step 9; where K-4's attribute comes from; distroless image and declarations export not assigned to a step; section numbering | All fixed |

**Round 7 leaves no critical finding open in the design.** Version 8 goes to round 8.

---

## Round 8 · Two fresh reviewers on version 8 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Design and trust | 2 | 5 | 0 |
| Build readiness | 1 | 8 | 0 |

The design reviewer found that S1, S2, S5 and S7 complete. It found no master requirement without a home, and confirmed that the Kong plugin order, the same-aggregate rule and parking idempotence hold. The readiness reviewer found every step clean apart from the items below.

| Id | Severity | Finding | Outcome in version 9 |
|---|---|---|---|
| R8-1 | **Critical** | The delivery-count guard sat inside the record's own transaction, so a crash rolled the count back and the record looped for ever. **A flaw in a round 7 fix.** | **Settled:** `chassis_delivery` is defined, incremented in its own committed transaction before any attempt, and deleted with the inbox or parked row. On a failed park the consumer pauses and seeks back. Step 7 tests a process-killing record |
| R8-2 | **Critical** | The host Collector's `CAP_DAC_READ_SEARCH` re-enables `open_by_handle_at` ("Shocker"), so it could read the whole host disk. **Introduced by a round 7 fix.** | **Settled by removing host-file reading altogether:** Docker's `fluentd` log driver (non-blocking, with dual logging) sends to the OTel Collector on host loopback. A non-root host-metrics Collector with no capabilities reads only `/proc`, `/sys` and a probe directory |
| R8-3 | **Critical** | The recommended schema URL could not be served: Pages sites are per repository, a shared repo needs a cross-repo credential, artifact deploys overwrite each other, and the address is tied to the org name | **Ruling R-1 corrected:** each repository publishes its own schemas to its own Pages site, behind a domain Harry owns. CI refuses to change a published file. Consumers never fetch the URL. Fallback if there is no domain: the org's github.io path, with that tie stated |
| Majors | Major | Stale `pre-function` text in R-0, the diagram, K-1 and S1; images before step 9 outside dev; the relationship version store when no row exists; OpenFGA refusing repeat writes; the idempotency table missing headers; the redrive lock and exec command; `fga-init`'s image; R-1's blank lines breaking the table; HEALTHCHECK wording; `platform/index.json` before step 7; a lost lock letting an older OpenFGA write land last; the revoke aggregate check; `--dev` images leaking into production; `audit` as an aggregate name; passing the token through `kong.ctx.shared` | All settled (4.2, 4.5, 4.5b, 4.6, 4.10, 4.15, R-1, section 6, the scenarios) |

**Round 8 leaves no critical finding open in the design.** Version 9 goes to round 9.

---

## Round 9 · Two fresh reviewers on version 9 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Design and trust | 2 | 5 | 0 |
| Build readiness | 2 | 7 | 1 |

| Id | Severity | Finding | Outcome in version 10 |
|---|---|---|---|
| R9-1 | **Critical** | Docker's `fluentd` driver blocks a container's start while the Collector is down, unless `fluentd-async` is set. A clean `scripts/up`, a reboot, or recreating the Collector would fail. **Introduced by the round 8 fix.** | **Settled:** `fluentd-async: "true"` everywhere; the Collector and otel-lgtm use the `local` driver; step 1 proves a container starts with the Collector stopped |
| R9-2 | **Critical** | Round 8's "re-apply the stored op" could itself undo a revoke when a lock session drops. This is the **third round** with a race in the permissions write path | **Reclassified as ruling R-16 for OUT-5.** 4.5b becomes a proposal: store first on the lock connection, apply the stored op, check the lock is still held, and converge if not. Its remaining crash risk is stated, and it is gated by step 8's race tests. C0008 puts the permissions service a level above the chassis, and M0022 leaves its write path to OUT-5 |
| R9-R1 | **Critical** | No step built the platform init image, and 4.10 contradicted itself about when it arrives | **Settled:** step 7 builds it for connectors; step 8 adds the `fga` CLI |
| R9-R2 | **Critical** | Step 3 still named the removed `filelog` log path | **Settled:** fluent-forward, with the JSON fields checked |
| Majors | Major | The host-metrics Collector mounting the host's `/proc`; the release pinning images but not generated configuration, and the deploy marker; schema-URL caveats (public repos, the org-site domain, full-site rebuilds, `<repo>` in the path); delivery rows leaking on skip and drop; the `secrets-init` source and list; the `/v1/service-tokens` contract; idempotency on `permissions` routes; stale text (R-0, S1, S5, "Two points"); automatic `permissions` targets; model composition; the R-15 restore check; `build-local` in a step | All settled |

**Round 9 leaves no critical finding open in the chassis design.** The permissions write path is now ruling R-16, with a proposal and a gate. Version 10 goes to round 10.

---

## Round 10 · Two fresh reviewers on version 10 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Design and trust | 1 | 5 | 0 |
| Build readiness | 1 | 5 | 1 |

The design reviewer found that S1, S2, S5 and S7 complete. It confirmed that `fluentd-async`, the `local` driver for the Collectors, and the host-metrics Collector without the host's `/proc` hold. The readiness reviewer found no forward dependency in steps 1, 2, 4, 5 and 6.

**Both critical findings are corrections to recommendations inside rulings,** not errors in the chassis design.

| Id | Severity | Finding | Outcome in version 11 |
|---|---|---|---|
| R10-1 | **Critical** | With one schema file per major and "refuse to change a published file", no additive change within a version was possible, against M0025 and C0012 | **R-1 corrected:** an immutable revision in the URL (`…/<ce_type>/<rev>.json`). `ce_dataschema` names the revision; CI checks each revision against every earlier revision of its major |
| R10-R1 | **Critical** | Step 9 tested a Keycloak restore by a path the design left open (backups) | **R-15 corrected:** one rebuild path, `pg_dump -Fc` and `pg_restore` of Keycloak's database. The open list narrows to scheduling, retention and off-host storage |
| Majors | Major | Deploy integrity, now one check on the git tree id from the signed release; the service-token contract (RFC 7617 user id, each service mounts its own secret, actor in request bodies, reserved tenant decided with R-3); partial log lines (logger caps below 16 KB); `relationship_version` tenant and RLS (added to R-16 for OUT-5); token-issue logs carry no token; `--dev` before `build-local`; one mechanism for automatic `permissions` targets; the `fga.mod` gate; step 7's subscriber; config-hash labels on hand-written containers; `--wait` naming services explicitly | All settled |

**Round 10 leaves no critical finding open in the design.** Version 11 goes to round 11.

---

## Round 11 · Two fresh reviewers on version 11 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Design and trust: a full pass over every master decision and its "rules that follow" | **0** | 6 | 6 |
| Build readiness | 2 | 8 | 0 |

**The design reviewer found no critical finding.** Every master decision and every "rule that follows" has a home in the design, is deliberately deferred, or is open by Harry's choice. S1, S2, S5 and S7 complete. The trust boundaries hold for tenant, audience, publisher name and containers. The one exception is permission writes through the preshared key, which is ruling R-8, the stated interim that M0022 itself leaves to OUT-5.

| Id | Severity | Finding | Outcome in version 12 |
|---|---|---|---|
| R11-R1 | **Critical** | The schema revision `<rev>` in every event's permanent `ce_dataschema` had no source, and no step built schema publishing. R-1's examples left out `<rev>` | **Settled:** event declarations are `{ type, major, rev, schema }`. Revisions are written to `contracts/<svc>/schemas/<ce_type>/<rev>.json` and committed. CI refuses edits and checks compatibility. The Pages job is in step 7. R-1's URLs are corrected |
| R11-R2 | **Critical** | Building images on the host needs a GitHub Packages token that was never defined | **Settled:** a read-only token outside `./secrets`, passed only through a BuildKit secret mount, so it is never in an image layer. Step 3 proves it |
| Majors | Major | The release check versus a fresh host; how `release.json` is signed (`cosign sign-blob`, pinned identity and issuer); the rollback test in step 9; the `outsideTransaction` API; `keycloak-init`'s tool and keeping test users out of production; stale S7, step 7 and step 9 text; `pg/hba.d/.gitkeep`; the service actor id (`svc:<name>` in `sub`); telemetry retention for four-week targets; the schema check on receipt; one actor for both permissions paths (`onBehalfOf` accepted by the chassis only from service callers); the breaker and consistency on `can()`; who may call the snapshot route (deferred with views); undeclared topics stalling the connector | All settled |
| Minors | Minor | Service-name pattern; C0008's write check recorded as known failing under R-8; "no pooler" as a recorded deviation; forged log lines and signing-key rotation stated as accepted (4.15b); the page-token signing key in `secrets-init` | All settled |

**Round 11 leaves no critical finding open in the design.** Version 12 goes to round 12, a confirmation round.

---

## Round 12 · Two fresh reviewers on version 12 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Design and trust | 3 | 6 | 0 |
| Build readiness | 2 | 8 | 0 |

**All three of the design reviewer's critical findings were introduced by round 11's additions.** The round 12 fixes are therefore kept narrow: each closes a gap and adds no new mechanism.

| Id | Severity | Finding | Outcome in version 13 |
|---|---|---|---|
| R12-1 | **Critical** | Keyless signing from a reusable workflow names the called workflow, not the caller, so an app repository or a stranger's repository could sign a passing `release.json` or image | **Settled:** verification also pins the caller repository, its ref and the trigger, for both `release.json` and images |
| R12-2 | **Critical** | `acceptsOnBehalfOf` was a general route flag that set the context's actor, so a service could have checks made as a person it names, against M0022 | **Settled:** only `permissions` may declare it; it changes only the envelope's actor; check subjects always come from the token's `sub` |
| R12-3 | **Critical** | `outsideTransaction`'s inbox row was written before the OpenFGA apply, so a fallback grant during an OpenFGA outage was marked handled and never applied | **Settled:** `commit` runs on the handler's connection only after the apply and the lock check succeed, and the relationship event is written only on a real change |
| R12-R1 | **Critical** | Changed files mounted into running containers (`platform/index.json`, `tenants.yaml`, `clients.json`) never recreated them, so a release or rollback that changed only those files was silently ignored | **Settled:** a content-hash label for every mounted generated or deploy file |
| R12-R2 | **Critical** | Nothing said who owns command schemas and chassis-supplied audit schemas, although their URLs are permanent | **Settled:** the receiver owns command schemas; the chassis exports its audit schemas into each service's own contract folder |
| Majors | Major | Consumer step order; which revision validates on receipt (the highest installed for that major), commands against the receiver's schema; redrive's lock in `outsideTransaction` mode; the same `authclaims.via` on both paths; offline signature verification with bundles; where a release comes from and how unchanged digests carry over; otel-lgtm retention flags, and log and trace limits; the Pages job compared against git, in a concurrency group; `keycloak-init` generated from `tenants.yaml`, with a fallback; stale `pg-init` text; K-6 repeated in step 6; forcing slot invalidation in a test; the `kong.yaml` row; section numbering; the fallback URL; `client_id` for service callers | All settled |

**Round 12 leaves no critical finding open in the design.** Version 13 goes to round 13.

---

## Round 13 · Two fresh reviewers on version 13 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Build readiness | **0** | 6 | 8 |
| Design and trust | 1 | 6 | 0 |

**The readiness reviewer found no critical finding.** Every step can be built, no "done when" depends on a later step, and no specified mechanism fails. That covers the connector JSON, the transform chain, logical-replication `pg_hba`, the Kafka listeners and ACLs, Compose ordering, network membership, Kong plugin priorities and the cosign pins.

The design reviewer found that S1, S2 and S5 complete, and S7 completes once its M-4 is settled. It confirmed that `onBehalfOf`, schema ownership and the receipt-revision rule hold.

| Id | Severity | Finding | Outcome in version 14 |
|---|---|---|---|
| R13-1 | **Critical** | The signing identity pinned the reusable workflow's exact ref, which changes with every chassis upgrade, so S6's first upgrade would be refused. cosign has no pattern form for the workflow-ref flag. **A flaw in a round 12 fix.** | **Settled:** a regex on the chassis workflow path and the version-tag shape; exact pins on the caller repository, the trigger, and the ref that built each file |
| Majors | Major | The `outsideTransaction` code sample contradicted 4.5b; unknown types and majors on receipt; hashes for base-file mounts; no TLS certificate on a clean checkout; how `chassis-authz` gets the permissions command schema; a refused command looping; the generated Keycloak realm missing from the generator table; the Keycloak restore target on a shared server; step 1's Kafka ACLs; the exact `authclaims` shape; Actions access to chassis packages | All settled |
| Minors | Minor | `--dev` from step 3; the systemd unit on a development host; the `--wait` service list; steps for `none-internal` and `acceptsOnBehalfOf`; "connector lag" in S5; the slot test override outside `scripts/up`; two typos | All fixed |

**Round 13 leaves no critical finding open in the design.** Version 14 goes to round 14.

---

## Round 14 · Two fresh reviewers on version 14 (24 Nov 2026)

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Build readiness | **0** (second round running) | 7 | 0 |
| Design and trust | 1 | 7 | 0 |

The design reviewer found that S1, S2, S5, S6 and S7 complete. Apart from R14-1, it found no contradiction with a master record, no master requirement without a home, and no other broken trust boundary.

| Id | Severity | Finding | Outcome in version 15 |
|---|---|---|---|
| R14-1 | **Critical** | The sender check compared topic and `ce_source` but not `ce_type`. A service bypassing the chassis could put another service's event type on its own topic, and a consumer choosing handlers by type, such as the future audit service, would accept it. This breaks M0007 | **Settled:** the sender check also requires the type's service prefix to equal `ce_source` and the topic to match the type. Commands must target the receiver. Handlers are chosen by (topic, type). Step 7 tests the forged-type case |
| Majors | Major | Who signs `release.json` (Setpiece's own workflow, exact pin; images by regex, `uses:` pinned by tag); unknown command types parked, not dropped; the peer dependency made to work under pnpm, and contract packages reaching the image; the refusal audit written in the same transaction; a `scripts/compose` wrapper so a bare compose command cannot blank the hash labels; the self-signed certificate marked and refused or warned on; `platform/services.txt` committed; the superuser `pg_hba` line; step 5, 7 and 8 deliverables named; `IMAGE_INIT` signed and in `release.json`; stale baseline table, K-6 networks, the S2 idempotency key, and the R-1 step label | All settled |

**Round 14 leaves no critical finding open in the design.** Version 15 goes to round 15.

---

## Round 15 · Two fresh reviewers on version 15 (24 Nov 2026). Final round

| Reviewer | Critical | Major | Minor |
|---|---|---|---|
| Build readiness | **0** (third round running) | 5 | 5 |
| Design and trust: all 29 master records, 15 chassis records | **0** | 7 | 1 |

**The stop rule is met: no critical finding in this round.** The design reviewer found:
- no contradiction with a master decision
- S1, S2, S5, S6 and S7 all complete
- tenant isolation, token audience, the publisher's name and permission writes hold, within R-8's stated interim
- every master requirement has a home
- no choice that would be expensive to reverse after the first build

The readiness reviewer found that every step can be built, no "done when" depends on a later step, and no specified mechanism fails.

Round 15's majors are **not** worked into the design text. Each is recorded as P-1 to P-15 in the design's section 4.17, with the build step that settles it. Applying them unreviewed is how rounds 3, 4, 7, 8, 9, 12 and 13 each introduced a new critical finding.

---

## Summary across rounds

| Round | Critical (design / readiness) | Introduced by an earlier fix |
|---|---|---|
| 0 (drafting) | 10 found | |
| 1 | 2 (after de-duplication) | |
| 2 | 4 / 0 | |
| 3 | 3 / 3 (4 distinct) | |
| 4 | 2 / 4 | R4-1, R4-2 (round 3) |
| 5 | 4 / 5 | R5-1 (round 4) |
| 6 | 2 / 4 | |
| 7 | 1 / 1 | R7-1 (round 6) |
| 8 | 2 / 1 | R8-1, R8-2 (round 7) |
| 9 | 2 / 2 | R9-1 (round 8) |
| 10 | 1 / 1 | |
| 11 | **0** / 2 | |
| 12 | 3 / 2 | all three design criticals (round 11) |
| 13 | 1 / **0** | R13-1 (round 12) |
| 14 | 1 / **0** | |
| 15 | **0 / 0** | |

**What this means for the build.** The criticals moved over the rounds:
- **Rounds 1 to 6:** architecture. Debezium against the outbox, the publisher's name, a tenant id that was not stable, an exposed controller port, the Collector's host access.
- **Rounds 7 to 15:** operational wiring. Signing pins, log drivers, start order, file reloads.

The second kind is exactly what step 1's spike and each step's "done when" exist to prove. Paper review cannot replace running them. The two items that rest on the most unproven behaviour are **K-1** (Kong 3.9's open-source Lua calling `edge-auth`) and **R-16** (the permissions write path, handed to OUT-5).
