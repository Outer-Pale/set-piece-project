# Capacity spike · results

Run eleven times on 20 Nov 2026 from the files in this folder, changed after each review. Throwaway: it tests the infrastructure the records choose, not the platform. No platform service exists yet.

Everything below is from the eleventh run, whose full output is `test-output.txt`: 62 checks, all passing. Four earlier runs failed, and each failure is told here. In the fifth the fault was in a check: it asked whether a name resolved, and the name resolved through the host's own DNS although no container answered to it. The check now tests the port. In the seventh the fault was in the gateway's configuration, and is in row 20. The ninth and tenth were about how long the gateway takes to find a service again, and are in row 8. `run-tests.sh` produced it. Where an earlier run saw something different, the row says so.

**Where it ran:** Docker Desktop 4.75 (engine 29.5.2) on a 16 GB Windows arm64 laptop, inside a WSL2 virtual machine capped at 8 GB and 8 CPUs. All images were arm64.

**What it does not show.** Behaviour under load. Real data volumes. The memory of a real platform service. CPU and disk use. An x86-64 Linux host. A host reboot or a restart of the Docker daemon. A power cut. A real `edge-auth`: a 20-line stand-in plays its part. Every memory figure is idle or near idle. The virtual machine has 8 GB, so the 8.68 GiB of limits on the long-running containers were never all in use at once. With the one short-lived container, which R-03.2 counts, the limits are 8.93 GiB, the figure `scripts/compose-policy.mjs` prints.

## What ran

| Container | Image and settings | Memory limit |
|---|---|---|
| postgres | `postgres:18` (18.7), `wal_level=logical`, eight service databases plus Keycloak's and OpenFGA's, `max_connections=120` | 1 GiB |
| kafka | `apache/kafka:4.2.2`, one node, broker and controller combined, controller listener on loopback, heap 512 MB, a flush on every record, automatic topic creation off | 1 GiB |
| connect | `quay.io/debezium/connect:3.7` (3.7.1.Final), heap 768 MB, eight connectors | 1500 MiB |
| keycloak | `quay.io/keycloak/keycloak:26.8`, production mode on Postgres, database pool of 20, a `platform` realm created from a file at first start | 1 GiB |
| kong | `kong:3.9.4`, no database, one worker, admin interface off | 512 MiB |
| openfga | `openfga/openfga:v1.22.1` on Postgres, a preshared key required | 256 MiB |
| mongo | `mongo:8.2`, cache 0.25 GB | 512 MiB |
| growthbook | `growthbook/growthbook`, pinned by digest | 1 GiB |
| telemetry | `grafana/otel-lgtm`, pinned by digest: Collector, Prometheus, Loki, Tempo, Pyroscope, Grafana. Its authors intend it for development and testing | 1500 MiB |
| edge-auth, svc-a | `node:26-alpine` (Node 26.13.1): a stand-in for `edge-auth`, and a service that echoes what it receives | 256 MiB each |

Four networks: `platform` for what a service may reach; `admin` for Kafka Connect, joined by Postgres and Kafka only; `identity` for Keycloak, with the gateway, `edge-auth` and Postgres; `flags` for GrowthBook and MongoDB. Every container drops all Linux capabilities; Postgres, MongoDB and the telemetry image have five added back. The nine infrastructure limits add up to **8.18 GiB**.

## Results

