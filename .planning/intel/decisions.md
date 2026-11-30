# Decisions (from master ADRs, docs/adr/)

All 29 are Accepted and locked by Harry. Precedence 0. Chassis records (docs/chassis/adr/) were not ingested; chassis ADR numbers cited below are context only. Where a master ADR reverses a chassis record, the master ADR wins and this is not a conflict.

Repository scope (ADR 0002, updated 30 Nov 2026): this repository (Outer-Pale/set-piece-project) holds the platform's services and their contract packages. The service chassis and service template live in Outer-Pale/chassis. Each product application gets its own repository later. Decisions marked "chassis dependency" are implemented in the chassis repository and are external dependencies of the platform build here.

## ADR-0001: Microservice architecture
- source: docs/adr/0001-microservice-architecture.md
- status: locked (Accepted, 19 Nov 2026)
- decision: The platform is built as microservices. Each service is bounded by one domain, owns its data, is deployed by itself, and is reached only through its API and its published events.
- scope: platform architecture, service bounds, data ownership. Reversal cost high.

## ADR-0002: Monorepo
- source: docs/adr/0002-monorepo.md
- status: locked (Accepted, 19 Nov 2026; repository named 30 Nov 2026)
- decision: The platform's services live in one repository, Outer-Pale/set-piece-project, with their contract packages. The chassis has its own repository and each application has its own repository. The monorepo holds the platform's services only. Boundaries must be enforced by tooling (no service imports another's source; each builds, tests and starts alone); CI builds and tests only what changed.
- scope: repository layout, platform services, contract packages, chassis repository (external), application repositories (external)

## ADR-0003: GitHub, GitHub Actions and Docker Compose
- source: docs/adr/0003-github-actions-and-docker-compose.md
- status: locked (Accepted, 19 Nov 2026)
- decision: Code is hosted on GitHub. Build, test and release run on GitHub Actions. The platform runs on Docker Compose (reverses Kubernetes; one host; no availability target promised; egress not enforced; no run-time install of other people's applications in the first release). Keep the chassis runtime contract (one process, health routes, secrets as files, logs to stdout).
- scope: hosting, CI, runtime, deployment target. Revisit if the platform must survive host loss, run-time install of third-party applications is needed, or egress must be enforced.

## ADR-0004: Postgres, with a database per service
- source: docs/adr/0004-postgres-database-per-service.md
- status: locked (Accepted, 19 Nov 2026)
- decision: The store is PostgreSQL. Each service has its own database with its own roles; no service connects to another's database. All databases share one Postgres server. On Compose this means one Postgres container, a pooler, and scripts for databases, roles and backups.
- scope: data store, data ownership. Chassis dependency (data package talks to Postgres).

## ADR-0005: Node.js 26 and Fastify
- source: docs/adr/0005-nodejs-26-and-fastify.md
- status: locked (Accepted, 19 Nov 2026)
- decision: Services run on Node.js 26. The HTTP framework is Fastify, reached through the chassis. Node 26 reaches end of life on 30 Apr 2029.
- scope: runtime, HTTP framework. Chassis dependency (Fastify version and schema library stay with chassis).

## ADR-0006: Kong as the API gateway
- source: docs/adr/0006-kong-api-gateway.md
- status: locked (Accepted, 19 Nov 2026; note 25 Nov 2026 under ruling R-0)
- decision: Kong is the API gateway and does gateway work (TLS, routing, rate limits, proxying). Identity work stays with the platform's own edge-auth service, which Kong calls for each request. Per R-0 (25 Nov): Kong 3.9.x, DB-less, calling edge-auth from pre-function and post-function Lua; open-source Kong has no external-auth plugin. Kong routes are generated from each service's declarations. Revisit when the 3.9 line stops getting patches.
- scope: edge, gateway, routing. To confirm: whether prebuilt open-source images are still published.

## ADR-0007: Apache Kafka for asynchronous events between services
- source: docs/adr/0007-apache-kafka-for-events.md
- status: locked (Accepted, 19 Nov 2026)
- decision: Apache Kafka carries asynchronous events between services, as a single node in Docker Compose without ZooKeeper. Command and audit channels (R2, R3) carry over as topics; per-key parking (R8) stays chassis work. Client choice is a chassis decision (candidates checked 19 Nov: @confluentinc/kafka-javascript, @platformatic/kafka; kafkajs not safe).
- scope: event broker. To confirm: a client that runs on Node 26 in the service image; memory for single-node Kafka beside the other containers.

## ADR-0008: gRPC for high-throughput synchronous internal calls
- source: docs/adr/0008-grpc-for-high-throughput-internal-calls.md
- status: locked (Accepted, 19 Nov 2026)
- decision: gRPC is used for synchronous calls between services where high throughput is needed. JSON over HTTP stays the default for every other synchronous call and for all calls through the gateway. Use the @connectrpc/connect-fastify plugin on the existing Fastify server. Advice recorded: treat as an exception with a measurement test; no service needs it yet; chassis work can wait until the first service passes the test.
- scope: internal synchronous calls. Chassis dependency.

## ADR-0009: Sagas, coordinated by orchestration
- source: docs/adr/0009-sagas-by-orchestration.md
- status: locked (Accepted, 19 Nov 2026)
- decision: An operation that changes data in more than one service is a saga. Every saga is coordinated by orchestration; choreography is not used. No engine named. Orchestrator commands and replies travel through the outbox to Kafka command channels.
- scope: cross-service transactions. Open in chassis: saga guard against half-finished work, participant record for late requests, outcome reporting (findings S12, S13).

## ADR-0010: Transactional outbox, published by Debezium
- source: docs/adr/0010-outbox-with-debezium.md
- status: locked (Accepted, 19 Nov 2026)
- decision: Every service publishes through a transactional outbox. Debezium reads the outbox from Postgres's change log and publishes to Kafka using its outbox event router, via one Kafka Connect process with a connector per service database. Postgres needs logical replication and a replication role per database. Replication slot size needs an alert from day one. A new service is not publishing until its connector is registered.
- scope: event publishing. To confirm: Kafka Connect fits on the host; how a connector is registered at deploy.

## ADR-0011: CQRS with read models for queries across services
- source: docs/adr/0011-cqrs-read-models.md
- status: locked (Accepted, 19 Nov 2026)
- decision: A query needing data from more than one service is answered from a read model built from the owners' events. A plain lookup of one record by id from one other service may be a direct call. Every read model states how stale it may be and has a rebuild path. A read model must still check permission.
- scope: cross-service queries.

## ADR-0012: Token validation at the gateway, with OAuth 2 and OpenID Connect
- source: docs/adr/0012-token-validation-at-the-gateway.md
- status: locked (Accepted, 20 Nov 2026)
- decision: People and clients sign in through OAuth 2 and OpenID Connect. The gateway validates the token on every request from outside; Kong calls the platform's edge-auth service (a Fastify service on the chassis) to validate it and issue a short-lived internal token. Kong's own token plugins are not used. This is in addition to each service checking the internal token (jose, no setting turns it off).
- scope: authentication at the edge. To confirm: how Kong passes a request to edge-auth and forwards the internal token. Revisit when third-party applications call the platform.

## ADR-0013: Configuration from a YAML file, overrides from the environment, secrets from files
- source: docs/adr/0013-configuration-and-secrets.md
- status: locked (Accepted, 20 Nov 2026)
- decision: Settings come from a YAML file at a local path outside the code. Environment variables may override a non-secret setting, validated against the same schema. Secrets come from files mounted by Compose under /run/secrets/, never environment variables. Overrides refused for secret settings; invalid override stops start-up; config describe shows the source of each value.
- scope: configuration, secrets. Chassis dependency (config loader).

## ADR-0014: Keycloak as the identity provider
- source: docs/adr/0014-keycloak-identity-provider.md
- status: locked (Accepted, 20 Nov 2026)
- decision: Keycloak is the identity provider. It holds accounts, runs sign-in and issues the tokens the gateway validates. Services never talk to it.
- scope: identity. To confirm: the host can carry Keycloak with everything else.

## ADR-0015: No service registry: discovery by name, declarations as generated files
- source: docs/adr/0015-discovery-by-name-and-generated-declarations.md
- status: locked (Accepted, 20 Nov 2026)
- decision: There is no service registry. A service is found by its Compose name. Each service's declarations are a generated file, exported by the chassis at build time (chassis declarations export); the release step reads every service's file and generates Kafka topics and access rules, Debezium connectors, Kong routes and token audiences. The set of services is fixed at release. Applications in their own repositories must have their files collected by the release step.
- scope: discovery, declarations, release generation. Revisit when applications are installed at run time or the platform spans hosts.

## ADR-0016: OpenTelemetry for observability
- source: docs/adr/0016-opentelemetry.md
- status: locked (Accepted, 20 Nov 2026)
- decision: Services produce logs, metrics and traces through OpenTelemetry and send OTLP to an OpenTelemetry Collector (one container on Compose). Use @fastify/otel, registered inside the chassis. Where telemetry is stored is not decided here.
- scope: observability. Chassis dependency.

## ADR-0017: Logging, exceptions and audit
- source: docs/adr/0017-logging.md
- status: locked (Accepted, 20 Nov 2026)
- decision: Every service writes structured JSON to stdout with fixed fields (time, level, msg, service, tenant, trace_id, span_id, correlation_id, event); the Collector forwards it. The gateway mints the correlation id and never trusts a caller's. Secrets and personal data are removed. Only unexpected failures are reported as exception reports (one error-level log line with a fingerprint). The audit trail is built from published events, not logs; refused checks and sensitive reads are audited through the outbox. Services never create their own logger.
- scope: logging, exception reporting, audit. Open: exception tracker and audit store, log retention and personal data, tenant field naming, correlation-id header name.

## ADR-0018: Metric monitoring
- source: docs/adr/0018-metric-monitoring.md
- status: locked (Accepted, 20 Nov 2026)
- decision: Every service measures rate, errors and duration (OTel HTTP metric names) plus outbox depth, parked messages, view age, permission check duration, database pool usage and event-loop delay; add Debezium connector lag, replication slot size and Kafka consumer lag. Targets per platform service: non-failing share at the gateway and p95 response time per route group, over a rolling four weeks, set from measured performance and never 100%, kept as Prometheus-format rule files in the repository. Metrics go to one store viewed in Grafana (VictoriaMetrics per chassis record, not changed here). Labels never include an id or tenant unless values are few and known.
- scope: metrics, targets. Open: dashboards.

## ADR-0019: GrowthBook for feature flags
- source: docs/adr/0019-growthbook-feature-flags.md
- status: locked (Accepted, 20 Nov 2026)
- decision: GrowthBook, self-hosted (with MongoDB), is the feature-flag system. The chassis wraps the SDK once; services never import it. A flag check never fails a request; a flag is not a permission; holds no secret; targets only tenant and opaque person id; each flag has an owner and a removal date.
- scope: feature flags. Chassis dependency. To confirm: host can carry GrowthBook and MongoDB.

## ADR-0020: Circuit breaker on calls to other services
- source: docs/adr/0020-circuit-breaker.md
- status: locked (Accepted, 20 Nov 2026); resolved: Harry confirmed on 30 Nov 2026 that the breaker is ON BY DEFAULT for every target, as the record is written
- decision: Calls from one service to another go through a circuit breaker in the chassis outbound client (cockatiel), one breaker per target, on by default. Counts network errors and 502/503/504, not 4xx. An open breaker answers 503, reported once. Breaker settings for services every request needs (such as permission check) are stated explicitly. Starting thresholds (failure rate, calls measured over, pause before retry) are not yet set and are to be confirmed before building on it. Resolved: the "Assumed" section of the source record (on by default versus switched on per target) was settled by Harry on 30 Nov 2026 in favour of on by default. This deviates from chassis ADR 0016 part 16.4 (off by default), which is context only. The source file's Status line still carries the wording "one reading is assumed"; the confirmation is recorded here and in the conflicts report.
- scope: outbound calls. Chassis dependency.

## ADR-0021: Tenancy
- source: docs/adr/0021-tenancy.md
- status: locked (Accepted, 20 Nov 2026)
- decision: A tenant is one organisation with an opaque, immutable id; it is the isolation boundary. One organisation per deployment for now, tenant id everywhere anyway. Tenant from the verified token only; tenant id leads every primary and unique key on tenant-owned tables; row-level security on every tenant-owned table; services connect as a role that does not own tables or bypass RLS; tenant attribute on events; tenant on logs and spans; tenant inside the signed internal token. Reserved platform tenant for deployment-owned data. The floor is business logic above the chassis, an access scope inside a tenant. Cross-tenant work runs once per tenant through a chassis helper.
- scope: tenancy, data isolation. Reversal cost high. Open: chassis tables under RLS; telemetry field naming.

## ADR-0022: Authorization with OpenFGA
- source: docs/adr/0022-authorization-with-openfga.md
- status: locked (Accepted, 20 Nov 2026)
- decision: OpenFGA decides every permission. A service asks through the chassis; the person is always the verified caller. Checks go straight to OpenFGA; only the permissions service writes. A check that cannot be made is refused. No role or group checks in service code. Revokes before the transaction opens; grants after commit with outbox fallback; versioned grants/revokes; grant/revoke events published; refused checks audited at most once a minute per person, action and thing; every kind of thing relates to a tenant.
- scope: authorization. Open: everything in Linear issue OUT-5 (write path, read-only client limit).

## ADR-0023: REST as the API style
- source: docs/adr/0023-rest-api-style.md
- status: locked (Accepted, 20 Nov 2026)
- decision: Service APIs are REST with JSON, for every outside call and by default between services. Conventions: major version in path /v1/, additive-only within a major, Problem Details (RFC 9457) errors, Idempotency-Key on mutations, ETag/If-Match, cursor pagination, deadline propagation (504), 202 plus pollable resource, camelCase JSON, UTC timestamps, opaque ids, /v1/plural-noun/id, OpenAPI generated from code, committed and checked in CI.
- scope: API style. Open: idempotency record (X4), paginated plus permission-filtered lists (M5).

## ADR-0024: React and Vite for the front end
- source: docs/adr/0024-react-and-vite-front-end.md
- status: locked (Accepted, 20 Nov 2026)
- decision: The front end is written in React and built with Vite, as a single-page application calling the REST APIs through the gateway.
- scope: front end. Open: how the browser signs in and holds its session (browser-held tokens or a server-side Fastify helper), routing, data fetching, state, component library, front-end testing.

## ADR-0025: The event contract
- source: docs/adr/0025-event-contract.md
- status: locked (Accepted, 20 Nov 2026)
- decision: Every event is a CloudEvents event with chassis-set attributes (tenant, actor, aggregate version, correlation and causation id, partition key, trace context, optional reserved scope). Three message kinds: event, command, audit record. JSON data with JSON Schema generated from code, published in each service's contract package; no schema registry; validated before commit and on receipt. Within a version only additions; breaking changes are a new version beside the old; CI checks against earlier schemas. Every change published with gapless version numbers; each event type declares notification or state kind. Transport is Kafka headers via Debezium.
- scope: event contract. To confirm: Debezium can write every envelope attribute as a header. Reversal cost high.

## ADR-0026: Testing strategy
- source: docs/adr/0026-testing-strategy.md
- status: locked (Accepted, 20 Nov 2026)
- decision: Five layers: unit (Vitest), integration (real Postgres, Kafka, OpenFGA, Keycloak in containers), contract (generated API and event schemas compared with committed ones in CI), conformance (one chassis-supplied suite run by every service, each check proven against a deliberately broken example), end to end (Playwright, few journeys). Not yet: load testing, consumer-driven contract tests, mutation testing beyond chassis. Route tests use Fastify inject with real signed test tokens.
- scope: testing. Chassis dependency (conformance suite, testing package). Open: 144 of 291 chassis-derived requirements name no test; which E2E journeys.

## ADR-0027: Release and versioning
- source: docs/adr/0027-release-and-versioning.md
- status: locked (Accepted, 20 Nov 2026)
- decision: Semantic versions for chassis and services. The chassis is released as versioned packages from its own repository to GitHub Packages; it supports its current and previous major; upgrades arrive as automated pull requests, one per repository. A platform release names the exact version and image of every service. Images tagged by content (never latest) and signed at build; Compose files name the exact image. Change notes generated. One shared GitHub Actions workflow for every service.
- scope: release, versioning. Open: how a release reaches the host, migration ordering against deploy and undo, whether the release step refuses an unsigned image.

## ADR-0028: Health checks and graceful shutdown
- source: docs/adr/0028-health-checks-and-graceful-shutdown.md
- status: locked (Accepted, 20 Nov 2026)
- decision: Option A. Every service has chassis-supplied alive and ready routes (ready also checks declared dependencies). Compose uses the ready route as the container health check and orders start-up by it; Kong uses it to choose instances. On stop signal a service drains (reports not ready, stops new requests, finishes in-progress within a limit, stops consumers, closes connections, flushes telemetry, exits); Compose waits longer than the drain.
- scope: health, shutdown. Chassis dependency. To confirm: open-source Kong health-checks upstreams. Open: X9, X10.

## ADR-0029: Alerting
- source: docs/adr/0029-alerting.md
- status: locked (Accepted, 20 Nov 2026)
- decision: Alerts are defined and sent by Grafana, with rules as files in the repository. One check runs from outside the host. Every alert names what is wrong and what to do. Day-one alerts: platform unreachable from outside; Debezium connector stopped or replication slot growing; parked messages; read model past stated staleness; circuit breaker open; error rate or response time past target; low disk space.
- scope: alerting. Open: which outside check, where notifications go, thresholds.
