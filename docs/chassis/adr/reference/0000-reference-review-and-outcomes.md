# Service chassis · step 1 · Reference review of augur and augur-kit

17 Nov 2026. Read-only. Repos read: `code/augur` at `ea5817cd`, `code/augur-kit` at `ee171cb`. Every other repo is deprecated and out of scope. Paths starting with `SK/` mean `code/augur/platform/packages/service-kit/src/`.

This is step 1 of the chassis design. It records what the new chassis should keep from the reference code, what it should avoid, and what it must still work with. Step 2 turns it into ADRs. Nothing here is decided yet.

## Correction to the research brief

`service-foundation-patterns.md` assumes AUGUR forwards **plain** `x-user-*` headers. That is only half true:

- The gateway verifies the Keycloak token with `jose`, then mints a **60-second Ed25519 JWT for each audience** (`x-augur-caller`), with a `kid`, a published JWKS and a next-key rotation path (`SK/signed-caller.ts:104-135`). This is the microservices.io Access Token pattern, done well.
- The defect is in the hook that follows. `signedCallers` verifies the token and then **writes the caller back into `x-user-*` headers**, and handlers read those headers (`SK/signed-caller.ts:271-299`, `SK/caller.ts:135-157`). I checked this code myself. The result:
  - A service or route without the hook trusts raw headers.
  - `CALLER_BREAK_GLASS` trusts loopback.
  - `AUGUR_INSECURE_DEV_CALLERS` turns checking off.
  - The gateway also forwards plain headers "for apps that don't check" (`gateway/src/app.ts:744-749`).
  - A request with no token gets no caller instead of a 401.

So the identity ADR is no longer "headers versus JWT". It is a choice between two options:

- **A.** Keep a minted internal token, and expose the caller only as a typed request context set by verification, failing closed.
- **B.** Forward the Keycloak token unchanged, as the brief suggests.

## Keep, avoid and interoperate, by concern