| # | Question | Result |
|---|---|---|
| 1 | Does one command bring everything to healthy? (S-11) | **Yes, for the infrastructure.** `docker compose up -d --wait`: 76 s from nothing, with images present; 75 to 99 s across the runs. The gateway waits for `edge-auth` only |
| 2 | Does it come back with every container removed and recreated? (S-12) | **Yes, for a recreate.** `docker compose down` then `up`, keeping the four named volumes: healthy in **54 s**. All eight connectors resumed with no re-registration, an earlier record was still on its topic, and a new one arrived once. A host reboot was not tried |
| 3 | How much memory is in use, with eight service databases and eight connectors? | **4.2 GiB**, idle, about four minutes after every container was recreated at the end of the tests, and 4.15 to 4.29 GiB across the three runs in which a container's limit covered swap. Earlier runs read 3.5 to 4.3 GiB, with part of the memory probably swapped out. Table below |
| 4 | Can a platform container reach the admin interfaces? (ADR 0029) | **No.** From the `platform` network, Kafka Connect, MongoDB and Keycloak could not be reached, and Kafka's controller port was closed while its client port was open. OpenFGA answered 401 with no key and 200 with it |
| 5 | Can Kong 3.9 call `edge-auth` and pass on the internal token? (ADRs 0006, 0012) | **Yes, with custom Lua, against a stand-in.** Kong's open-source edition has no bundled plugin for this. One global `pre-function` script of about 40 lines does it, taking the audience from the matched service, and needs `untrusted_lua_sandbox_requires=resty.http`. Valid session: 200. Unknown or missing session: 401. `edge-auth` answering 500, or stopped while the service was up: 503 |
| 6 | Does the gateway give `edge-auth` what it needs to stop a forged request? (ADR 0027) | **Yes.** It passed the method, the origin and the fixed header. A changing request with no fixed header, or from a foreign origin, came back 403 |
| 7 | What reaches a service from a caller's headers? (ADR 0006) | **Only an allowlist.** A forged `x-user-id`, `x-tenant`, `traceparent`, `x-correlation-id` and `authorization`, and the session cookie, did not arrive; neither did a forged header sent behind 99 others. The service saw the internal token |
| 8 | What does a caller get while a service is down, restarted or replaced? (ADRs 0003, 0006) | **503 from Kong's active health check** on the service's `/readyz`, with `edge-auth` still up. **A restarted service** answered through the gateway again after 1 to 2 s. **A replaced container**, as a deploy makes, answered at once in this run, after 31 s in the tenth and after 54 s in the ninth. Kong finds a service by name and waits about 30 s before asking again for a name that had no address for a moment, so the long cases are probably the ones where the new container got a new address. Its four DNS lifetimes have to be set to a few seconds for any of this: with only the address lifetime set, in the ninth run, a restart took longer than 8 s, because Kong remembers "no such name" for 30 s by default |
| 9 | Can Keycloak's pages be served without the rest of it? (ADR 0006) | **Yes.** On a host name of their own, the platform realm's sign-in path was routed through the gateway with no session; a sign-in through it was not run. The realm that holds Keycloak's administrators, the admin paths, the discovery document, the token endpoint, registration and the account console had no route. Up to the third run every realm was routed, and in the fourth every path of the platform's realm, both of which broke R-06.11. A sign-in through these routes was not tried |
| 10 | Can Debezium's outbox router write the whole envelope as Kafka headers? (ADR 0025) | **Yes.** Thirteen `ce_` headers: eleven from outbox columns, and `ce_source` and `ce_specversion` set by the connector's own configuration. The thing's id is the record key and the `ce_subject` header; the payload is the value. The reserved Scope attribute has no column and was not carried |
| 11 | Does that work with row-level security forced on the outbox? (ADRs 0010, 0021) | **Yes, given a policy for the replication role.** The service role could insert only for the tenant set on its transaction; a row for another tenant was refused |
| 12 | What can the replication role read? (ADR 0029) | **Everything in a database it can connect to.** A plain `SELECT` on a table it had no grant on was refused. The same row, in a table under forced row-level security, was readable through a logical replication slot. It was refused a connection to Keycloak's and OpenFGA's databases, where `CONNECT` is revoked from everyone but the owner |
| 13 | Does Connect give away the database password? | **No.** With a file config provider, its REST interface returned the placeholder |
| 14 | Is anything lost when the connector is stopped and writes continue? (S-6) | **No.** Two rows written while it was stopped arrived once each, in order |
| 15 | Is anything lost when the slot is dropped as well? (S-6) | **No, because the outbox rows were kept.** The connector re-read the table by itself on start (`snapshot.mode=when_needed`), in the order of a sequence column and under forced row-level security: the first row arrived a second time, then the two new rows. A slot lost to the size cap, which Postgres keeps, is in `../recovery-spike/results.md` |
| 16 | Does a quiet database hold back the change log when a neighbour is busy? (ADR 0010) | **Yes, unless heartbeats are on.** With about 270 MB written in one database: a quiet database's slot held 2 MB or less with a 5 s heartbeat, and **274 MB** without one |
| 17 | Does a maintained Kafka client with no native add-on run on Node.js 26? (ADRs 0005, 0007) | **Yes.** `@platformatic/kafka` 2.17.0 on Node 26.13.1 produced and consumed against Kafka 4.2.2. |
| 18 | Can third-party products take their secrets from files? (ADR 0013) | **Keycloak and OpenFGA, yes:** each read its own config file mounted as a Compose secret. OpenFGA's migrate command needed the credentials inside the datastore address. **GrowthBook, no:** environment only |
| 19 | Does the Compose file pass the policy check? | **Yes,** with the exceptions `policy.json` lists, GrowthBook's two environment secrets among them |
| 20 | Can the gateway mark a service's response as data, whatever the service sends? (ADR 0006) | **Yes, with `replace` and `add` together.** The stand-in service sent a cookie, a loose content security policy and a type-guessing header of its own. With Kong's `response-transformer` on the service, the cookie did not reach the caller, and the response carried `X-Content-Type-Options: nosniff` and a policy that runs nothing. `add` alone leaves a header the service set. Removing a header and adding it in one plugin leaves it out altogether, which is how the seventh run failed |

