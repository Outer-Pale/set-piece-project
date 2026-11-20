# Service chassis · requirements derived from the decision records

Derived on 18 Nov 2026 from the records in `docs/chassis/adr/`. Each row restates one thing a record decided, in a form that can be tested. Nothing here is a new decision: if a row and its record disagree, the record wins and the row is wrong.

- **Source** is the record's section, numbered sub-decision or rule id. `node scripts/adr-trace.mjs` checks that every source exists, that every record and every numbered sub-decision has at least one requirement, and that ids are unique.
- **Verified by** is the check the record itself names. "None named" means the record states the rule but no test for it; those rows are listed by the trace script as gaps.
- Rows marked ⚠ restate a rule that the review found to conflict with another record. See `epics/E01-design-the-service-chassis/notes/adr-review-findings.md`.

## ADR 0001 · Runtime and deployment target

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0001-01 | Decision | Manifests and charts MUST use only portable Kubernetes APIs: Deployments, Services, Ingress or Gateway API, NetworkPolicy, Secrets and RBAC. | None named |
| REQ-0001-02 | Decision · runtime contract, Process | A service runs one process per container, stops on SIGTERM, drains within a grace period and exits non-zero on a fatal error. | Conformance: SIGTERM drains with no 5xx (ADR 0018, Health) |
| REQ-0001-03 | Decision · runtime contract, Health | A service serves `/livez` (process only) and `/readyz` (process and dependencies), and may serve `/startupz`. | Conformance: `/livez` green while `/readyz` red with the database cut |
| REQ-0001-04 | Decision · runtime contract, Config | Non-secret config comes from a mounted ConfigMap file, validated at start; environment variables carry only chart-set runtime settings. | CI validates the rendered ConfigMap against the schema (ADR 0014, K-4) |
| REQ-0001-05 | Decision · runtime contract, Secrets | A service reads secrets only from files under `/run/secrets/augur/`, never from environment variables. | Skeleton (ADR 0014): no secret in `/proc/<pid>/environ` |
| REQ-0001-06 | Decision · runtime contract, Logs and telemetry | A service writes structured JSON logs to stdout and sends OTLP to `OTEL_EXPORTER_OTLP_ENDPOINT`. | None named |
| REQ-0001-07 | Decision · runtime contract, Filesystem | A service container has a read-only root filesystem, a non-root user and a writable `/tmp` only. | Admission policy (ADR 0019, 19.4) |
| REQ-0001-08 | Decision · runtime contract, Network | A service listens on one port and declares all egress. | Skeleton: NetworkPolicy blocks undeclared egress |
| REQ-0001-09 | Consequences · Confirm in the walking skeleton | An installer bound to a namespace Role can create and remove an app in its namespace and is refused elsewhere. | Skeleton check of the same name |
| REQ-0001-10 | Consequences · Confirm in the walking skeleton | From a clean checkout, one command brings up the platform locally on k3d. | Skeleton check of the same name |
| REQ-0001-11 | Consequences | Secrets encryption at rest and a NetworkPolicy controller are on in every supported distribution. | Skeleton: k3d and k3s with both on |