| Concern | Today | Keep | Avoid |
|---|---|---|---|
| HTTP and contracts | Fastify 5 with TypeBox. `@fastify/swagger` generates OpenAPI from routes into `contracts/`; CI checks for drift and runs oasdiff for breaking changes | Fastify, TypeBox, OpenAPI generated from code, drift and breaking-change gates, RFC 9457 problems with a stable `reason` | No `requestTimeout`, `bodyLimit` or `trustProxy` in the shared options. A legacy `{error, message}` error shape still read by the client |
| Bootstrap | A hand-wired `index.ts` of about 200 lines per service. `serve()` gives `/readyz`, SIGTERM drain, close budgets and telemetry flush (`SK/serve.ts:359-430`) | `serve()` drain and readiness behaviour | Optional dependencies that only log a warning, so a misconfigured service starts. Long wiring scripts that each service copies |
| Identity at the edge | `jose` `jwtVerify` checks `iss` and `aud` (`gateway/src/auth.ts:82-106`) | Edge verification with `jose` | No `algorithms` pin, no `typ` check, no `maxTokenAge`, here and in `serviceVerifier` (`SK/apps.ts:481-494`) |
| Identity inside | Signed caller JWT, then copied into headers (see the correction above) | Ed25519, a token per audience, `kid`, JWKS, rotation | Identity in mutable headers. Env switches that turn checks off. Plain headers forwarded next to the signed one |
| Tenancy | One org per deployment (`org:this`, `SK/shadow.ts:238`). "Floors" (`personal`, `team`, `org`) are carried in the signed caller. Hierarchy is an HTTP lookup cached for 30 s (`SK/floors.ts:257-275`) | The scope is verified at the edge and carried inside the signed token | No tenant id. The scope is missing from logs. Hierarchy is looked up live |
| Authorization | `roles.includes('admin')` in handlers, app scopes cached from the registry, and OpenFGA 1.19 behind an AuthZEN-shaped API with shadow comparison (`SK/shadow.ts:304-386`) | One AuthZEN-style `can()`. OpenFGA fed by reconcile, not dual write. Shadow mode as a migration technique | Three parallel mechanisms spread through handler code |
| Data | `pg` with raw SQL. A schema and a login per service on one Postgres, with `public` revoked (`storage/src/postgres.ts:27-54`). `steadyPool` sets statement and connect timeouts. The kit has its own migration runner with advisory locks and `lock_timeout` | A schema and login per service, pool timeouts, lock-safe migrations, squawk migration linting, the additive-only migration gate | TS-string migrations mixed into store files. Forced single-transaction migrations, which rule out `CREATE INDEX CONCURRENTLY`. A pg16 (production) and pg17 (dev) split |
| Events | No broker. A Postgres-backed events service reached over HTTP. A global `lock table … exclusive` on every publish (`events/src/writes.ts:93`, checked). Two outbox designs; the domain relay holds a transaction open across HTTP. Consumers poll. No dedup helper. Delivery to app parts "sets aside" after 24 h | Outbox, event ids, versioned event types declared in the manifest with JSON Schema, gap detection on pruned history | A global publish lock. A transaction open across network I/O. Two outboxes. HTTP polling as the bus. A non-CloudEvents envelope. No inbox |
| Config and secrets | A hand-rolled `loadConfig`. `_FILE` secrets are copied into `process.env`. Required settings are checked only in production. `settings.schema.json` describes every env var | A declarative settings list, `_FILE` secrets, all errors reported at once, redacted description, one settings schema checked against compose | No types. Production-only enforcement. Secrets copied back into the environment |
| Telemetry | pino 10 and OTel `sdk-node` 0.300 loaded with `--import`. Off unless the OTLP endpoint is set. `x-request-id` is trusted from any client | `--import` bootstrap, pino tied to traces, OTel switched on by environment | A trusted client request id. Use W3C trace context instead |
| Health | Static `/healthz`, and `/readyz` checking dependencies with a 2 s timeout. Docker probes `/readyz` | The split and the drain behaviour | No real liveness probe |
| Outbound calls | `fetch` with `withDeadline`, 5 s by default. `callService` retries 5xx responses, POST included. A generated `@augur/clients` package that services barely use | A deadline on every call | Retrying POST without an idempotency key. Hand-written lookups next to generated clients |
| Tests | Vitest 4 against real Postgres, `describe.runIf(DATABASE_URL)`. Playwright contract tests on a Starter reference app | Real-Postgres tests. A reference app with contract specs | Tests that silently skip when no database is set |
| Build and runtime | `tsc` to `dist`, ESM, NodeNext. Node 22 pinned in six places that drift. A multi-stage Dockerfile using `pnpm deploy --prod`, running as a non-root user | ESM-only, the dependency-layer cache, build-secret tokens, non-root, publint and attw, API Extractor with no foreign types in public APIs | Node pinned in several places. A kit that pulls React, nodemailer and DBOS into every service |
| Supply chain and release | Keyless cosign signing plus BuildKit SBOM and SLSA attestations, verified by consumers. SHA-pinned actions. OSV that fails only on new vulnerabilities. Renovate with a 3-day release age. Changesets. The kit bundle pinned by `sha384` and its signer verified | All of it. The kit's signed-bundle, consumer-pin and Renovate-bump flow is a ready model for upgrading the chassis | About 40 bespoke `scripts/*.mjs` checks and a 726-line `ci.yml`. Regex import scanning where dependency-cruiser would do. GitHub Packages scope renaming (`@augur/x` published as `@owner/augur-x`) |
| App manifest | `manifest-3.schema.json` (JSON Schema 2020-12, TypeBox-validated by both the CLI and the registry), with scopes, events, `provisional`, Score parts and declared egress hosts | Contract as schema, one validator shared by the CLI and the server, declared egress, a `provisional` area | Several contract generations live at once, and an `upgradeFrom` ladder |
| Deploy | Docker Compose on one host, Tailscale ingress, an updater driving Docker through a socket proxy, otel-lgtm, Keycloak 26.8, OpenFGA, Garage (S3) | Hardened compose anchors (`cap_drop: ALL`, `no-new-privileges`, limits) | Secrets mostly in `.env`. The Docker-socket updater |

### What the chassis must still work with (if the UI side is kept)

- **augur-kit's client** sends a host-set `Bearer` token, `X-Workspace-Id` and `x-augur-app`, and strips every identity-like header the app sets (`mfe-sdk/src/sdk3/fetch.ts`).
- Calls go to the gateway prefix `/api/<appId>`.
- The client is typed with `openapi-fetch` from the OpenAPI document each service serves.
- Errors are RFC 9457 problems with `reason`, `whoCanChange` and `code`.