Not in `run-tests.sh`, and with no kept output:

| # | Question | Result |
|---|---|---|
| 21 | Can Kafka on one node require sign-in and enforce a topic's owner? (ADR 0029) | **Partly tested, by hand, on a separate node.** With SASL/PLAIN and the standard authorizer: a service wrote its own topic; writing another service's topic and reading an undeclared topic were refused; a client with no credentials got no answer. A permitted read by a second service was not confirmed. PLAIN keeps its users in the broker's configuration, so adding a service means restarting the broker; that is the simplest mechanism ADR 0029, R-29.5 allows. Not tried with Kafka Connect or the Node client |

## Memory in use

| Container | Eleventh run: 8 connectors, idle, about four minutes after every container was recreated at the end of the tests | Limit |
|---|---|---|
| postgres | 651 MiB | 1024 MiB |
| connect (Debezium) | 1049 MiB | 1500 MiB |
| growthbook | 640 MiB | 1024 MiB |
| telemetry | 589 MiB | 1500 MiB |
| keycloak | 539 MiB | 1024 MiB |
| kafka | 496 MiB | 1024 MiB |
| mongo | 190 MiB | 512 MiB |
| kong | 113 MiB | 512 MiB |
| openfga | 40 MiB | 256 MiB |
| edge-auth stand-in (Node 26) | 16 MiB | 256 MiB |
| svc-a stand-in (Node 26) | 17 MiB | 256 MiB |
| **Total** | **4338 MiB (4.2 GiB)** | **8.68 GiB** |

Earlier runs, whose output was not kept, for the range: the first, with three connectors and the same load, totalled 4432 MiB, with Debezium at 808 MiB and reaching 950 MiB shortly after a restart; the second, idle with eight connectors, totalled 3562 MiB, with Postgres at 148 MiB and Debezium at 669 MiB; the third to the eighth, with the same load, totalled between 3839 and 4042 MiB, with Debezium at 634 to 651 MiB.

**Kafka Connect is larger than those runs showed.** From the ninth run every container's limit covers swap, so nothing a container holds can be moved out to disk. Kafka Connect then stood at 1139, 989 and 1049 MiB, two thirds of its 1.5 GiB limit, and the totals at 4389, 4253 and 4338 MiB. The virtual machine has 8 GB, and the earlier figures were most likely low because part of that process had been swapped out. Feature flags (GrowthBook and MongoDB) used 0.8 to 1.0 GiB between them in every run, with no flags defined. Postgres had 29 connections open.

## A budget for a 16 GB host

Rule R-03.2 allows 12 GiB of limits.

| Part | At the limits used in the spike | At the vendors' own guidance |
|---|---|---|
| Infrastructure in this spike | 8.18 GiB | 10.68 GiB: Keycloak 2, GrowthBook 2, Kafka 1.5 for a 1 GiB heap |
| Decided, and not in this spike: the supervisor for Kafka Connect (64 MiB in the recovery spike) and a web server for the front end (ADR 0024, R-24.7; 64 MiB assumed) | 0.13 GiB | 0.13 GiB |
| One short-lived container at a time beside the services: a migration, a row-change job or an operator command (ADR 0003, R-03.2) | 0.25 GiB | 0.25 GiB |
| Ten services at 256 MiB each. **An assumption:** no service built on the chassis exists to measure | 2.50 GiB | 2.50 GiB |
| **Sum of limits** | **11.06 GiB** | **13.56 GiB** |
| Against the 12 GiB budget | 0.94 GiB spare | 1.56 GiB over. Three services fit, not ten |

So the infrastructure fits a 16 GB host with room for services **only at the limits used here**, which are below what Keycloak, GrowthBook and Kafka recommend, and which have not been tried under load.

The 0.94 GiB spare has to cover what is not yet chosen: an exception tracker, an audit store, a way to deliver alerts, and whatever replaces the all-in-one telemetry image, which alone has a 1.5 GiB limit here.

Postgres is the limit least tested. It used 651 MiB of its 1 GiB in the kept run, with 29 connections open and no service holding a pool. Ten services with pools will open several times that, and each connection costs memory.

