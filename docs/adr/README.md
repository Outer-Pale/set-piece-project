# Master architecture · decision records

These records are the architecture decisions for the whole platform. They sit above the chassis records in `docs/chassis/adr/`, which design the shared library every service is built on.

- **When the two disagree, this folder wins,** and the chassis record is reworked. Each record names the chassis records it affects; the full list is in `docs/chassis/changes-from-master-records.md`.
- **Numbering:** this folder has its own numbers. A chassis record is always written "chassis ADR 0001" here.
- **Decider:** Harry Burton, for every record. Four records, 0026 to 0029, were raised by review and accepted by the owner on 20 Nov 2026.

## How to read a record

| Section | What it holds |
|---|---|
| Status | State and date. **Level:** Architecture (a first-order decision) or Convention (a guarantee the chassis must give; the mechanism is the chassis's). **Serves** and **Within:** the scenarios and constraints on [scenarios.md](scenarios.md). **Reversal cost.** **Chassis records affected** |
| Context | The problem, the forces, and the options considered |
| Decision | The decision, then numbered rules (`R-07.3`) that can be checked |
| Consequences | What follows, good and bad, with measurements where there are any. Then **Fitness functions** (`FF-07.3`): the check for each rule, where it runs, and whether a failure blocks, warns or goes to review. Then open questions, and what would reopen the decision |

Supporting pages:

| Page | What it is |
|---|---|
| [readiness.md](readiness.md) | One page: what is fixed, what waits for a ruling, what has and has not been tested, and what comes next |
| [scenarios.md](scenarios.md) | The scenarios and standing constraints every record is judged against |
| [consistency.md](consistency.md) | How the records depend on each other, and every tension found between them |
| [fitness-functions.md](fitness-functions.md) | Every fitness function in one table, the review checklist, and rules with no check. Generated |
| [evidence/capacity-spike/results.md](evidence/capacity-spike/results.md) | The whole infrastructure run on one machine, eleven times: memory, start-up, recovery, and what each "to confirm" item turned out to be |
| [evidence/recovery-spike/results.md](evidence/recovery-spike/results.md) | What change-data capture does when the database goes away and when a replication slot is lost, and whether admin ports can be closed to services |
| [evidence/models/](evidence/models/) | Executable models of the event path, the permission write path, a discard during a revoke, a saga, two participants on one command topic, a compensation sent again, a rebuild from a snapshot, a write to OpenFGA that lands after its caller gave up or crashed, and an undo against a topic that is kept for good, each exploring every interleaving of failures |

## The records

| # | Record | Level | Status |
|---|---|---|---|
| **Structure** | | | |
| [0001](0001-microservice-architecture.md) | Microservice architecture | Architecture | Accepted |
| [0002](0002-monorepo.md) | Monorepo | Architecture | Accepted |
| [0003](0003-github-actions-and-docker-compose.md) | GitHub, GitHub Actions and Docker Compose | Architecture | Accepted |
| [0005](0005-nodejs-26-and-fastify.md) | Node.js 26 and Fastify | Architecture | Accepted |
| [0015](0015-discovery-by-name-and-generated-declarations.md) | No service registry: discovery by name, declarations as generated files | Architecture | Accepted |
| [0028](0028-release-generate-and-apply.md) | Releases: generated in CI, applied by one command on the host | Architecture | Accepted |
| **Data and events** | | | |
| [0004](0004-postgres-database-per-service.md) | Postgres, with a database per service | Architecture | Accepted |
| [0007](0007-apache-kafka-for-events.md) | Apache Kafka for asynchronous events | Architecture | Accepted |
| [0010](0010-outbox-with-debezium.md) | Transactional outbox, published by Debezium | Architecture | Accepted |
| [0025](0025-event-contract.md) | The event contract | Architecture | Accepted |
| [0009](0009-sagas-by-orchestration.md) | Sagas, coordinated by orchestration | Architecture | Accepted |
| [0011](0011-cqrs-read-models.md) | CQRS with read models | Architecture | Accepted |
| [0026](0026-file-storage.md) | File storage: a platform service owns files, bytes on a host volume | Architecture | Accepted |
| **Edge, identity and access** | | | |
| [0006](0006-kong-api-gateway.md) | Kong as the API gateway | Architecture | Accepted |
| [0012](0012-token-validation-at-the-gateway.md) | Token validation at the gateway | Architecture | Accepted |
| [0014](0014-keycloak-identity-provider.md) | Keycloak as the identity provider | Architecture | Accepted |
| [0027](0027-browser-session-in-edge-auth.md) | The browser's session is held by edge-auth | Architecture | Accepted |
| [0029](0029-service-identity-and-trust-boundaries.md) | Service identity and trust boundaries on the host | Architecture | Accepted |
| [0021](0021-tenancy.md) | Tenancy | Architecture | Accepted |
| [0022](0022-authorization-with-openfga.md) | Authorization with OpenFGA | Architecture | Accepted |
| **Interfaces** | | | |
| [0023](0023-rest-api-style.md) | REST as the API style | Architecture | Accepted |
| [0008](0008-grpc-for-high-throughput-internal-calls.md) | gRPC for high-throughput internal calls | Architecture | Accepted |
| [0024](0024-react-and-vite-front-end.md) | React and Vite for the front end | Architecture | Accepted |
| **Operations** | | | |
| [0013](0013-configuration-and-secrets.md) | Configuration and secrets | Architecture | Accepted |
| [0016](0016-opentelemetry.md) | OpenTelemetry for observability | Architecture | Accepted |
| [0017](0017-logging.md) | Logging, exception reports and audit records | Convention | Accepted |
| [0018](0018-metric-monitoring.md) | Metric monitoring | Convention | Accepted |
| [0019](0019-growthbook-feature-flags.md) | GrowthBook for feature flags | Architecture | Accepted |
| [0020](0020-circuit-breaker.md) | Circuit breaker on calls to other services | Convention | Accepted |

## Checks

Run from the repository root.

| Command | What it does |
|---|---|
| `node scripts/master-adr-check.mjs` | Fails if a record breaks the format, cites a rule, check, scenario, record or file that does not exist, has no fitness function, has a check that names no rule, or reads as a conversation |
| `node scripts/adr-fitness.mjs` | Rebuilds `fitness-functions.md` (add `--check` to fail when it is out of date) |
| `node scripts/compose-policy.mjs <compose-file>` | Checks a Compose project against the host rules in ADRs 0003, 0013, 0026 and 0029 |
| `node scripts/selftest.mjs` | Runs every check and model, and confirms each one fails on a deliberately broken fixture |

The chassis scripts (`adr-check`, `adr-build`, `adr-trace`, `adr-links`) read `docs/chassis/adr/` only.

`.github/workflows/adr-checks.yml` runs the self-test on every pull request that touches this folder or the scripts. `.github/workflows/spike-nightly.yml` starts both spikes on a GitHub runner each night, runs their tests, and restarts the Docker daemon under the capacity spike; it was written with the fourth review and has not yet run. Every other fitness function is a specification for the chassis, the template or the platform's own CI.

## Ruled on 20 Nov 2026

The review raised four records and five rules, and set out options beside some of them. The owner ruled on all of them on 20 Nov 2026.

| Decision | Ruling | Record |
|---|---|---|
| Where uploaded files live, what owns them, and where a file's visibility is held | Accepted. A platform service, never an application; bytes on a host volume; where a file is placed is the only source of who can see it | 0026 |
| How the browser signs in and holds its session | Accepted. `edge-auth` holds it; the browser gets a cookie | 0027 |
| What a release is, how it is applied and how it is undone | Accepted. A release is a commit that pins every image, cut from one trunk, generated in CI and applied with one command on the host. It is undone by restoring a backup taken behind a shut gateway. Every service in a release is on one chassis major | 0028 |
| What separates services on one host, and who a service may act for | Accepted. Separate networks, per-service credentials, sign-in on Kafka, one shared OpenFGA key. No token exchange in the first release: a service calls another as itself, after checking the person. Keys and call lists are read at start-up | 0029 |
| How a list is paged and filtered by permission | Accepted. Narrow by floors and projects, then check each row | 0022, R-22.14 |
| How an application's screens get inside the shell | Accepted. Built in at release | 0024, R-24.5 |
| Where a platform service's own screens live | Accepted. A package for each platform service, built in like an application's. The shell keeps the file browser | 0024, R-24.10 |
| Who creates accounts, and how a person gets a first password | The platform creates no accounts and issues no passwords. In a deployment Keycloak hands sign-in to Microsoft Entra ID; on a bench or a demonstration the operator makes accounts in Keycloak. A person exists from their first sign-in | 0014, R-14.6 |
| How the operator gets in | Accepted. A shell on the host, and the telemetry and flag screens on loopback, over SSH | 0003, R-03.12 |
| The permission write path (Linear issue OUT-5) | The users service owns people, roles and membership, is the one writer to OpenFGA, and is in the first release. R-22.7 to R-22.11 stand | 0022 |
| How the audit trail is built | From audit records written with each accountable change, not from every event | 0017, R-17.8 |
| Scenarios changed by review | S-7, S-11, S-18 and S-22 confirmed as written. S-19, S-20 and S-21 confirmed, then reworded to follow the rulings on 0029, 0014 and 0028 | scenarios.md |

## Not yet decided

Open on purpose, or not yet worked on. Each record's own "Open questions" section is the full list; this table holds the ones that cross records or decide a next step.

| Topic | State | Record |
|---|---|---|
| How a notification reaches the shell | Not yet worked on. Polling works under the session rules as they are; pushing needs more. It shapes a candidate Notifications service | 0024, 0027 |
| Backup and recovery | The next design to make. Every release applied to a host that holds data is undone by restoring a backup (0028, R-28.11), so nothing after the first install can be applied until it exists. The constraints any design must meet are listed, and until it exists a deleted file's bytes are kept | 0003, 0026, 0028 |
| Personal data: what is stored about a person, for how long, and how it is erased from events, read models and logs | Open on purpose | 0017, 0025 |
| Fields an admin adds to the standard object model | Deferred on purpose | 0023, 0025 |
| The core module of the authorization model: the tenant, people, roles, floors and projects, and which service owns each | The users service owns people, roles and membership. The rest waits on product questions. Set with the domain boundaries. The chassis needs only the fixed names of the relations it checks (0022, R-22.14 and R-22.17), not the module | 0022 |
| How an alert reaches a person | Open | 0018 |
| What the parts not yet chosen cost in memory: an exception tracker, an audit store, alert delivery, the log and trace stores | Open. They need not all be new containers: an exception report is already a log line, audit records can sit in a database on the shared Postgres, and Grafana can send alerts. Priced before the services are scoped | 0003, 0017, 0018 |
| Which stores hold metrics, logs, traces, exception reports and audit records | Open | 0016, 0017, 0018 |
| How a service gets a token for an onward hop or for work with no request | Framed in 0029; the mechanism is the chassis's | 0012, 0029 |
| Kafka's sign-in mechanism on one node | A generated list of users, with a broker restart when the set of services changes, is the simplest that fits, and was partly tested. SCRAM avoids the restart. Either is a user name and a password to a client, so the chassis's events package does not wait on it. To be tried with Kafka Connect and the Node client before the first service consumes | 0029 |
| Which engine runs sagas | The proposed one does not meet R-09.1 as it stands | 0009 |
| A budget for the host's disk | Nothing measured. Each store has its own stop; nothing adds them up | 0003 |
| How an idempotency record is stored | The chassis design for it cannot be built as written | 0023 |
| TLS at the gateway, and certificate renewal | Open. The session cookie needs HTTPS, so the first deployment needs this; the chassis does not | 0006, 0027 |
| How apply takes GrowthBook's first administrator's place before anyone else can | Open. A first install needs it | 0019, 0028 |
| How the platform sends email, for alerts | Open. Accounts no longer need it (0014, R-14.6) | 0018 |
| How soon a person stopped in the organisation's directory loses a session they already have | Open | 0014, 0027 |
| The package scope under which contract packages, the shell's package and the chassis are published, which must not hold the product's name (C-8) | Open. The product definition leaves it to the chassis epic | 0002, 0003 |
| A permanent address for the error types in ADR 0023, R-23.3 | Open. The product definition leaves it to the chassis epic | 0023 |
| What a new deployment is seeded with beyond its tenant id: the root floor. Nobody exists before their first sign-in, the first administrator included (0014, R-14.6; 0028, R-28.18) | Set with the domain boundaries | 0028 |
| Whether the standard object model is a platform service or a set of contract schemas | Set with the domain boundaries | 0023 |
| What happens to an outbox row the broker still refuses | Open, but for size: the chassis refuses a row over the broker's limit in its transaction (R-10.12) | 0010, 0025 |

## What testing settled

| Topic | Result | Evidence |
|---|---|---|
| Whether the host can carry every container chosen | **The infrastructure as run in the spike, yes, with a telemetry image meant for development; the services are an estimate.** 4.2 GiB in use in the kept run, and 4.15 to 4.29 GiB across the three runs in which a container's limit covered swap, with eight service databases and little load, against 8.68 GiB of limits on the spike's long-running containers, 8.18 of them infrastructure, or 8.93 GiB with the one short-lived container that R-03.2 counts. Ten services at an assumed 256 MiB each fit the budget at those limits, with 0.9 GiB over for the parts not yet chosen, and three fit at the vendors' figures. No real service has been measured, and nothing was tried under load | [results.md](evidence/capacity-spike/results.md) |
| Whether Debezium can write the whole envelope as Kafka headers | Yes, including from an outbox under row-level security | [results.md](evidence/capacity-spike/results.md) |
| How Kong hands a request to `edge-auth` and passes on the internal token | One global Lua script; it works against a stand-in for `edge-auth`, and is not a documented pattern | [results.md](evidence/capacity-spike/results.md) |
| A Kafka client that runs on Node.js 26 | `@platformatic/kafka`, against Kafka 4.2 | [results.md](evidence/capacity-spike/results.md) |
| What happens to callers while a service is stopped, restarted or replaced on Compose | 503 from the gateway's health check; 200 again 1 to 2 s after a restart; and between nothing and about half a minute of 503 after a container is replaced, as a deploy does | [results.md](evidence/capacity-spike/results.md) |
| Whether a lost replication slot loses events | No, if published outbox rows are kept. But nothing notices a lost slot by itself: a supervisor has to drop it, and then recovery follows | [results.md](evidence/recovery-spike/results.md) |
| Whether a database outage stops publishing for good | No. The connector reconnected by itself | [results.md](evidence/recovery-spike/results.md) |
| Whether admin ports can be closed to services on one host | Yes for Kafka's controller, Kafka Connect, Keycloak, MongoDB, and Postgres's superuser and replication role | both results pages |
| Whether the event path, the permission write path and sagas hold under failures | Yes, as the rules now stand; each fails when a safeguard is removed. The permission write path's model has one relationship on one row: a row that holds several, as a file with a home and the floors it is published to does, is to be modelled before Files is scoped. The saga models leave out an orchestrator crash, a reply that cannot be read, and two sagas on one thing | [evidence/models/](evidence/models/) |