## Dependency status for Node 26

Each package's latest version and declared `engines.node`, taken from the npm registry on 17 Nov 2026. "None" means the package declares no range, so Node 26 support has to be proved in CI. It cannot be assumed. Nothing here has been run on Node 26 yet: this machine has Node 22.22.

| Package | Latest | `engines.node` | Note |
|---|---|---|---|
| fastify | 5.12.8 | none | Used today |
| typebox | 1.4.7 | none | Used today |
| @fastify/type-provider-typebox | 6.3.0 | none | Used today |
| @fastify/swagger | 9.9.5 | none | Used today |
| @fastify/under-pressure | 9.2.2 | none | Candidate for load shedding |
| jose | 6.2.17 | none | Used today |
| pg | 8.23.1 | >= 16 | Used today |
| postgres (postgres.js) | 4.1.1 | >= 18 | Candidate |
| kysely | 0.29.9 | >= 22 | Candidate query builder |
| drizzle-orm | 0.45.4 | none | Candidate |
| node-pg-migrate | 9.0.0 | >= 20.11 | Candidate migrations tool |
| graphile-migrate | 1.4.1 | none | Candidate |
| pg-boss | 12.38.2 | >= 22.12 | Candidate Postgres queue |
| @dbos-inc/dbos-sdk | 5.6.0 | >= 20 | In the kit today; durable workflows |
| pino | 10.4.0 | none | Used today |
| @opentelemetry/sdk-node | 0.301.2 | >= 22.15 | Used today |
| undici | 8.12.4 | >= 22.19 | Candidate outbound client |
| openapi-fetch | 0.17.0 | none | Used today |
| env-schema | 8.0.2 | none | Candidate config validation |
| @openfga/sdk | 0.9.8 | >= 20.19 | Candidate |
| cloudevents | 10.0.0 | **>= 20 <= 24** | **Excludes Node 26.** Use the spec with our own TypeBox schema, or prove it works and pin it |
| vitest | 5.1.0 | ^22.12 \|\| ^24 \|\| >= 26 | Declares 26 |
| testcontainers | 12.2.1 | >= 22.22 | Candidate |

## Constraints from Harry (17 Nov 2026)

- **Clean slate.** Nothing has to stay compatible, augur-kit's client included. The interoperability list above is a reference, not a requirement.
- **Broker:** decided in its ADR, with no prior constraint.
- **Runtime and deployment target:** decided in its own ADR. More broadly, every technology and architecture choice must record *why* it was chosen.
- **Location:** a new `augur-chassis` repo holds the chassis packages and the template. augur-kit stays UI-only.

## Batch 1 outcome (17 Nov 2026)

All four are accepted. They are in `chassis-adr/`.

- **0001:** Kubernetes from day one, in every environment. k3d locally, k3s for self-hosting, managed Kubernetes optional. No Compose path is maintained.
- **0002:** accepted as proposed. Turbo is added for the Setpiece monorepo.
- **0003:** services bounded by domain. The platform lives in one repo, **Setpiece**. Applications get their own repos later. The example domains (gateway, identity, permissions, resources, knowledge graph) are not locked in.
- **0004:** accepted. The Copier template has `platform` and `app` targets.

## Batch 2 outcome (17 Nov 2026)

All five are accepted.

- **0005:** Fastify 5, TypeBox 1.x, code-first OpenAPI 3.1, committed and gated.
- **0006:** Keycloak with `at+jwt`. The edge mints a per-audience internal token, behind Envoy Gateway and `edge-auth`.
- **0007:** a tenant id everywhere, silo deployment first, RLS on every tenant-owned table, and the tenant carried in the event envelope.
- **0008:** **revised by Harry.** The chassis calls OpenFGA directly, with no permissions service, no AuthZEN layer and no alternative engines. Services write their own tuples through the outbox.
- **0009:** path majors, RFC 9457, Idempotency-Key, If-Match and ETag, cursor pagination, and `x-augur-timeout-ms`.

## Batch 3 outcome (17 Nov 2026)

All four are accepted.