**Connections have a budget too.** The server allows 120 here. Three are kept for the superuser. Keycloak's pool is 20 and OpenFGA's is 10, as this spike sets them. A connector holds one ordinary connection beside its replication connection, which Postgres counts against its limit on senders and not against this one, so ten connectors take ten. The supervisor takes one. That leaves 76 for ten services and the short-lived jobs that run beside them: about seven a service. The 29 counted in this run include the connectors' replication connections; they were not counted by role, so "one ordinary connection per connector" is read from how Debezium works, not measured here. A larger limit costs memory that has not been measured, so the template's default pool is small (ADR 0004, R-04.5).

The figures are in GiB, as Docker reports them. A 16 GB host has a little under 16 GiB once the firmware and kernel have taken theirs, so a 12 GiB budget leaves about 3.5 GiB.

What would show the budget is wrong: a service built on the chassis that idles above about 200 MiB; Postgres near its limit once services hold their pools; any container killed for memory under a load test at 50 requests and 100 events a second; or the sum of limits passing 12 GiB once the missing parts are chosen.

## Notes for the chassis

- **Transform order.** Static headers (`ce_source`, `ce_specversion`) must be added before the outbox router in the transform chain, or their topic predicate no longer matches. The literal `1.0` is parsed as a number and printed as `1`; it needs to be forced to a string.
- **Null attributes.** An empty outbox column arrives as a header with a null value, not as a missing header.
- **Extra headers.** Debezium adds an `id` header and four `__debezium.context.*` headers.
- **Flush interval.** A slot's retained change log falls only when Connect flushes offsets, every 60 s by default.
- **Topics must exist first.** With automatic creation off, the release has to create each service's event topics, its `cdc.<service>.public.heartbeat` topic and its `__debezium-heartbeat.cdc.<service>` topic before the connector starts.
- **Hardened images have no shell.** GrowthBook's image has no `sh`, so its health check runs `node`.
- **Too many headers.** Kong lists at most 1000 request headers for a script; the script refuses a request that has more.
- **The Kafka image and sign-in.** `apache/kafka` refuses to start with SASL enabled unless `KAFKA_OPTS` is set. On a combined node the controller listener is plain, so the anonymous principal has to be a super user for the node to talk to itself; binding that listener to loopback, as here, keeps it from every other container.
- **A name can resolve where it should not.** From the platform network, the names `connect` and, in one run, `mongo` resolved through the host's own DNS although no container of that name was reachable. Every reachability check tests the port, not the name.
- **How long Kong keeps an address.** Measured in row 8. Set `KONG_DNS_VALID_TTL`, `KONG_DNS_NOT_FOUND_TTL`, `KONG_DNS_ERROR_TTL` and `KONG_DNS_STALE_TTL`, all of them. A replaced container can still be 503 for about half a minute.
- **Limits that cover swap.** `memswap_limit` equal to `mem_limit` on every container, so one that passes its limit is stopped and does not swap. It also makes the memory figures honest.
- **What the limits do not yet allow for.** Postgres's shared memory is set to 256 MB and its per-connection settings are the image's defaults, and its 1 GiB was not measured with service pools open. Kafka's health check starts a second JVM inside the broker's limit every few seconds. The gateway's access log is the default, which writes query strings, against ADR 0017, R-17.4. This spike's health check for Kafka Connect fails on any failed task; ADR 0010, R-10.12 has it pass while the interface answers, as the recovery spike's does.
- **JVMs that exit.** Kafka, Kafka Connect and Keycloak are each told to exit when they run out of memory, so that Compose restarts them.
- **What the stand-ins leave out.** The gateway's own refusals are `{message}` here, not the platform's error shape (ADR 0006, R-06.4). The stand-in for `edge-auth` treats a request with no method as safe; the real one must treat it as changing (ADR 0027, FF-27.3). The images are named by version tag, not by digest, so a later run may not be this one. The gateway reaches the stand-in for `edge-auth` over the platform network, where ADR 0029, R-29.1 puts that endpoint on the identity network only.
- **Keycloak's sign-in pages.** Keycloak's sign-in needs more than its authorization endpoint: the steps under `login-actions/` and its static files. The routes here are the ones a password sign-in and a forced password change use; a sign-in through them was not run.

## Reproduce

```bash
cd docs/adr/evidence/capacity-spike
docker compose up -d --wait
bash run-tests.sh
node ../../../../scripts/compose-policy.mjs compose.yaml
docker compose down -v
```