## ADR 0002 · Language toolchain

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0002-01 | 2.1 | Services run `.ts` files directly under Node 26 type stripping, with no build step, and are type-checked with `tsc --noEmit`. | Skeleton: a service runs from `.ts` in the production image |
| REQ-0002-02 | 2.1 | Service code uses erasable TypeScript syntax only (no enums, parameter properties, runtime namespaces or decorators). | Skeleton: `tsc --noEmit` with `erasableSyntaxOnly` rejects an enum in CI |
| REQ-0002-03 | 2.2 | Published chassis packages MUST ship JavaScript plus `.d.ts` files, ESM only, built by `tsc`. | publint and `@arethetypeswrong/cli` gates |
| REQ-0002-04 | 2.2 | Each package's public surface is recorded in an API Extractor report, and an unreported change fails CI. | API Extractor report in CI |
| REQ-0002-05 | 2.3 | All repos take TypeScript settings from the shared tsconfig package, including `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. | None named |
| REQ-0002-06 | 2.4 | The package manager is pnpm 12 with `strictDepBuilds` and an explicit `allowBuilds` list. | None named |
| REQ-0002-07 | 2.5 | Setpiece uses pnpm workspaces with Turbo for affected-only tasks; the chassis repo uses `pnpm -r`; application repos use plain pnpm. | None named |
| REQ-0002-08 | 2.6 | Lint is ESLint 10 flat config with typescript-eslint, plus Prettier, published as the shared eslint-config package. | None named |
| REQ-0002-09 | 2.7 | `.node-version`, `engines.node` (`>=26.0.0 <27`, engine-strict) and the Dockerfile `FROM` agree on the Node version. | Conformance check that fails when they disagree |
| REQ-0002-10 | Consequences | A dependency must work on Node 26 under ESM, without decorators and without a run-time TypeScript transform. | None named |

## ADR 0003 · Service topology

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0003-01 | T-1 | A service owns its data privately and exposes one versioned API plus its published events. | Skeleton (ADR 0010): `<svc>_app` can't read another service's database |
| REQ-0003-02 | T-2 | A new service names its one domain and the language it owns; a split inside a domain names a force. | None named |
| REQ-0003-03 | T-3 | Applications run as separate services from the platform and from each other, in their own repos. | None named |
| REQ-0003-04 | T-4 | Services share no code beyond the chassis and published contract packages, inside Setpiece too. | dependency-cruiser `forbidden` rules (ADR 0018, 18.4) |
| REQ-0003-05 | T-5 | Setpiece holds the platform services and their contract packages; each application has its own repo; the chassis has its own repo. | None named |
| REQ-0003-06 | T-6 | A synchronous call chain on a request path is at most one hop deep past the edge and the first service. | None named |
| REQ-0003-07 | T-7 | In Setpiece no service imports another's source; each has its own database and DB roles, and builds, tests, boots, versions and deploys alone. | dependency-cruiser or ESLint boundary rules; per-service CI |
| REQ-0003-08 | T-8 | Every platform service stays deployable alone even when released together. | None named |

## ADR 0004 · Chassis, template and how upgrades reach services

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0004-01 | 4.1 | Non-domain code that two services would both hold lives in the chassis or shared config, never in the template (C-1). | None named |
| REQ-0004-02 | 4.1 | The chassis holds no domain types; shared contracts live in contract packages owned by the producer (C-2). | None named |
| REQ-0004-03 | 4.2 | The chassis ships as modular packages on one shared version (changesets `fixed` group). | None named |
| REQ-0004-04 | 4.2 | No chassis entry point uses `export *`, and an export missing from the API Extractor report fails CI. | API Extractor in CI |
| REQ-0004-05 | 4.3 | A service's whole bootstrap is one `defineService()` call in `src/main.ts`. | None named |
| REQ-0004-06 | 4.3 | A missing required dependency or setting stops startup; it never logs a warning and continues. | Conformance: startup fails listing all errors (ADR 0018, Config) |
| REQ-0004-07 | 4.3 | No environment variable switches off verification. | Conformance, Identity area |
| REQ-0004-08 | 4.4 | The template is rendered and updated with Copier, with a `platform` target (a service folder and a contract package in Setpiece) and an `app` target (a whole repo). | Skeleton: `copier update` brings a service to a new version with no manual edits |
| REQ-0004-09 | V-1 | A breaking public API change or a changed default behaviour is a chassis major. | API Extractor report diff |
| REQ-0004-10 | V-2 | A deprecated export warns for at least one minor release before a major removes it. | None named |
| REQ-0004-11 | V-3 | Every chassis major ships codemods, an upgrade note and a matching template tag. | None named |
| REQ-0004-12 | V-4 | Renovate groups all chassis packages into one PR per repo; minor and patch may automerge on green, majors wait for approval. | Skeleton: Renovate brings a service to chassis 0.2.0 |
| REQ-0004-13 | V-5 | A service more than one chassis major behind fails the conformance suite. | Conformance: Chassis version |
| REQ-0004-14 | V-6 | Contract packages are versioned separately from the chassis by their owners. | None named |
| REQ-0004-15 | 4.5 | Release artefacts are signed and pinned. | ADR 0019 checks |

## ADR 0005 · HTTP framework and API contract style

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0005-01 | 5.1 | Services never call `fastify()`; the chassis builds the Fastify 5 instance from `http({ routes })`. | None named |
| REQ-0005-02 | 5.1 | Chassis server defaults: `requestTimeout` 30 s, `connectionTimeout` 10 s, `bodyLimit` 1 MiB, `return503OnClosing` on, `keepAliveTimeout` above the ingress idle timeout. | None named |
| REQ-0005-03 | 5.1 | `trustProxy` is only the ingress CIDR from config, never `true`. | None named |
| REQ-0005-04 | 5.1 | The request id is the W3C trace id; a client's `x-request-id` is never trusted. | Conformance: `traceparent` continuity |
| REQ-0005-05 | 5.2 | Route, event and config schemas are written in TypeBox 1.x and are JSON Schema 2020-12 documents. | Skeleton: Fastify validates TypeBox 1.x 2020-12 output correctly |
| REQ-0005-06 | H-1 | Every route declares schemas for params, query, body and each response code, or the chassis refuses to register it. | None named |
| REQ-0005-07 | H-2 | OpenAPI 3.1 is generated to `contracts/<service>/openapi.yaml`, committed, and CI fails on drift. | CI drift check |
| REQ-0005-08 | H-3 | `oasdiff breaking` runs against the last release; a breaking change needs a new major path. | oasdiff in CI |
| REQ-0005-09 | H-4 | Spectral lints the spec against the platform ruleset (naming, problems, pagination). | Spectral in CI |
| REQ-0005-10 | H-5 | ⚠ Clients are generated with `openapi-typescript` and published as the service's contract package; services call each other only through these. (The `@setpiece` scope conflicts with ADR 0019, 19.1.) | None named |
| REQ-0005-11 | H-6 | OpenAPI stays at 3.1 until `openapi-typescript`, Spectral and `oasdiff` all support 3.2. | None named |
| REQ-0005-12 | 5.3 | Contracts are code-first: the route schemas are the source, and an API change needs a changeset that names it. | None named |

## ADR 0006 · Identity provider and token model

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0006-01 | 6.1 | The identity provider is Keycloak, with realm settings provisioned as code: `at+jwt` on for every client, an audience mapper per client, the `organization` scope. | Skeleton: a Keycloak ID token is rejected (`typ`) |
| REQ-0006-02 | 6.2 | The edge verifies the Keycloak token once and mints a per-audience, 60-second, EdDSA-signed `at+jwt` internal token carrying `sub`, `client_id`, `tenant`, `scope`, `act`, `jti` and `iat`. | Skeleton: a token for service A is rejected by service B |
| REQ-0006-03 | 6.2 | The edge is Envoy Gateway plus an `edge-auth` service on the chassis, called through external authorization. | Skeleton: Envoy forwards the token minted by `edge-auth` |
| REQ-0006-04 | I-1 | Every route needs a verified token unless it declares `public: true`, and public routes are listed in the OpenAPI document. | Conformance: no token on a non-public route gives 401 |
| REQ-0006-05 | I-2 | Verification pins `typ`, the algorithm list, exact issuer, this service as audience, the required claims, a maximum token age and 30 s clock tolerance. | Skeleton: an HS256 token signed with the public key is rejected |
| REQ-0006-06 | I-3 | The verified caller is a frozen, typed `req.caller`; the edge strips `x-user-*`, `x-augur-*` and forwarded-identity headers from outside requests; the chassis reads its own headers only on a request with a valid internal token; no code reads identity from headers. | Conformance: a forged `x-user-id` is ignored |
| REQ-0006-07 | I-4 | No configuration or environment variable turns verification off; tests mint real tokens against a test JWKS. | None named |
| REQ-0006-08 | I-5 | JWKS comes from `createRemoteJWKSet` with its defaults; a JWKS fetch failure gives 503, not 401. | None named |
| REQ-0006-09 | I-6 | Outbound calls get a token for the target audience from the token source; a service never forwards its inbound token. | None named |
| REQ-0006-10 | I-7 | Signing keys are Ed25519 with a `kid`, mounted as secret files, and a next key is published before use. | None named |

## ADR 0007 · Tenancy model

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0007-01 | Decision · What a tenant is | A tenant is a Keycloak Organization; its id is an opaque, immutable string; a token never carries two tenants. | None named |
| REQ-0007-02 | Decision · Request context | `req.caller.tenant` comes only from the verified token; no header or query parameter can set it. | None named |
| REQ-0007-03 | Decision · Tables | Every tenant-owned table has `tenant_id text not null` leading its primary and unique keys; global tables are marked `-- augur:global` and listed. | Conformance: every table has a leading `tenant_id` and RLS, or is marked global |
| REQ-0007-04 | Decision · Database enforcement | Every tenant-owned table has row-level security on `tenant_id = current_setting('augur.tenant_id')`, set per transaction by `db.tx`. | Conformance: a query with no `WHERE` returns one tenant's rows only |
| REQ-0007-05 | Decision · Database roles | Services connect as a role that is not the table owner and has no `BYPASSRLS`. | Conformance: the service role isn't the owner |
| REQ-0007-06 | Decision · Cache keys | Cache keys are prefixed `t:<tenant>:` and object keys `<tenant>/`. | None named |
| REQ-0007-07 | Decision · Events | Every event carries the CloudEvents extension `tenantid`, set by the outbox from the transaction's tenant; the tenant never travels as OpenTelemetry baggage. | Conformance: an event's `tenantid` equals its producing transaction's tenant |
| REQ-0007-08 | Decision · Logs, traces, metrics | Every span and log line carries the tenant attribute, set by the chassis. | None named |
| REQ-0007-09 | Decision · Floors | A floor is an access scope handled by `can()`, never an isolation boundary. | None named |

## ADR 0008 · Authorization interface and engine

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0008-01 | Decision · The interface services use | Services check permissions only through `ctx.can`, `ctx.allowed` and `ctx.which`; the chassis calls OpenFGA directly for checks. | Skeleton: p95 of `can()` under 10 ms in cluster |
| REQ-0008-02 | Z-1 | The subject of a check is always the verified `req.caller`; callers never pass a user. | None named |
| REQ-0008-03 | Z-2 | Every relation a service checks is declared in its `defineService` declarations; an undeclared relation fails startup. A view's owner may check, never write, relations on the owning service's types. | Conformance: Declarations |
| REQ-0008-04 | Z-3 | The chassis refuses a check where the resource's tenant differs from the caller's, and the model grants nothing across tenants. | Conformance: a cross-tenant check is denied even when a tuple exists |
| REQ-0008-05 | Z-4 | No role, scope or group check, and no direct `@openfga/sdk` import, in service code. | ESLint rule (ADR 0018, 18.4) |
| REQ-0008-06 | Z-5 | If OpenFGA is unreachable or times out, the request fails with 503 and is never allowed. | Conformance: OpenFGA down gives 503 |
| REQ-0008-07 | Z-6 | Decisions are memoised within one request only. | None named |
| REQ-0008-08 | Z-7 | Lists use `which()` or `BatchCheck`, never N single checks. | None named |
| REQ-0008-09 | Z-8 | App OAuth scopes are a coarse gate at the edge and never replace `can()`. | None named |
| REQ-0008-23 | Z-9 | A refused check is recorded as an audit event by the chassis, in its own short transaction, at most once per actor, action and object per minute. | Skeleton (ADR 0025): a refused permission check appears in the trail |
| REQ-0008-10 | Decision · Consistency | Checks on relations declared sensitive, and checks after the request asked for a tuple change, use `HIGHER_CONSISTENCY`; others use `MINIMIZE_LATENCY`. | Skeleton: a revoke then a check on newly added content is denied |
| REQ-0008-11 | W-1 | A service asks for tuple changes only for objects of its own types, only through the chassis, and holds no credential that can write to OpenFGA. | Skeleton: a service's own OpenFGA credential cannot write a tuple |
| REQ-0008-12 | W-2 | A revoke is a direct call to the permissions service before the database transaction opens and fails the request if refused; a grant is a direct call after the commit, falling back to an outbox command; the chassis makes no network call while a transaction is open. | Skeleton: a revoke that the permissions service refuses fails the request |
| REQ-0008-13 | W-3 | The permissions service refuses a tuple whose object type the calling service does not own. | Skeleton: a write of another service's type is refused |
| REQ-0008-14 | W-4 | (Proposed) The owning service checks with `can()` that the caller may change the permission before asking for the change. | None named |
| REQ-0008-21 | W-5 | (Proposed) The permissions service reconciles tuples against the tuples each service expects for its own types, repairs drift and reports it. | None named |
| REQ-0008-22 | W-6 | (Proposed) A service's access to OpenFGA is read-only, enforced in front of OpenFGA. | Skeleton: a service's own OpenFGA credential cannot write a tuple |
| REQ-0008-24 | W-7 | Every grant and revoke carries the version of the aggregate change that caused it, and the permissions service drops a write older than the last it applied. | None named |
| REQ-0008-25 | W-8 | The permissions service publishes an event for every grant and revoke it applies, with the actor. | None named |
| REQ-0008-26 | W-9 | A permission refusal inside a message handler drops the message with an audit record; it is not parked and not reported as a failure. | None named |
| REQ-0008-15 | M-1 | Shared platform types (`tenant`, `floor`, `user`, `app`) live in the platform's base module in Setpiece. | None named |
| REQ-0008-16 | M-2 | Each service owns one model module for its types, shipped in its repo. | None named |
| REQ-0008-17 | M-3 | A deploy Job composes the model and publishes the `authorization_model_id`; services pin that id and never use "latest". | Skeleton: a new app module composes and deploys without touching other services |
| REQ-0008-18 | M-4 | Each module has `fga model test` questions in CI, including a cross-tenant denial. | `fga model test` in CI |
| REQ-0008-19 | M-5 | There is one OpenFGA store per deployment. | None named |
| REQ-0008-20 | Decision · Running OpenFGA | OpenFGA runs on Postgres with at least two replicas, in its own database and role. | None named |

## ADR 0009 · Synchronous API conventions

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0009-01 | 9.1 | The API major version is in the path (`/v1/…`); within a major only additive changes are allowed; a new major runs beside the old for at least one platform release. | Spectral: path majors; oasdiff |
| REQ-0009-02 | 9.2 | Every error is an RFC 9457 problem sent as `application/problem+json`, with a stable `type` URI listed in OpenAPI, `code`, `retryable` and `errors[]`, and never `tenant`. | Conformance: Problem shape; Spectral: problem responses on every route |
| REQ-0009-03 | 9.2 | An unknown error becomes a 500 with no internal detail. | None named |
| REQ-0009-04 | R-1 | Every POST or PATCH that creates or changes something accepts `Idempotency-Key`, declared `required` or `optional` per route. | None named |
| REQ-0009-05 | R-2 | ⚠ The chassis stores the key, a request hash and the response in the service's own database, inside the handler's transaction, for 24 hours. (See findings on R-3.) | None named |
| REQ-0009-06 | R-3 | Same key and request replays the stored response; same key with a different request gives 422; same key while the first is running gives 409; a missing required key gives 400. | Conformance: idempotent replay, 422 and 409 |
| REQ-0009-07 | R-4 | The outbound client generates one key per logical call, reuses it across retries, and never retries a POST or PATCH without one. | Conformance: the outbound client refuses to retry a POST without a key |
| REQ-0009-08 | C-1 | Reads of an aggregate return `ETag` equal to the aggregate version, the root row's version kept by the aggregate helper. | None named |
| REQ-0009-09 | C-2 | Updates and deletes of an aggregate need `If-Match`: missing gives 428, mismatch gives 412, and the check and update are one SQL statement. | Conformance: `If-Match` gives 412 and 428 |
| REQ-0009-10 | 9.5 | Every list is cursor-paginated from its first version with `pageSize` and `pageToken`, returns `items[]` and a signed opaque `nextPageToken`, and gives no total count by default. | Spectral: pagination parameters on every list |
| REQ-0009-11 | 9.6 | The deadline travels as `x-augur-timeout-ms`, a relative budget set by the edge, turned into an `AbortSignal`, passed on minus a margin, and stripped from client requests at the edge. | Skeleton (ADR 0016): a 100 ms deadline stops a slow downstream within about 150 ms |
| REQ-0009-12 | 9.6 | A request arriving with no budget left gets 504 with `retryable: false`; 503 is kept for an unavailable dependency. | Conformance: an exhausted deadline gives 504 |
| REQ-0009-13 | 9.7 | JSON names are camelCase, times are RFC 3339 UTC strings, ids are opaque strings, paths are `/v1/<plural-noun>/{id}` with `:verb` custom actions. | Spectral ruleset |
| REQ-0009-14 | 9.7 | Long operations return 202 with a pollable operation resource; rate limiting returns 429 with `Retry-After`. | None named |
| REQ-0009-15 | 9.3 | The idempotency behaviour follows IETF Idempotency-Key draft-08. | None named |
| REQ-0009-16 | 9.4 | The `ETag` version is the same aggregate version that events carry. | None named |

## ADR 0010 · Data store, isolation, access and migrations

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0010-01 | 10.1 | The store is PostgreSQL 18, the same major in development, CI and production. | Integration tests on Postgres 18.7 |
| REQ-0010-02 | 10.2 | Postgres runs on Kubernetes under CloudNativePG, with databases and roles declared by CRDs and backups through the Barman Cloud plugin. | Skeleton: a restore from backup brings back a working service |
| REQ-0010-03 | 10.3 | Each service has its own database on a shared cluster; OpenFGA and Keycloak each have their own. | Skeleton: `<svc>_app` can't read another service's database |
| REQ-0010-04 | 10.3 | Each service has an `_owner` role that owns objects and runs migrations, and an `_app` role with DML only, no DDL, no `BYPASSRLS` and no access to other databases; `PUBLIC` is revoked. | Skeleton: `<svc>_app` can't skip RLS |
| REQ-0010-05 | 10.4 | The driver is `pg`. | None named |
| REQ-0010-06 | 10.5 | The query layer is Kysely; table types are generated from the migrated database, committed, and CI fails if they differ. | CI type-regeneration check |
| REQ-0010-07 | D-1 | Migrations are numbered `.sql` files, immutable once released, additive-only within an API major. | Additive-only migration gate |
| REQ-0010-08 | D-2 | Each migration runs in its own transaction with `lock_timeout = '5s'` and a statement timeout; a file marked `-- augur:no-transaction` runs alone. | Skeleton: `CREATE INDEX CONCURRENTLY` runs through a no-transaction migration |
| REQ-0010-09 | D-3 | Migrations run as `<svc>_owner` in a Kubernetes Job before new pods roll out; services never migrate on startup. | None named |
| REQ-0010-10 | D-4 | A destructive change ships in a later release than the code that stopped using it. | None named |
| REQ-0010-11 | D-5 | squawk lints every migration in CI with the four named rules on. | squawk in CI |
| REQ-0010-12 | D-6 | Every tenant-owned table gets `tenant_id` and its RLS policy in the migration that creates it. | Conformance check (ADR 0007) |
| REQ-0010-13 | 10.7 | `db.tx(ctx, fn)` is the only way to query; it sets the tenant and a statement timeout from the remaining deadline, and commits. | Skeleton: two tenants' concurrent transactions never see each other's `augur.tenant_id` under pooling |
| REQ-0010-14 | 10.7 | Services connect through the CloudNativePG `Pooler` in transaction mode and use no session features. | None named |
| REQ-0010-15 | 10.7 | Primary keys default to `uuidv7()`. | None named |
| REQ-0010-16 | 10.7 | No `new Pool`, no `pg` import and no `sql.raw` outside the chassis database package. | ESLint rule (ADR 0018, 18.4) |
| REQ-0010-17 | 10.8 | Integration tests run on a real Postgres container with the real roles and RLS; a missing container runtime fails the run. | None named |
| REQ-0010-18 | 10.6 | The migration tool is node-pg-migrate, used through the chassis. | None named |

## ADR 0011 · Messaging broker

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0011-01 | Decision | The broker is NATS JetStream, and only the chassis events package imports the NATS client. | Lint rule (ADR 0012, O-1) |
| REQ-0011-02 | Decision · Configuration, Streams | Each service has an `EV_<SVC>` stream on `ev.<svc>.<aggregate>.<verb>.<aggregateId>`, a `CMD_<SVC>` stream on `cmd.<svc>.>` and an `AUDIT_<SVC>` stream on `audit.<svc>.>`. | None named |
| REQ-0011-03 | Decision · Configuration, Retention | Stream retention is stated per stream, 30 days by default. | Skeleton: a consumer replays from a stream sequence after a wipe of its view |
| REQ-0011-04 | Decision · Configuration, Consumers | Each subscribing service has a durable pull consumer per stream, partitioned by aggregate id, one pinned worker per partition, `MaxAckPending` 1. | Skeleton: killing the pinned worker hands over without loss |
| REQ-0011-05 | Decision · Configuration, Redelivery | A message is retried at most 5 times with backoff `[1s, 5s, 30s, 2m]`, then parked by the chassis. | Skeleton: one aggregate's poison message parks that aggregate only |
| REQ-0011-06 | Decision | A parked key holds its later messages behind it in order, and redrive delivers them in order. | Skeleton: later events queue behind it and redrive delivers all in order |
| REQ-0011-07 | Decision · Configuration, Security | Each service has its own NATS user, may publish only on `ev.<own-svc>.>`, `audit.<own-svc>.>` and `cmd.<target>.>` for targets it declares, and may subscribe only to streams it declares. | Skeleton: publishing on another service's subject is refused by NATS |
| REQ-0011-08 | Decision · Configuration, Commands | The receiver owns its command channel: commands go on `cmd.<target-svc>.<command>.<key>` in the target's stream, ordered and parked per key like events. | None named |
| REQ-0011-09 | Decision · Configuration, Deployment | NATS runs from the official Helm chart: 3 replicas with file storage on more than one node, 1 replica on a single node. | None named |

## ADR 0012 · Outbox, inbox and the event envelope

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0012-01 | 12.1 | The envelope is CloudEvents 1.0.2 in binary mode over NATS, defined as a TypeBox schema in the chassis. An event carries every listed attribute, with the actor in the auth context attributes `authtype` and `authid`; a command and an audit record carry no `aggregateversion`; `scope` is optional and reserved for the platform layer. | Tested against the official CloudEvents JSON Schema |
| REQ-0012-02 | O-1 | `trx.publish`, `trx.command` and `trx.audit` exist only on the `db.tx` transaction, and `trx.grant` is a command; there is no other publish API. | Conformance: a rollback publishes nothing |
| REQ-0012-03 | O-2 | A payload is validated against its declared schema before the transaction commits. | None named |
| REQ-0012-04 | O-3 | `aggregateversion` comes from the aggregate row's version, incremented by the same statement through `trx.change`; `trx.publish` accepts only its result. | Skeleton (ADR 0023): an event cannot be published without going through `trx.change` |
| REQ-0012-05 | O-4 | `tenantid`, the actor (`authtype` and `authid`), `correlationid`, `causationid` and `traceparent` are filled from context, never by the caller. | Conformance (ADR 0007): event `tenantid` equals the transaction's tenant |
| REQ-0012-06 | O-5 | One outbox carries events, commands and audit records with the same relay, retry, park and alert behaviour; a permission grant is a command to the permissions service. | Skeleton: a permission grant written in a transaction reaches the permissions service as a command |
| REQ-0012-07 | 12.3 | One polling relay per service runs in the service's pod, holds a Kubernetes `Lease`, reads rows below the snapshot xmin in `seq` order, and never holds a transaction across the network. | Skeleton: a row from a late-committing transaction isn't skipped |
| REQ-0012-08 | 12.3 | A committed row is always published, including across a relay crash; sent rows are pruned after 7 days. | Skeleton: a commit always publishes, even across a relay crash |
| REQ-0012-09 | N-1 | Each handler runs inside `db.tx` after inserting the inbox row; a duplicate is acked and skipped. | Conformance: a duplicate has no second effect |
| REQ-0012-10 | N-2 | Inbox rows are kept for the stream's retention plus 30 days. | None named |
| REQ-0012-11 | N-3 | On a message's first failure, or when its key already has parked messages, the message is written to `augur_parked` and acked; the chassis retries the key from there, and an alert fires when the retries run out. | Conformance: a poison key parks alone |
| REQ-0012-12 | N-4 | For consumers that track versions (views), an `aggregateversion` gap holds the key for a bounded time, then alerts, and is healed from the owner's snapshot route. | None named |
| REQ-0012-13 | N-5 | A handler that emits messages does so through `trx.publish` in the same transaction as the inbox row. | None named |
| REQ-0012-14 | N-6 | Redrive is an admin endpoint and CLI that replays a key's parked messages in order. | Conformance: redrive keeps order |
| REQ-0012-15 | N-7 | Consumers ignore unknown fields and unknown types, and park an event with a missing or wrongly typed required field. | Event contract tests (ADR 0018, 18.2) |
| REQ-0012-16 | S-1 | Each event type and version is a TypeBox schema in the producer's contract package, published as JSON Schema 2020-12 at its `dataschema` URI with an open content model. | None named |
| REQ-0012-17 | S-2 | Each service's events are described in a generated, committed AsyncAPI 3.1 document. | None named |
| REQ-0012-18 | S-3 | CI checks each new schema against every prior schema of its version, and a breaking change fails unless it is a new version. | Skeleton: an incompatible schema change fails CI |
| REQ-0012-19 | S-4 | There is no runtime schema registry. | None named |
| REQ-0012-20 | 12.2 | The chassis creates one `augur_outbox` table per service database with the stated columns. | None named |
| REQ-0012-21 | 12.4 | The chassis creates `augur_inbox` and `augur_parked` tables with the stated keys. | None named |
| REQ-0012-22 | 12.5 | Event schemas live in contract packages and are the registry. | None named |

## ADR 0013 · Durable workflows and background jobs

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0013-01 | Decision | Orchestrated sagas and background jobs use DBOS through an optional chassis workflows package; a service that needs neither carries no DBOS. | None named |
| REQ-0013-02 | Decision | Workflow state lives in a `dbos` schema inside the service's own database. | Skeleton: DBOS works through the pooler or needs a direct connection; record which |
| REQ-0013-03 | Decision | Services write sagas and jobs against `defineSaga` and `defineJob`, not the DBOS API. | None named |
| REQ-0013-04 | W-1 | An orchestrated saga declares its steps, pivot, a compensation per compensatable step and a timeout per wait, or the chassis refuses to register it. | None named |
| REQ-0013-05 | W-2 | Commands a step sends go through the outbox with the saga id and step id as idempotency key. | None named |
| REQ-0013-06 | W-3 | Timeouts are timers inside the workflow that branch to compensate or to a person, never engine cancellation. | Skeleton: a timer fires a compensation |
| REQ-0013-07 | W-4 | A compensation that exhausts its retries parks the saga, alerts and keeps its semantic locks. | None named |
| REQ-0013-08 | W-5 | Jobs that must be ordered per key use a partitioned queue keyed by aggregate id with concurrency 1 per partition. | Skeleton: a partitioned queue keeps per-key order |
| REQ-0013-09 | W-6 | Workflow code is deterministic: no clock, randomness or I/O outside steps. | ESLint rule on workflow files (ADR 0018, 18.4) |

## ADR 0014 · Configuration and secrets

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0014-01 | 14.1 | Config is a TypeBox schema inside `defineService({ config })`, parsed at startup. | None named |
| REQ-0014-02 | K-1 | Non-secret config comes from a ConfigMap mounted as `/etc/augur/config/config.yaml`, never through `subPath`; environment variables carry only chart-set runtime settings. | CI validates the rendered ConfigMap against the schema |
| REQ-0014-03 | K-2 | Every validation failure is reported together and startup stops, in every environment. | Conformance: startup fails listing all errors |
| REQ-0014-04 | K-3 | The config object is frozen and passed as `ctx.config`; no `process.env` outside the chassis. | ESLint rule (ADR 0018, 18.4) |
| REQ-0014-05 | K-4 | The chassis CLI prints the effective config with secrets redacted and exports the JSON Schema. | Skeleton: a secret never appears in `describe` output |
| REQ-0014-06 | K-5 | Defaults live in the schema, never in code. | None named |
| REQ-0014-07 | K-6 | A setting marked `reloadable: true` is re-read when the file changes; any other change rolls the pods; a reload that fails validation is ignored and alerts. | None named |
| REQ-0014-08 | X-1 | Secrets are declared with `secret: true` and read only from files under `/run/secrets/augur/<name>`, never through `subPath`. | Skeleton: a secret never appears in `/proc/<pid>/environ` |
| REQ-0014-09 | X-2 | Secret values are held in memory only: never copied to `process.env`, never logged, never in `describe`. | Conformance: no secret in logs or the environment |
| REQ-0014-10 | X-3 | The chassis watches secret files and calls each plugin's `rotate` hook on change. | Skeleton: rotating a DB password reconnects the pool with no failed requests |
| REQ-0014-11 | X-4 | Database credentials come from CloudNativePG-generated Secrets; NATS and Keycloak client credentials come from the platform chart. | None named |
| REQ-0014-12 | X-5 | Build-time secrets use BuildKit `--secret`, never `ARG` or `ENV`. | None named |
| REQ-0014-13 | 14.3 | The platform requires Kubernetes Secrets encryption at rest (or KMS) and checks for it in its install preflight; operators may bridge their own store with External Secrets Operator. | Skeleton: the preflight refuses a cluster without secrets encryption |
| REQ-0014-14 | 14.2 | The service sees secrets only as mounted files, whatever store sits behind them. | None named |

## ADR 0015 · Observability

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0015-01 | 15.1 | The chassis image entrypoint loads the telemetry bootstrap with `--import`; services never configure OpenTelemetry. | Skeleton: `pg` and `undici` spans appear under ESM with type stripping |
| REQ-0015-02 | 15.1 | Propagation is `tracecontext` only; baggage is off. | Skeleton: an incoming `traceparent` produces a server span with the same trace id |
| REQ-0015-03 | 15.1 | Every server span carries `augur.tenant.id`; `enduser.id` appears only where declared. | None named |
| REQ-0015-04 | 15.1 | The relay restores the stored `traceparent` so a consumer's span links to the producing request. | Conformance: `traceparent` continuity across the outbox |
| REQ-0015-05 | 15.1 | Export is OTLP over HTTP; with no endpoint set, logs go to stdout only and traces and metrics are dropped with one startup warning. | Skeleton: killing the Collector doesn't block requests |
| REQ-0015-06 | 15.1 | Logs are pino JSON on stdout with `time`, `level`, `msg`, `service`, `tenant`, `trace_id`, `span_id`, `correlation_id` and `event`; authorization, cookie, declared secrets and `pii` fields are removed. | Skeleton: no `authorization` header or secret appears in any log |
| REQ-0015-07 | 15.1 | The chassis emits RED metrics plus outbox depth and fence age, parked count, relay lag, view age, `can()` latency, pool usage and event-loop delay, with no id or tenant labels unless bounded. | None named |
| REQ-0015-08 | 15.2 | The default platform stack is the OTel Collector feeding VictoriaMetrics, VictoriaLogs and Jaeger v2, with Grafana; the operator's auto-instrumentation injection is not used. | None named |
| REQ-0015-09 | 15.3 | Each platform service starts with two SLIs (edge availability and p95 latency per route group) over a 4-week window, defined as rules in the platform chart. | None named |

## ADR 0016 · Resilience and health

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0016-01 | 16.1 | `/livez` checks the process only (event loop answers within 1 s) and no dependency. | Conformance: `/livez` stays green with the database cut |
| REQ-0016-02 | 16.1 | `/readyz` checks the process and each declared dependency with a 1 s timeout, caches results for 2 s, and fails while draining. | Skeleton: cutting the database fails `/readyz` |
| REQ-0016-03 | 16.1 | `/startupz` passes once config is valid, the migrated schema version matches the code's and the first dependency checks pass. | None named |
| REQ-0016-04 | 16.1 | Health endpoints are served on the service port outside auth and tenancy, and are never exposed through the edge. | None named |
| REQ-0016-05 | 16.2 | The pod has `preStop: sleep 5s` and a 30 s termination grace period; on SIGTERM the service fails readiness, drains in-flight requests for up to 20 s, stops consumers, releases the relay lease, closes pools, flushes telemetry and exits 0. | Skeleton: a rolling deploy under load gives no 5xx |
| REQ-0016-06 | 16.3 | The service sheds load with 503: on event-loop delay over 200 ms or utilisation over 0.98, and past 64 requests in flight. | None named |
| REQ-0016-07 | 16.3 | Envoy retries are off; retries happen only in the chassis client. | None named |
| REQ-0016-08 | 16.4 | The outbound client retries at most twice, only GET, HEAD, PUT or calls with an `Idempotency-Key`, only on network errors, 502, 503, 504 or 429 with `Retry-After`, never when the response says `retryable: false`, and never once the caller's budget is spent. | Conformance: the client refuses to retry a POST without a key |
| REQ-0016-09 | 16.4 | Retries add at most 10% to the call rate per target (token bucket). | Skeleton: retries stay under 10% at a 50% downstream error rate |
| REQ-0016-10 | 16.4 | The outbound client uses a 2 s connect timeout, a bulkhead of 32 calls per target, and no circuit breaker unless a target opts in. | None named |
| REQ-0016-11 | 16.4 | The outbound client refuses any host not in the service's declared egress list. | Skeleton: an undeclared host is refused |
| REQ-0016-12 | 16.5 | A consumer handler is bounded by a per-subscription timeout (30 s by default), and a timeout counts as a failed attempt. | None named |

## ADR 0018 · Testing, conformance and fitness functions

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0018-01 | 18.1 | The test runner is Vitest; every PR also boots the service under plain `node` and runs the conformance probes. | None named |
| REQ-0018-02 | 18.2 | Integration tests run against real Postgres, NATS, OpenFGA and Keycloak containers; a missing container runtime fails the run. | None named |
| REQ-0018-03 | 18.2 | API responses are validated against the committed OpenAPI document, with no Pact broker. | None named |
| REQ-0018-04 | 18.2 | The chassis's relay, inbox, parking, `can()` and verification are mutation-tested nightly. | StrykerJS nightly |
| REQ-0018-05 | 18.3 | Every service runs `conformance(service)` in CI. | Reusable CI workflow (ADR 0019, 19.2) |
| REQ-0018-06 | 18.3 | Every conformance check has a broken fixture in the chassis repo that it must fail on. | Chassis repo CI |
| REQ-0018-07 | 18.3 | Code and `defineService` declarations agree: no undeclared event, relation or dependency. | Conformance: Declarations |
| REQ-0018-08 | 18.4 | Cross-service imports in Setpiece are blocked by dependency-cruiser rules. | dependency-cruiser in `pnpm check` |
| REQ-0018-09 | 18.4 | All static gates run from one `pnpm check` and from the reusable CI workflow; bespoke scripts live only in the chassis with their own tests. | None named |

## ADR 0019 · Supply chain, packaging and release

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0019-01 | 19.1 | Chassis packages publish to GitHub Packages under `@outer-pale`, and the name in `package.json` is the published name. | None named |
| REQ-0019-02 | 19.1 | Each package tarball carries a build-provenance attestation, and consumers verify it. | Skeleton: `gh attestation verify` passes for a tarball and fails for a tampered one |
| REQ-0019-03 | 19.2 | Every service repo calls one reusable CI workflow at a pinned version; every action is SHA-pinned and every job declares `permissions:`. | None named |
| REQ-0019-04 | 19.2 | Builds meet SLSA Build Level 2 at least. | Artifact attestations |
| REQ-0019-05 | 19.3 | Images build on `node:26-slim` and run on the distroless Node 26 non-root image, with SBOM and provenance, signed keyless with cosign and pushed to GHCR by digest. | Skeleton: an unsigned image is refused by admission |
| REQ-0019-06 | 19.4 | Kyverno admits to the `platform` and `apps` namespaces only images signed by the release workflow identity, and enforces the pod-security rules. | Skeleton: a signed image from another workflow identity is refused |
| REQ-0019-07 | 19.5 | Services deploy as Helm 4 OCI charts built on the `augur-service` library chart, which renders the Deployment, probes, security context, secret volumes, default-deny NetworkPolicy, migration Job and database objects. | None named |
| REQ-0019-08 | 19.5 | The platform release is one signed umbrella OCI chart, installable with Flux or plain `helm install`. | Skeleton: Flux installs the platform chart from OCI on a clean k3s |
| REQ-0019-09 | 19.6 | Chassis packages release through changesets with a `fixed` group; the platform release has a signed manifest of each service's version and image digest. | None named |
| REQ-0019-10 | 19.7 | Dependency intake uses a 3-day minimum release age, `trustPolicy: no-downgrade`, blocked build scripts, weekly Renovate, OSV-Scanner on PRs, Trivy on images and a licence allowlist. | None named |

## ADR 0023 · Aggregates and views

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0023-01 | 23.1 · A-1 | An aggregate is one root table declared to the chassis; its root row carries a `version` that starts at 1. | None named |
| REQ-0023-02 | 23.1 · A-2 | Every change to an aggregate goes through `trx.change`, which checks and increments the version in one SQL statement; a mismatch is a retryable conflict returned as 412. | Skeleton: two writers at the same version, one is refused |
| REQ-0023-03 | 23.1 · A-3 | `trx.publish` accepts only the value `trx.change` returns, so an event is written after the versioned update and while its row is locked. | Skeleton: an event cannot be published without going through `trx.change` |
| REQ-0023-04 | 23.1 · A-4 | A delete is a change and takes the next version. | None named |
| REQ-0023-05 | 23.1 · A-5 | A transaction changes one aggregate; changing two needs a written reason. | None named |
| REQ-0023-06 | 23.2 | Every change to an aggregate publishes an event, numbered by the row version. | None named |
| REQ-0023-07 | 23.2 · V-1 | Each event of an aggregate takes the next version; a change that emits two events takes two versions. | None named |
| REQ-0023-08 | 23.2 · V-2 | The outbox has a unique index on tenant, aggregate type, aggregate id and aggregate version. | Skeleton: two writers at the same version, one is refused |
| REQ-0023-09 | 23.2 · V-3 | The version counter lives on the aggregate row, not in the outbox. | None named |
| REQ-0023-10 | 23.2 · V-4 | A consumer that tracks an aggregate's versions subscribes to every event type of that aggregate and ignores the types it does not handle. | None named |
| REQ-0023-11 | 23.2 · V-5 | The numbering rules apply to every service that publishes events, event-sourced or not. | None named |
| REQ-0023-12 | 23.3 · P-1 | Each event type declares its kind, `notification` or `state`, in the service's declarations. | None named |
| REQ-0023-13 | 23.3 · P-2 | A `state` event carries the aggregate id, its version and the full consumer-visible state; a delete is a `state` event with a deleted marker. | None named |
| REQ-0023-14 | 23.3 · P-3 | An aggregate that any view is built from publishes `state` events. | None named |
| REQ-0023-15 | 23.4 | A query across services uses API composition by default, and a view only when one of the stated conditions holds; composition uses the outbound client and no new chassis code. | None named |
| REQ-0023-16 | 23.4 · Q-1 | `defineView` subscribes to the owner's events and runs `apply` in a transaction. | None named |
| REQ-0023-17 | 23.4 · Q-2 | Each view row stores the source aggregate's id and the version last applied; an event whose version is not newer is skipped. | Skeleton: a view receives each event twice and out of order, and comes out the same |
| REQ-0023-18 | 23.4 · Q-3 | A deleted marker turns the view row into a tombstone that keeps its version; tombstones are pruned after the stream's retention. | Skeleton: a rebuilt view matches the original, deleted rows included |
| REQ-0023-19 | 23.4 · Q-4 | A view is written only by the service that owns it. | None named |
| REQ-0023-20 | 23.4 · Q-5 | A view never reads another service's database. | None named |
| REQ-0023-21 | 23.5 · R-1 | Every aggregate with `state` events has a snapshot route returning pages of current rows with their versions, callable only by registered subscribers. | None named |
| REQ-0023-22 | 23.5 · R-2 | A rebuild notes the stream position, loads the snapshot into a new table, applies events from that position, then swaps the table in. | Skeleton: a view is dropped and rebuilt from the snapshot route, and matches the original |
| REQ-0023-23 | 23.5 · R-3 | The chassis detects a consumer that has fallen behind the stream's oldest message, marks the view stale, alerts and starts a rebuild. | Skeleton: a consumer left behind is reported and rebuilt, not skipped |
| REQ-0023-24 | 23.5 · R-4 | A gap on one aggregate is healed by reading that aggregate from the owner's snapshot route. | None named |
| REQ-0023-25 | 23.6 · T-1 | Each view states how stale it may be; the chassis reports its age as a metric and alerts past the limit. | None named |
| REQ-0023-26 | 23.6 · T-2 | Waiting for a view to reach the caller's own write is not built; the command returns the new version as an `ETag` so it can be added later. | None named |
| REQ-0023-27 | 23.1 · A-6 | The chassis fails a commit in which `trx.change` ran and no event was published; one change may publish several events, each taking the next version. | None named |
| REQ-0023-28 | 23.1 · A-7 | A data migration or backfill that changes aggregate rows goes through a chassis helper that bumps the version and publishes. | None named |
| REQ-0023-29 | 23.4 · Q-6 | A view's owner checks permission on copied data against the owning service's types, and never writes those relations. | None named |

## ADR 0024 · Exception tracking

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0024-01 | 24.1 · E-1 | The chassis reports an error that becomes a 5xx response, a failed message handler, saga step or job step, and an uncaught error or unhandled rejection. | Skeleton: a handler that throws produces one report |
| REQ-0024-02 | 24.1 · E-2 | An error mapped to a 4xx problem response is not reported; it is counted in the HTTP metrics. | Skeleton: a request refused with 403 or 422 produces no report |
| REQ-0024-03 | 24.1 · E-3 | A dependency being unavailable (a 503 from the chassis) is reported. | None named |
| REQ-0024-04 | 24.1 · E-4 | A service may mark one of its own error classes as expected or unexpected; the default follows the response status. | None named |
| REQ-0024-05 | 24.2 · X-1 | Each exception is one log record at `error` level with `exception.type`, `exception.message`, `exception.stacktrace`, the `event` code and the trace and span ids. | None named |
| REQ-0024-06 | 24.2 · X-2 | The exception record goes to stdout like every other log line, and the Collector forwards it. | Skeleton: an uncaught error is reported before the process exits |
| REQ-0024-07 | 24.2 · X-3 | The chassis sets the active span's status to error and does not record the exception as a span event. | None named |
| REQ-0024-08 | 24.2 · X-4 | Only `chassis-core` reports exceptions; service code imports no tracker SDK. | ESLint rule (ADR 0018) |
| REQ-0024-09 | 24.3 · C-1 | Every report carries the service name and version, the tenant, the trace id, the `event` code and where it was caught. | Skeleton: a report's trace id finds the trace |
| REQ-0024-10 | 24.3 · C-2 | A report carries the correlation id. | None named |
| REQ-0024-11 | 24.3 · C-3 | The chassis adds a fingerprint from the error class, the `event` code and the first stack frame in the service's own code. | None named |
| REQ-0024-12 | 24.3 · C-4 | The caller appears in a report only as an opaque id, and only where the service's declarations allow the user id in telemetry. | None named |
| REQ-0024-13 | 24.4 · S-1 | A report never contains a request or response body, a message payload, or a header outside the allow-list. | Skeleton: a report contains no request body |
| REQ-0024-14 | 24.4 · S-2 | Secrets never appear in a report. | Skeleton: a report contains no secret |
| REQ-0024-15 | 24.4 · S-3 | The exception message is truncated to a fixed length. | None named |
| REQ-0024-16 | 24.5 · R-1 | A failing message is reported on its first failure and when its retries run out; retries between are counted only. | Skeleton: a message that fails all five attempts produces two reports |
| REQ-0024-17 | 24.5 · R-2 | A retried outbound call is reported only if the last attempt fails. | None named |
| REQ-0024-18 | 24.6 · F-1 | Reporting never blocks or fails a request; the report is a log line on stdout and does not depend on the Collector being reachable. | Skeleton: with the Collector stopped, requests still succeed |
| REQ-0024-19 | 24.6 · F-2 | On an uncaught error the chassis records the exception, flushes for at most 2 seconds, then exits non-zero. | Skeleton: an uncaught error is reported before the process exits |

## ADR 0025 · Audit logging

| ID | Source | Requirement | Verified by |
|---|---|---|---|
| REQ-0025-01 | 25.1 | The audit trail is built from the events every service publishes; services write no audit code for changes. | Skeleton: a change made through the API appears as one audit record with the caller's id |
| REQ-0025-02 | 25.2 · U-1 | Every event carries the actor, in the auth context attributes `authtype` and `authid`: the person or the producing service. | Skeleton: a change made through the API appears as one audit record with the caller's id |
| REQ-0025-03 | 25.2 · U-2 | A person is recorded as an opaque id, never a name or an email address. | Skeleton: no audit record contains a name or an email address in the actor |
| REQ-0025-04 | 25.2 · U-3 | A change made by a handler, saga step or job records the actor of the context that started it, and the service that carried it out. | Skeleton: a change made by a saga step records the person who started the saga |
| REQ-0025-05 | 25.2 · U-4 | The actor is set from the verified context; a service cannot set it. | None named |
| REQ-0025-06 | 25.3 · N-1 | The chassis records a refused permission check as an audit record, in its own short transaction, at most once per actor, action and object per minute. | Skeleton: a refused permission check appears in the trail |
| REQ-0025-07 | 25.3 · N-2 | A service calls `trx.audit` for a read of data it declares sensitive. | None named |
| REQ-0025-08 | 25.3 · N-3 | Sign-in and sign-out are recorded by the identity service, not by the chassis. | None named |
| REQ-0025-09 | 25.3 · N-4 | An audit record is its own outbox kind, published on `audit.<svc>.<action>.<actor>`, with no `aggregateversion`, keyed by the actor, and not written through `trx.change`. | None named |
| REQ-0025-10 | 25.3 · N-5 | A request rejected for a bad or missing token is logged with a stable `event` code and is not an audit event. | None named |
| REQ-0025-11 | 25.4 · H-1 | An audit record is the event as published, with nothing added for audit. | Skeleton: a change that rolls back leaves no audit record |
| REQ-0025-12 | 25.4 · H-2 | Erasing a person removes the link to them without rewriting any audit record. | None named |
| REQ-0025-13 | 25.4 · H-3 | Whether the audit service stores payloads or only envelopes is decided with the audit service, above the chassis. | None named |
| REQ-0025-14 | 25.3 · N-6 | Grants and revokes enter the audit trail as events published by the permissions service. | None named |