- **0010:** Postgres 18 on CloudNativePG, with **a database per service**, which changes the collaboration standard's default. The `_owner` and `_app` roles, `pg`, Kysely, node-pg-migrate with SQL files, and squawk.
- **0011:** NATS JetStream, with per-key parking, the DLQ view and redrive built into the chassis.
- **0012:** a TypeBox CloudEvents envelope, one outbox for events, commands and OpenFGA tuples, a polling relay with the `xid8` fence, an inbox, AsyncAPI 3.1 and compatibility checks.
- **0013:** DBOS, opt-in, behind `defineSaga` and `defineJob`, with its state inside the service's database.

## Batch 4 outcome (17 Nov 2026)

- **0014:** accepted, **revised by Harry: non-secret config comes from a mounted ConfigMap.** Secrets come only as files.
- **0015, 0016, 0018:** accepted as proposed.
- **0017 (app manifest): removed by Harry**, to be revisited later. Its declarations move into `defineService`. App install at run time and **egress enforcement by hostname are open items** (core NetworkPolicy is IP-only; the candidates are an egress proxy or Cilium `toFQDNs`).
- **0019:** accepted. **Harry chose GitHub Packages.** On 18 Nov the owner was set to the **Outer-Pale** org, so packages are scoped `@outer-pale/chassis-*`, with no renaming, and tarball attestations stand in for npm provenance.
- **Amended earlier ADRs:** 0001 (egress by hostname is open), 0002 (pnpm 12, ESLint 10, TypeScript below 6.1), 0004 (package names).

## Proposed ADR set for step 2

Each ADR is in MADR format and covers the decision, benefits, drawbacks, the industry standard with a primary source, the rejected alternatives, the reversal cost and the trigger to revisit. They are ordered so that each depends only on ADRs before it. Batches are reviewed one at a time.

| # | ADR | Main options to weigh |
|---|---|---|
| **Batch 1: ground** | | |
| 1 | Runtime and deployment target | Compose on one host, k3s or Kubernetes, a PaaS (Fly or Railway), Nomad |
| 2 | Language toolchain | Node 26 with type stripping or a `tsc` build. ESM only. pnpm, Turbo or nothing |
| 3 | Service topology | Microservices, a modular monolith, Encore-style "one codebase, deploy either way" |
| 4 | Chassis and template model, and how upgrades reach services | A versioned library and a thin template, plus Copier, Projen or a generator, Renovate and codemods |
| **Batch 2: request path** | | |
| 5 | HTTP framework and API contract style | Fastify with TypeBox, Hono, NestJS. Code-first or spec-first OpenAPI |
| 6 | Identity provider and token model | Keycloak, Zitadel, Authentik. Forward the IdP token or mint an internal one. RFC 9068 checks |
| 7 | Tenancy model | A tenant id everywhere. Silo first. RLS or schema per tenant later |
| 8 | Authorization interface and engine | `can()` over AuthZEN. OpenFGA, Cedar, SpiceDB or roles first |
| 9 | Sync API conventions | Path major versions, idempotency keys, RFC 9457 errors, pagination, deadlines |
| **Batch 3: data and events** | | |
| 10 | Data store, isolation, access and migrations | Postgres. A schema and role per service. `pg` or postgres.js, Kysely, Drizzle or raw SQL. node-pg-migrate, graphile-migrate or Atlas |
| 11 | Messaging broker | Postgres (pg-boss or a custom relay), NATS JetStream, Redpanda or Kafka, RabbitMQ |
| 12 | Outbox, inbox and event envelope | CloudEvents 1.0 with or without the SDK, schema registry or schemas in the repo, compatibility mode, DLQ and redrive |
| 13 | Durable workflows | DBOS, Temporal, Restate, or sagas by choreography only, with a seam left for later |
| **Batch 4: operations and assurance** | | |
| 14 | Config and secrets | Typed schema config, secret files or a store (OpenBao, SOPS), env rules |
| 15 | Observability | OTel SDK, pino, the collector and backend, SLO baseline |
| 16 | Resilience and health | Timeouts, retry budget, deadline propagation, load shedding, `/livez` and `/readyz` |
| 17 | App manifest | Format, schema, validation and enforcement points |
| 18 | Testing, conformance and fitness functions | Vitest or `node:test`, testcontainers, dependency-cruiser, Semgrep, a conformance kit |
| 19 | Supply chain and release | SLSA L2, cosign, SBOM, changesets, Renovate, the registry (npm or GitHub Packages without renaming) |
