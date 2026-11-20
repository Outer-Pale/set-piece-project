# Chassis records changed by the master records

20 Nov 2026. The master records in `docs/adr/` win where they disagree with a chassis record. This lists what each chassis record has to change. It was moved out of the master records when they were rewritten as decision records, so nothing here is a new decision.

| Chassis record | Master record | What changes |
|---|---|---|
| 0001 Runtime | 0003 | **Reversed.** Kubernetes in every environment becomes Docker Compose on one host. Its runtime contract stands and is now rule R-03.4 |
| 0002 Toolchain | 0005 | No change |
| 0003 Topology | 0001, 0002 | No change. Wording check for Kubernetes mentions |
| 0004 Chassis and template | 0001 | No change |
| 0005 HTTP and contracts | 0005, 0023 | No change. gRPC is an addition under 0008, with nothing to build yet |
| 0006 Identity | 0006, 0012, 0014 | Envoy Gateway becomes Kong. `edge-auth`, the token model and header stripping stand. Kong calls `edge-auth` from a `pre-function` Lua script (R-06.5) |
| 0007 Tenancy | 0021 | No change |
| 0008 Authorization | 0022 | "Registered" becomes "declared". The write path is ruled (OUT-5 closed): the users service is the one writer. Versions must come from a never-reused sequence (R-22.9) |
| 0009 Sync API conventions | 0023 | No change. The deadline answer is 504 |
| 0010 Data | 0004, 0010 | The Kubernetes operator becomes one Postgres container and scripts. Logical replication on. A replication role with `SELECT` on outbox and heartbeat tables only (R-10.8). A heartbeat table per service database. Postgres major pinned to Debezium's tested list (R-04.7) |
| 0011 Broker | 0007 | **Reversed.** NATS JetStream becomes Kafka: topics, partitions, access rules and consumer groups. Parking is now one message at a time, with nothing held behind it (R-07.5). Kafka version pinned to the client's range (R-07.8) |
| 0012 Outbox | 0010, 0025 | The outbox, inbox and parking stand. Part 12.3, the polling relay with its lease and fence, is **reversed**: Debezium publishes. New: published outbox rows are kept (R-10.4), the inbox outlives the outbox (R-10.6), and the inbox records every id received, including parked and held ones. The envelope travels as Kafka headers |
| 0013 Workflows | 0009 | Choreography for small sagas is removed. New rules R-09.5 (a participant's record of each saga) and R-09.6 |
| 0014 Config | 0013 | Any non-secret setting may be overridden from the environment. ConfigMaps become mounted files. Third-party exceptions for secrets (R-13.6) |
| 0015 Observability | 0016, 0017, 0018 | The Collector is one container. `@fastify/otel` is named. Relay lag becomes connector lag and slot size; consumer lag is added; targets are rule files |
| 0016 Resilience and health | 0003, 0020 | The breaker is on by default. Probes do not gate deploys on Compose; a process that cannot recover exits (R-03.7). No relay lease to release on drain |
| 0018 Testing | all | Each master record now carries its own fitness functions; `docs/adr/fitness-functions.md` is the register. The declarations check runs at build time only |
| 0019 Supply chain | 0003 | Helm, Flux and Kyverno become Compose files and a release script. Signing can stay; enforcing it at start cannot |
| 0020 Registry | 0015 | **The registry service and self registration are withdrawn.** The declarations document stands as the format of a generated file. The release step replaces the controller |
| 0021 Identity for work without a request | 0012 | Still proposed. R-12.7 depends on it |
| 0022 Tokens for onward hops | 0012 | Still proposed. R-12.7 depends on it |
| 0023 Aggregates and views | 0011, 0025 | A read model is the default answer for a query across services. No event topic is compacted in the first release, so the snapshot route is the one way to rebuild |
| 0024 Exception tracking | 0017 | No change |
| 0025 Audit logging | 0017 | Audit streams become audit topics |

## Found while testing the master records

Details for the chassis design, from `docs/adr/evidence/capacity-spike/results.md`:

- A static `ce_specversion` header must be added before the outbox router in Debezium's transform chain, and forced to a string.
- An empty outbox column arrives as a header with a null value. Consumers treat null and missing alike.
- `@platformatic/kafka` refuses an unknown topic, so topics must exist before a service starts.
- A slot's retained change log falls only when Connect flushes offsets, every 60 s by default.
- Hardened third-party images have no shell, so health checks cannot assume one.
- Kafka Connect is among the largest containers. Later runs, with eight connectors, did not show it growing with the number of service databases.

## Added by the review of the master records, 20 Nov 2026

Four master records raised by review, and a number of new rules, change what the chassis has to provide. The owner ruled on all of them on 20 Nov 2026; the last table on this page says what the rulings changed.

| Master record or rule | What the chassis would have to change |
|---|---|
| 0026 File storage | In the chassis: streamed request bodies, a clean-up job, and the grant operation's checks on a home (R-22.17). A platform service owns every stored file and every relationship on it |
| 0027 Browser session | Chassis ADR 0006: `edge-auth` runs the sign-in flow and holds the session; the browser has a cookie only; no bearer path in the first release |
| 0028 Releases | Chassis ADRs 0019 and 0020: a generator in CI and one apply command run on the host. Migrations run in a short-lived container, never at service start-up. The template can apply one service's part of a release to an empty stack. An application hands over a pinned bundle |
| 0029 Trust boundaries | Chassis ADRs 0011, 0012, 0021 and 0022: the chassis loads four credentials per service as files (a Postgres password, a Kafka password, a private key with an id, and the shared OpenFGA key). No service is given a token naming a person. Handlers, saga steps, jobs and calls between services run as the service, with a token the service signs itself, naming one tenant; the callee declares which services may call it that way and checks their public keys; OpenFGA is not asked for such calls. A message's source is set by the connector |
| R-01.8 | Chassis ADR 0004: an application is services from the same template plus one screens package |
| R-25.8, R-25.9 | Chassis ADR 0023: a consumer of state events applies an event if its version is newer. Strict order is only for a consumer that declares itself sequential |
| R-11.4, R-11.5, R-11.8 | Chassis ADR 0023: every publisher of state events serves a snapshot route with versions and recent deletions. A read model keeps a deleted thing's version for good |
| R-07.5, R-09.10 to R-09.12 | Chassis ADRs 0011 and 0013: only events are parked; a command that cannot be handled is refused; a refused undo stops the saga for a person. A saga step runs as the service. No saga support is built until a service declares a saga |
| R-09.1 | Chassis ADR 0013: a saga's state is in the same database as the outbox. DBOS as proposed keeps it elsewhere |
| R-07.10 | Chassis ADR 0011: the single broker flushes every record |
| R-10.4, R-10.9, R-10.12 | Chassis ADR 0012: the outbox has a sequence column and is kept fourteen days; `snapshot.mode=when_needed` with an ordered re-read; a row-level security policy on the outbox for the replication role; a supervisor drops lost slots and restarts failed tasks |
| R-22.9 to R-22.12, R-22.17 | Chassis ADR 0008: versions from a sequence, taken by a grant only after it locks the row; a revoke commits only if its row is unchanged, and grants again if it fails; the users service compares and writes under one lock, and records the version after writing; no permission answer is reused; one chassis operation for grant and revoke |
| R-12.2, R-15.2 | Chassis ADRs 0006 and 0020: a token says who presents it and which session it came from; every route and command declares who may call it |
| R-25.3, R-25.4 | Chassis ADR 0012: before commit, a message is checked against its schema, its topic and the broker's size limit; a consumer skips a type it does not know |
| R-14.6 | Chassis ADR 0006: `edge-auth` alone talks to Keycloak, and only for sign-in. It has no account route. It publishes an event at each sign-in, from which the users service makes a person |
| R-28.17 | Chassis ADR 0019: each image carries its service's version; a release is a commit of digests; migrations ship in the image |
| R-22.14 | Chassis ADR 0009: a list filtered by permission narrows by floors and projects, then checks each row |
| R-06.3 to R-06.5, R-06.8, R-06.10 | Chassis ADR 0006: the gateway forwards an allowlist of headers; passes the cookie, method, origin and fixed header to `edge-auth`; passes back 401 and 403 and answers 503 otherwise; checks each service's `/readyz`; serves Keycloak on a host name of its own |
| R-12.9 | Chassis ADR 0006: signing keys have ids, and two are valid during a rotation |
| R-16.6, R-17.4 | Chassis ADR 0015: the Collector reads Docker's log files; redaction covers span attributes |
| R-03.5, R-29.3 | Chassis ADR 0001's runtime contract: a service container drops every Linux capability |
| R-03.12, R-07.5, R-09.10 | Chassis ADRs 0011 and 0013: the chassis ships operator commands, run inside a service's container, for redriving parked work, discarding one failed event and resolving a saga that needs a person. Each writes an audit record and shows no payload |
| R-15.2, R-15.6, R-28.1 | Chassis ADRs 0008 and 0020: a service's declarations carry its module of the authorization model, and more fields than before: the force behind the service, retention per message, whether a consumer is sequential, staleness per read model, behaviour when a breaker is open, audited routes, and five kinds of caller |
| R-22.4, R-20.4 | Chassis ADRs 0008 and 0016: a check that cannot be made answers 503 with a retry hint, is an error report and is not an audit record |
| R-22.10, R-22.11 | Chassis ADR 0008: after a revoke that did not finish for any reason, the owning service waits for the row's lock and grants again if the row still says granted; the users service answers only after it has recorded the version |
| R-29.4, R-29.8, R-29.9, R-29.12 | Chassis ADRs 0021 and 0022: four secrets per service and a folder of public keys, all read once at start-up; a service's own token names one audience and a correlation id, and is refused if it names a person; a service calls another as itself after checking the person |
| R-28.9, R-25.4 | Chassis ADRs 0010 and 0012: a migration changes the schema only, and a change to rows is a chassis job per tenant through the outbox; an unknown command is refused; a consumer that starts handling a type rebuilds from the snapshot route |
| R-09.4, R-11.4, R-21.10, R-22.10 | Chassis ADRs 0008, 0012, 0013 and 0023: a command sent again has a new message id and is known by its saga and step; the chassis serves a snapshot route for every state event a service publishes; the inbox, saga state and parked messages are under row-level security; the chassis notes a revoke before making it and puts it right after a crash |
| R-22.17, R-29.12, R-25.4 | Chassis ADRs 0008, 0012 and 0022: the chassis's grant and revoke are made as the service; a failed grant goes to the outbox as a permission write, which is parked and never refused; a consumer takes a type only from the topic of its declared publisher |
| R-29.4, R-28.4, R-03.12 | Chassis ADRs 0014, 0021 and 0022: public keys come as a folder, mounted whole, one file per key id; values made on the host that are not secret come as one more layer of config; operator commands and row-change jobs run as short-lived containers of the service's image |
| R-24.9, R-23.3, R-06.6 | Chassis ADR 0009 and the shell: a failed call shows its correlation id |
| R-28.19 | Chassis ADRs 0004 and 0006: the token's claims, the event envelope, the declarations file and the key folder's layout each carry a version, and a chassis major still reads and writes the one before |
| R-07.5, R-22.8 | Chassis ADRs 0008 and 0012: a failure that is not the message's fault stops the consumer and parks nothing; an operator command marks a parked row and the service's own consumer acts on it; every grant is written to the outbox with its change, and the direct call is the fast way |
| R-29.4, R-28.4, R-28.9 | Chassis ADRs 0008, 0010, 0014 and 0022: the owner role's password goes only to the migration container, and a row-change job runs as the runtime role; a key file names its owner, its use and the services its owner may call, and that list is the call table; the chassis names the model id on every check, and reads it and the public keys again when they change; host inputs and host values are layers of config |
| R-07.5, R-10.5, R-22.10 | Chassis ADRs 0008 and 0012: the chassis, not the handler, decides between parking a message and stopping; every event consumer keeps the last version it applied for good; a revoke's note holds the row and reads its version before taking its number |
| R-29.4, R-28.4, R-21.10 | Chassis ADRs 0008, 0012 and 0022: a presenting service's own key file is the list its call is checked against; the model id goes on every check, list and write; a message with no tenant is parked or refused under the platform tenant |
| R-07.5, R-09.5, R-25.5 | Chassis ADRs 0012 and 0013: a 503, a retry hint, an open breaker, a time-out and a refused connection never count towards parking; a participant keeps refused steps as well as sagas; a consumer new to a topic reads the old one to its end or rebuilds |
| R-07.5, R-07.7, R-29.12 | Chassis ADRs 0008, 0012 and 0021: an attempt counts towards parking unless it ended on the breaker's list of failures that mean something else is away, and nothing is parked by the clock; a consumer that finds no offset after it has run rebuilds; work begun for a person checks them again when its result is handed over; calls are declared by route |
| S-7, R-07.5, R-07.7, R-09.2, R-09.5 | Chassis ADRs 0008 and 0012: a parked event holds nothing behind it; a consumer of current state rebuilds from the snapshot route, a consumer of history reads again from the earliest record and alerts; a saga command names its participant and step; a compensation is never refused from the record of refused steps |
| R-12.2, R-29.1, R-28.4 | Chassis ADRs 0005 and 0006: a token names its kind and a checker reads that first; each listener takes an address to bind; template images run as one fixed user that is not root |
| R-10.4, R-26.5, R-17.4 | Chassis ADRs 0012 and 0015: outbox rows are kept fourteen days and not pruned while a slot is lost; an upload has a pending record first; fields marked as content are removed from telemetry as personal data is |

Details found in the recovery spike are in `docs/adr/evidence/recovery-spike/results.md`.

## Ruled on 20 Nov 2026

| Ruling | What it changes for the chassis |
|---|---|
| 0028: undo by restoring a backup; one chassis major in a release; one trunk | No rule that a release must keep the one before it working. A service is stopped while its database is migrated. The chassis writes one version of each shared format and still reads the older envelope versions that a kept topic holds |
| 0029: no token exchange; files read at start-up | No exchange client and no proof token. Two token kinds only: a person's, from the gateway, and a service's own. No timer for the key folder: keys, call lists and host values are loaded once |
| 0014, R-14.6: the platform creates no accounts | No account client. `edge-auth` publishes a sign-in event, marked as personal data, and the users service makes a person from the first |
| 0022: the users service is the one writer | The write call is exported to the users service. There is no separate permissions service |
| 0017, R-17.8: audit records | The chassis writes an audit record in the transaction of each change a service declares accountable, and of every grant and revoke. Declarations gain a list of accountable changes. No consumer reads every event type |

## Found by the review of the ruled records, 20 Nov 2026

| Finding | What it changes for the chassis |
|---|---|
| An undo empties Kafka, and the outbox kept only fourteen days (0010, R-10.4) | The pruning job never removes a row for a topic declared as kept for good, nor an audit record |
| The sign-in event had no stated kind (0014, R-14.6) | It is a notification. `edge-auth` serves no snapshot of people. The users service reads it as a consumer of history and takes a name or address only from a newer sign-in |
| A grant can have no person behind it (0022, R-22.13; 0029, R-29.8) | An audit record names a person, or the service or operator command where no person asked. A change made on a call from another service is recorded as that service's, tied to the person's request by the correlation id |
| A sign-in through the directory returns from another site (0027, R-27.9) | The state cookie is `SameSite=Lax`. The session cookie stays `Strict` |
| The first administrator was named, not identified (0028, R-28.4 and R-28.18) | The host values file carries the first administrator's directory id, and the sign-in event carries the same id |
| Nothing said how a chassis major is reached (0028, R-28.19) | Applications build against a candidate set on the new major before the release is cut |
| No first-release consumer is sequential (0025, R-25.9) | The chassis builds no sequential consumer until a service declares one |
