# E01 · Design checkpoint · Service template, chassis and baseline platform

Version 15, 24 Nov 2026. Revised after review rounds 1 to 14.

This is a working note, not a decision record. It proposes the design the first build follows, drawn from every record in `docs/adr/` (master, 29 records) and `docs/chassis/adr/` (chassis, 24 records), each read one by one. Where a master record and a chassis record disagree, the master record wins, as `docs/adr/README.md` says.

Companion notes:

- `checkpoint-scenarios.md`: the walkthroughs, as sequence diagrams
- `checkpoint-review-log.md`: every review round, every finding, and what was done about it

**Status:** **checkpoint confirmed, 25 Nov 2026.** Harry accepted every recommended ruling in 1.3 (R-0 to R-16). **Review closed after round 15 with no critical finding open** (`checkpoint-review-log.md`). Nothing here changes a record yet. Step 0 still has to write the "Superseded by" blocks, and a master-record note where a ruling changes what a master record assumed (R-0 against M0006).

---

## 1. Decision register

### 1.1 How the two series fit

- **29 master records,** all Accepted between 19 and 20 Nov 2026.
- **24 chassis records,** all Proposed; 21 of them were "accepted in drafting".
- **14 chassis records carry a "Flagged for rework" line,** and their decision text still describes Kubernetes, NATS, a polling relay or a registry. They are 0001, 0006, 0008, 0010, 0011, 0012, 0014, 0015, 0016, 0018, 0019, 0020, 0022 and 0023. The README's count of ten predates the 20 Nov flags.
- `node scripts/adr-check.mjs` passes all 24 records.
- `node scripts/adr-trace.mjs` traces all 291 requirements, but 144 of them name no check. The script reads chassis records only, so it cannot see where a master record overrides a requirement.

### 1.2 The effective decision set

This is what the first build builds against. "Effective" means the master record plus whatever parts of a chassis record it leaves standing.

| Topic | Effective decision | Governing records | State |
|---|---|---|---|
| Architecture | Microservices, one domain each, data kept private | M0001, C0003 | Settled |
| Repositories | Platform services and their contracts in Setpiece. The chassis in its own repository. Each app in its own | M0002, C0003 T-5 | Settled |
| Runtime | Docker Compose on one host. The chassis keeps C0001's **runtime contract**: one process, health routes, a config file, secrets as files, JSON logs to stdout, a read-only root, one port | M0003, C0001 (contract only) | Settled |
| Language and tooling | Node 26, `.ts` run by type stripping. Packages ship JavaScript plus `.d.ts`. pnpm 12, Turbo in Setpiece, ESLint 10 | M0005, C0002 | Settled |
| Chassis and template | Versioned packages on one shared version. A thin Copier template. One `defineService` call | C0004, M0027 | Settled; the package list is in 3.3 |
| HTTP | Fastify 5 wrapped by the chassis. TypeBox. OpenAPI 3.1 generated and committed. REST conventions | M0005, M0023, C0005, C0009 | Settled; idempotency storage is in 4.5 |
| gRPC | Only for a call path measured to need it | M0008 | Settled; out of the first build |
| Gateway | Kong, DB-less, with routes generated from declarations. Kong calls `edge-auth` on every request | M0006, M0012 | **Critical finding G-1:** the open-source line stops at 3.9.x and has no forward-auth plugin. See R-0 |
| Identity provider | Keycloak, with its own database and realm as code | M0014, C0006 6.1 | Settled |
| Token model | The edge mints a 60 s internal `at+jwt` with one audience. Every service verifies it (I-1 to I-7) | M0012, C0006 6.2 | Settled; Kong replaces Envoy |
| Service-context tokens | `edge-auth` issues them for calls made with no request, and for calls to platform services | C0022 22.2, P-7 | **No ruling yet** (R-5) |
| Onward tokens | The edge mints them up front | C0022 22.1 | **No ruling yet** (R-4); after the skeleton |
| Work without a request | Four `ctx.kind` values; the actor on every event (both ruled). `actsFor` (21.3) and `db.system` (21.4) | C0021 | 21.3 and 21.4 not ruled (R-2, R-3) |
| Tenancy | Tenant id on every row and event. RLS on every tenant table. A runtime role that does not own the tables. One organisation per deployment. A reserved platform tenant | M0021, C0007 | Settled |
| Authorization | OpenFGA. `can()` goes **straight from the service to OpenFGA**. Only the permissions service writes. Fail closed | M0022, C0008 | Settled. **Read-only access for services has no mechanism on Compose** (A-1, R-8, OUT-5) |
| Data | Postgres 18 on one server, a database per service. `pg`, Kysely, SQL migrations with node-pg-migrate, linted by squawk | M0004, C0010 | Settled; a container and init scripts replace CloudNativePG (4.3) |
| Broker | Apache Kafka, one node, KRaft | M0007 | Settled. C0011's choice of NATS is reversed; per-key parking and the command and audit channels carry over |
| Outbox | Transactional outbox, read by Debezium's outbox router and published to Kafka | M0010, C0012 12.2 and 12.4 | Settled. C0012 12.3, the polling relay, is reversed. The outbox table is reshaped (4.2) |
| Event contract | CloudEvents, JSON, no registry, checked before commit, versions with no gaps, payload kinds | M0025, C0012, C0023 | Settled |
| Aggregates and views | `trx.change`. Every change published. Views built from events and rebuilt from the snapshot route | M0011, C0023 | Settled; views come after the skeleton |
| Sagas and jobs | Orchestration only. DBOS behind `defineSaga` and `defineJob`, opt-in | M0009, C0013 | Settled; after the skeleton |
| Discovery and declarations | No registry. Compose names are the addresses. Each service's declarations are a generated file in the C0020 20.1 format | M0015, C0020 20.1 | Settled |
| Config and secrets | A YAML file, non-secret overrides from the environment, secrets only as files | M0013, C0014 | Settled |
| Observability | OpenTelemetry, OTLP to one Collector, container output through Docker's `fluentd` log driver to the same Collector (4.10), `@fastify/otel` | M0016, M0017, C0015 | Settled; storage in 4.9 |
| Metrics, alerting, exceptions, audit | As in M0017, M0018 and M0029, C0024 and C0025 | | Settled; the alert channel and the outside check are open |
| Health and shutdown | `/livez` and `/readyz`. Compose and Kong use `/readyz`. Drain on SIGTERM | M0028, C0016 | Settled; X9 and X10 are in R-6 and R-7 |
| Resilience | Timeouts, a deadline, two retries with a budget, a bulkhead, **a breaker on by default** | M0020, C0016 | Settled |
| Feature flags | GrowthBook, behind an optional package | M0019 | Settled; after the skeleton |
| Testing | Unit, integration, contract, conformance, end-to-end | M0026, C0018 | Settled |
| Release | Semantic versions. Chassis packages on GitHub Packages. A platform release names images by digest. Images signed | M0027, C0019 | Settled; deployment in 4.10 |
| Front end | React and Vite | M0024 | Settled; out of this checkpoint |

### 1.3 Rulings this design needs

**Ruled 25 Nov 2026: every recommendation below is accepted as written.** That means R-0 option A, R-1 with the `chassis` prefix and a schema URL on an owned domain, R-8 option C as an interim, R-15 option (b), and R-16 handed to OUT-5 as its starting design.

| # | Item | Recommendation | Blocks build step |
|---|---|---|---|
| **R-0** | **Kong's open-source edition (G-1, critical).** Checked on 24 Nov 2026 against Kong's GitHub releases, Docker Hub and the changelog. The open-source line ends at **3.9.x**: 3.9.5 shipped on 19 Nov 2026 and `kong:3.9` is still patched, but there is no 3.10 or later. The Enterprise image's "free mode" was removed in 3.10. From 3.15, an unlicensed install has a read-only admin API. The open-source edition has **no external-auth plugin**; `request-callout` is Enterprise only. M0006 assumed a complete Apache-2.0 product with a future | **A:** keep Kong **3.9.x** with about 30 lines of `pre-function` and `post-function` Lua: strip headers, then call `edge-auth` after `rate-limiting` (4.6), and revisit when the 3.9 line stops getting patches. **B:** a gateway with forward auth built in, such as Caddy's `forward_auth`. **C:** the Fastify edge. **Recommended: A.** Services never see the gateway, so only the generator and the Lua would change | 1 |
| R-1 | **Names in permanent identifiers** (M6). `augur` appears in table names, the tenant setting, headers, SQL markers, span attributes and the secret path. **The same ruling fixes the permanent event identities (4.14), including the schema base URL** that every event's `ce_dataschema` holds for ever (R7-2, R8-2) | Prefix: `chassis` (`chassis_outbox`, `chassis.tenant_id`, `x-chassis-budget-ms`, `-- chassis:global`). Reserved tenant: the nil UUID (4.4).<br><br>**Schema URL. Recommended:** a domain you own, for example `https://schemas.<your-domain>/<repo>/<svc>/<ce_type>/<rev>.json`. Each repository publishes **its own** schemas to its own GitHub Pages site, with its own `GITHUB_TOKEN`, so no cross-repo credential is needed and no repository can overwrite another's files. The custom domain points at those sites.<br><br>**Each revision gets its own immutable file (R10-1, critical):** `…/<svc>/<ce_type>/<rev>.json`, where `<rev>` is a whole number that goes up with every additive change within the major. `ce_dataschema` names the exact revision the publisher validated against. CI refuses to change a published revision. It checks each new revision against every earlier revision of its major (M0025), and a breaking change is a new major. Consumers validate against the contract package and **never fetch the URL**, so the address is an identifier that also resolves.<br><br>Pages on a free org plan needs **public** repositories, so the schema-publishing repositories are public, or the plan is paid. The custom domain is set on the **org site** (`outer-pale.github.io`) only, and project sites appear under `/<repo>/`. Every Pages deploy rebuilds the full site from all schema versions in the repository. That way nothing published disappears, and CI checks that no revision has changed against git (the merge-base tree), not against the live site. The Pages job runs in one `concurrency` group so an older deploy cannot finish after a newer one (R12 design M-6). Including `<repo>` in the path is accepted: renaming or merging a repository means keeping a redirect site at the old path.<br><br>**If no domain is wanted:** `https://outer-pale.github.io/<repo>/<svc>/<ce_type>/<rev>.json`, which is tied to the org name and to GitHub for ever | Prefix: 1. Identities and URL: 7 |
| R-2 | C0021 21.3, `actsFor` | B, as proposed | After the skeleton |
| R-3 | C0021 21.4: chassis tables are global and have no RLS | B, as proposed. The `db.system` API itself comes after the skeleton, with the prune job | 6 |
| R-4 | C0022 22.1, onward tokens | B, as proposed | After the skeleton |
| R-5 | C0022 22.2, service-context tokens | B, with one change: a service proves itself to `edge-auth` with a **client secret file written on the host by `scripts/secrets-init`**, not with a Keycloak client. Keycloak then serves people only. Secrets are never built in CI | 8 |
| R-6 | X9: what `/readyz` fails on | The process, its own database, the migration version and draining. OpenFGA, Kafka and the JWKS are reported but do not fail it; a request that needs one of them still fails closed with 503 | 3 |
| R-7 | X10: a 30 s request against a 20 s drain | Request timeout 15 s by default and 18 s at most. Kong's route timeout is the route's plus 1 s. Drain 20 s. `stop_grace_period` 30 s | 3 |
| R-8 | A-1: services' OpenFGA access is meant to be read-only, and **an OpenFGA preshared key grants full read and write** | **For the skeleton: C, a stated interim.** Services hold the key as a secret file and check OpenFGA directly, as M0022 requires. Lint forbids every write call outside `permissions`. This is the same trade M0003 made for egress. W-6 stays open in OUT-5. The alternatives are a read-only proxy, which needs M0022 amended because it adds a hop, or OpenFGA's experimental access control | 8 (as interim) |
| R-9 | Telemetry storage for the first build | One `grafana/otel-lgtm` container behind the Collector. Revisit after step 1 | 1 |
| R-10 | Retention before an audit service exists. C0025 builds the trail from **all** events, not only `audit.*` | `ev.*` and `audit.*` topics have no time limit until the audit service has read them. Then they return to 30 days for `ev.*`, and whatever the audit service's policy is for `audit.*` (R2-D9) | 7 |
| R-13 | Idempotency stores only 2xx responses. C0009 R-3 says a replay includes errors | Store 2xx only. A refused request did not act, so M0023 ("a repeat does not act twice") is met. This amends C0009 R-3 | 6 |
| **R-15** | **Whose id is a person (R5-3, critical).** `sub` is Keycloak's own user UUID. It goes into OpenFGA tuples, every event's `ce_authid` (permanent, M0025), idempotency rows and audit records. A Keycloak rebuilt from realm-as-code does not recreate users, so their ids would change | **Recommended: (b).** Accept Keycloak's user id as the permanent person id. The **one rebuild path** for Keycloak is `pg_dump -Fc` of its database, then `pg_restore` into a freshly created `keycloak` database on the existing server, after dropping the old one. Never a fresh realm (R10-R1, critical). Step 9 proves that path. That fits M0014, which already says accounts "would have to be moved" on a change of provider. The alternative (a) is a platform person id held as a user attribute, which needs a provisioning step for every new user. **Must be ruled before step 8 stores the first tuple** | 8 |
| **R-16** | **The permissions write path (OUT-5).** Three rounds found races in it, and it belongs to the platform layer, not the chassis | Accept the store-first, converge algorithm in 4.5b, with its stated crash risk, as the starting design for OUT-5. OUT-5 must also put `tenant_id` and RLS on `relationship_version`, and the tenant into the lock key (M0021; R10 design M-4). **Must be ruled before step 8** | 8 |
| R-14 | The actor's encoding. C0021 21.1 holds `sub` and `client_id`; the CloudEvents auth context has `authtype`, `authid` and the optional `authclaims` | `authid` = `sub`. `authclaims` = `{"client_id": …}`. The outbox gains `ce_authclaims` | 7 |
| R-11 | How a release reaches the host, and how migrations are ordered (M0027) | See 4.10 | 9 |
| R-12 | A refusal's audit record "carrying a count" (C0025 N-1) | Write one audit record on the **first** refusal in each one-minute window. Repeats in the window are counted in a metric, not in the trail. Carrying the count in the trail would mean updating an outbox row, which Debezium ignores | 8 |

**Note on R-5, 25 Dec 2026.** Harry allowed one people service to talk to Keycloak, with a Keycloak client of its own (note of the same date on M0014). It is the only exception to "Keycloak then serves people only". If the people service calls other services, it proves itself to `edge-auth` with a client secret file, as this ruling says.

These stay open and block nothing in the skeleton: personal data and retention, backup scheduling, retention and off-host storage (the Keycloak dump format is fixed by R-15), the browser session, the exception tracker, the audit service's policies, gRPC, GrowthBook, the alert channel and the outside check, and the TLS certificate source (Kong serves a mounted certificate; where it comes from is open).

---

## 2. The three places a capability can live

Rule C-1 in C0004 decides it. Anything two services would both hold goes in the chassis or in shared config. The template holds only what must differ per service, or what a tool needs to find at a fixed path. **Anything that can be generated from the declarations is generated.**

| Capability | Chassis (library) | Template (copied once, updated by Copier) | Platform (running service, or a file it generates) |
|---|---|---|---|
| Bootstrap | `defineService`, lifecycle, drain | `src/main.ts` | |
| Config and secrets | Loader for the YAML file, environment overrides and secret files; `config describe` | `config/config.yaml`, `src/config.ts` | Secret files, written on the host by `scripts/secrets-init` |
| Telemetry and exceptions | pino, the OTel bootstrap, `@fastify/otel`, chassis metrics, exception records | Dockerfile `CMD` | Collector, store and Grafana; alert rules |
| HTTP | Fastify preset, schema-checked routes, problems, pagination, deadline, idempotency | `src/routes/` | Kong routes (generated) |
| Identity | Internal token check, `req.caller`, token source | | `edge-auth`, Keycloak |
| Tenancy | Tenant in `ctx`, `db.tx` sets it, RLS conventions | First migration | Tenant list in deployment config |
| Authorization | `can`, `allowed`, `which`, grant and revoke client, refusal audit | `src/authz/model.fga` and its tests | OpenFGA, `permissions`, base model, `fga-init` |
| Data | Pool, `db.tx`, migration runner, `trx.change` | `migrations/` | Postgres, `pg-init`, `<svc>-migrate` |
| Events | Outbox writer, envelope, Kafka consumer, inbox, parking, redrive, snapshot route | `src/events/` | Kafka, Connect with Debezium, `kafka-init`, `<svc>-connector` |
| Health | `/livez`, `/readyz`, `chassis health` command | | Compose checks and Kong checks (generated) |
| Outbound calls | undici with cockatiel | | Compose names |
| Declarations | `chassis declarations export` | `contracts/<name>/declarations.json` (generated, committed) | Generator |
| Testing | `chassis-testing`, `conformance()` | `test/` | |
| Lint and types | Shared configs | One-line config files | |
| CI | Reusable workflow | Calls it (app target) | Setpiece's root workflow calls it once per affected service |
| Image | Base image and entrypoint | `Dockerfile` | GHCR, signing |

Nothing has two homes except the deliberate pair in C0008 Z-3: tenant isolation is checked in the chassis and again in the model. Nothing is homeless except work parked above the chassis: the identity domain service, the audit service's policies, the browser session helper and an app gateway.

---

## 3. The design

### 3.1 Context (C4 level 1)

```mermaid
flowchart LR
  person([Person, browser or API client])
  admin([Harry, operator])
  extcheck[[Outside uptime check, later]]
  subgraph host [One host, Docker Compose]
    platform[Setpiece platform]
  end
  gh[(GitHub: code, Actions, Packages, GHCR)]
  person -- HTTPS, OIDC --> platform
  admin -- deploy script, Grafana --> platform
  extcheck -. HTTPS probe .-> platform
  gh -- signed release, images --> platform
```

### 3.2 Containers (C4 level 2)

```mermaid
flowchart TB
  client([Client])
  subgraph edge [networks: edge and idp]
    kong[Kong 3.9, DB-less<br/>pre-function strips, post-function calls edge-auth]
    keycloak[Keycloak]
  end
  subgraph svcnet [network: services]
    edgeauth[edge-auth<br/>chassis service: token service and JWKS]
    perms[permissions<br/>only writer to OpenFGA]
    sample[sample<br/>from the template]
    fga[OpenFGA]
    otel[OTel Collector: OTLP and fluent-forward]
  end
  subgraph data [network: data]
    pg[(Postgres 18<br/>a database per service<br/>wal_level=logical)]
    kafka[(Kafka 4.4, KRaft<br/>SCRAM and ACLs)]
    connect[Kafka Connect + Debezium 3.7<br/>one connector per service DB<br/>REST reachable on data only]
  end
  lgtm[otel-lgtm]
  client -- 443 --> kong
  kong -- /v1/authorize --> edgeauth
  edgeauth -- JWKS --> keycloak
  kong -- internal token --> sample & perms
  sample -- check, direct --> fga
  sample -- grant, revoke --> perms
  perms -- write --> fga
  sample & perms & keycloak & fga --- pg
  pg -- WAL --> connect -- produce as connect-producer --> kafka
  kafka -- consume as svc-name --> sample & perms
  sample & perms & edgeauth -. OTLP .-> otel --> lgtm
```

Postgres and Kafka are on both `services` and `data`. Kafka Connect is on `data` only, so no service can reach its REST API (finding N-1).

**The baseline: what must run before any domain service exists.**

| Container | Kind | Why |
|---|---|---|
| Kong | Off the shelf | One way in (M0006) |
| `edge-auth` | Chassis service | Validates sign-in tokens. Issues internal and service-context tokens |
| Keycloak | Off the shelf | Accounts and sign-in |
| `permissions` | Chassis service | The only writer to OpenFGA |
| OpenFGA | Off the shelf | Permission checks |
| Postgres, Kafka, Kafka Connect with Debezium | Off the shelf | Data, events and publishing |
| OTel Collector, host-metrics Collector, otel-lgtm | Off the shelf | Telemetry and alerts (4.10) |
| `sample` | Chassis service, from the template | Exercises every seam the skeleton has. It stands in for a domain service; it is not a product service |
| One-shot containers | `pg-init`, `kafka-init`, `keycloak-init`, `openfga-migrate` and `fga-init` are hand-written in the base file; `pg-init-services`, `<svc>-migrate` and `<svc>-connector` are generated | `pg-init`, `kafka-init`, `keycloak-init`, `fga-init`, and for each service `<svc>-migrate` then `<svc>-connector` |

**After the skeleton:**

- `sample-peer` and onward tokens (S4)
- jobs, `actsFor` and the prune job (S3); the prune job is needed before the first production use
- the audit service
- views, DBOS, GrowthBook with MongoDB, and the identity domain service
- the front end and its session helper
- Copier's `app` target

### 3.3 The chassis, package by package

All packages share one version, through a changesets `fixed` group.

| Package | Contents | Changed from C0004 4.2 |
|---|---|---|
| `chassis-core` | `defineService`, config, secrets, logger, telemetry, lifecycle, health and `chassis health`, `ctx` with its four kinds, errors, the outbound client, the token source (service-context tokens), exception reporting, `chassis declarations export`, `config describe` | No registry client (M0015). Onward tokens come after the skeleton |
| `chassis-http` | Fastify preset, routes that require schemas, internal-token verification, problems, idempotency, pagination, deadline, OpenAPI | Idempotency redesigned (4.5) |
| `chassis-db` | Pool, `db.tx`, `chassis migrate`, role conventions, `trx.change`, the data-migration helper | `db.system` and pruning come after the skeleton |
| `chassis-events` | Envelope, `trx.publish`, `trx.command`, `trx.audit`, the outbox table, the Kafka consumer (`@platformatic/kafka`), inbox, parking, redrive, the sender check and the schema check on receipt (4.2), schema revisions (4.14), AsyncAPI | **No relay** (M0010). Kafka in place of NATS (M0007). The snapshot route comes with views, after the skeleton. When it comes it is `callers: 'service'`, never in `kong.yaml`, and gives tokens only to declared subscribers (R11 design M-5) |
| `chassis-authz` | `can`, `allowed`, `which`, `trx.grant`, `ctx.revoke`, the refusal audit | The OpenFGA SDK's HTTP transport goes through the outbound client, so S-1's breaker and the bulkhead apply to checks. A check made after a grant or revoke in the same request uses `HIGHER_CONSISTENCY` (C0008; R11 design M-4) |
| `chassis-testing` | Testcontainers for Postgres, Kafka, OpenFGA and Keycloak. A test JWKS and token minter. An outbox assertion helper. `conformance()` with its broken fixtures | Kafka in place of NATS. No Debezium in a service's own tests (4.11) |
| `chassis-views`, `chassis-workflows`, `chassis-flags` | Optional | After the skeleton |
| `chassis-tsconfig`, `chassis-eslint-config` | Shared config and fitness rules | Unchanged |
| `create-service` | Copier template | Renamed (R-1). The skeleton uses the `platform` target only |

**The release generator** lives in Setpiece, at `platform/generate/`. It is platform tooling, not a chassis package.

### 3.4 The service template (Copier, `platform` target)

The template grows with the chassis. Each build step adds the files its packages need (section 6).

```
services/<name>/
  package.json, tsconfig.json, eslint.config.ts   one-line configs; versions from the pnpm catalog
  Dockerfile                FROM the chassis base image; HEALTHCHECK in exec form, as in 4.7
  config/config.yaml
  src/main.ts               one defineService call
  src/config.ts             the TypeBox config schema
  src/routes/index.ts, src/routes/example.ts
  src/events/example.ts     one event schema, kind state                 (from step 7)
  src/authz/model.fga, model.test.fga.yaml                               (from step 8)
  migrations/0001_init.sql  one aggregate table with tenant_id leading, version, RLS   (from step 6)
  test/example.test.ts, test/conformance.test.ts
  .copier-answers.yml
contracts/<name>/  openapi.yaml, asyncapi.yaml, declarations.json, package.json   (all generated, committed)
```

**The template holds no Compose entry, Kong route, topic or connector.** All of those are generated.

---

## 4. Design points this checkpoint settles

Finding ids refer to `checkpoint-review-log.md`.

### 4.1 One reference for the build (D-1)

Before step 2, each of the 14 flagged chassis records gets a **"Superseded by"** block at its top. The block names the parts that no longer stand, the master record that replaces them, and the section of this note. Until those blocks exist, every step's build brief cites this note as the reference and the chassis records as detail only.

### 4.2 The outbox, Debezium and the consumer (E-1 to E-5, R1-1, R1-4)

**The table** (one per service database, created by the chassis's own migration, run as the owner):

```sql
create table chassis_outbox (                -- chassis:global
  seq            bigint generated always as identity primary key,  -- commit order for snapshots
  id             uuid   not null unique,     -- CloudEvents id
  kind           text   not null check (kind in ('event','command','audit')),
  topic          text   not null,            -- set by the chassis, never by service code
  aggregatetype  text,                        -- null for command and audit
  aggregateid    text   not null,            -- message key (the partition key)
  type           text   not null,            -- CloudEvents type
  payload        jsonb  not null,
  ce_subject     text   not null,
  ce_time        timestamptz not null default now(),
  ce_dataschema  text   not null,
  ce_tenantid    text   not null,
  ce_aggregateversion bigint,                 -- null for command and audit
  ce_correlationid text,                      -- null in a system context
  ce_causationid text,
  ce_traceparent text,
  ce_authtype    text   not null,
  ce_authid      text   not null,            -- sub (R-14)
  ce_authclaims  text,                        -- {"client_id": ...} (R-14)
  ce_specversion text   not null default '1.0' -- constant; a column only because InsertHeader can't stamp it (erratum E-2026-11-26)
);
create unique index chassis_outbox_version on chassis_outbox
  (ce_tenantid, aggregatetype, aggregateid, ce_aggregateversion) where kind = 'event';
create table chassis_heartbeat (id int primary key, at timestamptz not null);   -- chassis:global
create publication chassis_outbox_pub for table chassis_outbox, chassis_heartbeat with (publish = 'insert, update');
do $$ begin
  execute format('grant select on chassis_outbox, chassis_heartbeat to %I', current_database() || '_cdc');
  execute format('grant insert, update on chassis_heartbeat to %I', current_database() || '_cdc');
end $$;
```

- Constant attributes are not columns, with one exception. These are `ce_specversion` (`1.0`), `content-type` (`application/json`, which is how the Kafka binding carries `datacontenttype`) and `ce_source`. `ce_scope` is reserved by M0025 and added by a chassis migration when the layer above needs it. **Erratum (26 Nov 2026, E03 D-014):** `ce_specversion` is now a column with default `'1.0'`, which service code never sets. Connect's `InsertHeader` parses its literal with `Values`, which turns `1.0` into the integer 1, and a quoted literal keeps its quotes. The E03 host run showed both.
- Rows are **kept**. Debezium ignores deletes. The prune job, which comes after the skeleton, removes rows older than 7 days.

**The generated connector**, `connect/<svc>.json`, with the important keys:

```json
{
  "connector.class": "io.debezium.connector.postgresql.PostgresConnector",
  "plugin.name": "pgoutput",
  "database.hostname": "postgres", "database.dbname": "<db>", "database.user": "<db>_cdc",
  "database.password": "${dir:/run/secrets:<db>_cdc}",
  "key.converter": "org.apache.kafka.connect.storage.StringConverter",
  "value.converter": "org.apache.kafka.connect.json.JsonConverter",
  "value.converter.schemas.enable": "false",
  "heartbeat.interval.ms": "60000",
  "heartbeat.action.query": "insert into chassis_heartbeat (id, at) values (1, now()) on conflict (id) do update set at = now()",
  "topic.prefix": "cdc.<svc>",
  "slot.name": "cdc_<db>",
  "publication.name": "chassis_outbox_pub", "publication.autocreate.mode": "disabled",
  "table.include.list": "public.chassis_outbox,public.chassis_heartbeat",
  "snapshot.mode": "initial",
  "snapshot.select.statement.overrides": "public.chassis_outbox",
  "snapshot.select.statement.overrides.public.chassis_outbox": "select * from public.chassis_outbox order by seq",
  "tombstones.on.delete": "false",
  "predicates": "isOutbox,isMine",
  "predicates.isOutbox.type": "org.apache.kafka.connect.transforms.predicates.TopicNameMatches",
  "predicates.isOutbox.pattern": "cdc\\.<svc>\\.public\\.chassis_outbox",
  "predicates.isMine.type": "org.apache.kafka.connect.transforms.predicates.TopicNameMatches",
  "predicates.isMine.pattern": "^(ev\\.<svc>\\..+|audit\\.<svc>|cmd\\.(<declared-targets>)|__debezium-heartbeat\\.cdc\\.<svc>)$",
  "transforms": "outbox,allow,dropSource,source,ctype",
  "transforms.outbox.predicate": "isOutbox",
  "transforms.allow.type": "org.apache.kafka.connect.transforms.Filter",
  "transforms.allow.predicate": "isMine",
  "transforms.allow.negate": "true",
  "transforms.outbox.type": "io.debezium.transforms.outbox.EventRouter",
  "transforms.outbox.route.by.field": "topic",
  "transforms.outbox.route.topic.replacement": "${routedByValue}",
  "transforms.outbox.table.field.event.key": "aggregateid",
  "transforms.outbox.table.expand.json.payload": "true",
  "transforms.outbox.table.fields.additional.placement": "id:header:ce_id,type:header:ce_type,ce_subject:header,ce_time:header,ce_dataschema:header,ce_tenantid:header,ce_aggregateversion:header,ce_correlationid:header,ce_causationid:header,ce_traceparent:header,ce_authtype:header,ce_authid:header,ce_authclaims:header,ce_specversion:header",
  "transforms.dropSource.type": "org.apache.kafka.connect.transforms.DropHeaders", "transforms.dropSource.headers": "ce_source",
  "transforms.source.type": "org.apache.kafka.connect.transforms.InsertHeader", "transforms.source.header": "ce_source", "transforms.source.value.literal": "<svc>",
  "transforms.ctype.type": "org.apache.kafka.connect.transforms.InsertHeader", "transforms.ctype.header": "content-type", "transforms.ctype.value.literal": "application/json"
}
```

Notes on the connector:

- **Erratum (12 Dec 2026, skeleton review H3):** the value is passed through as written. `value.converter` is `org.apache.kafka.connect.storage.StringConverter` (no `schemas.enable`) and `transforms.outbox.table.expand.json.payload` is `false`. With the JSON converter and payload expansion, Debezium inferred a schema from each payload and rewrote it: nulls, empty arrays and mixed-type arrays came out changed or failed. The `payload-shapes` chain test pins this. The block above shows the 26 Nov form.
- **Heartbeat (R2-D6).** Without it, a quiet service database holds WAL that the busy databases on the same server write, until it hits the slot cap and the slot is invalidated. The chassis migration creates `chassis_heartbeat (id int primary key, at timestamptz)`, adds it to the publication and grants it to `<db>_cdc`. **Erratum (26 Nov 2026, E03 D-014):** Debezium's own heartbeat record must reach Kafka. Connect commits a source offset only for a record it produces, so when the `allow` filter dropped the heartbeat record the slot stayed on the last outbox row while the heartbeat query ran (E03 host run, 180 s, three offset flushes). `isMine` therefore also matches `__debezium-heartbeat.cdc.<svc>`. The generator declares that topic (1 partition, short retention) and gives `connect-producer` `WRITE` and `DESCRIBE` on it. Nobody reads it. With this change the slot moved within 25 s on a quiet database.
- **Only outbox records are routed.** The `isOutbox` predicate applies the router to outbox records alone. The `allow` filter then drops **every record whose topic is not this service's own namespace**. That includes changes to `chassis_heartbeat` (Debezium's own heartbeat record is the one exception, see the erratum above), and any outbox row that names another service's topic or one of Connect's own topics (R2-D3, critical).
- `Filter` drops records silently. The places that report a bad row are the chassis's write-time topic rule and the consumer's sender check, which logs a stable event code.
- **Names in the connector.** `<db>` (underscores) is used for the database, the user and the slot. `<svc>` is used only in topic names and in `ce_source`.
- **Converters (R2-R4):** the key is a plain string, and the body is plain JSON with no schema envelope.
- **Passwords** come through `DirectoryConfigProvider`. A secret file holds only the value (R2-R5).
- **Headers.** The router also writes a header named `id`, besides `ce_id`. It is harmless and ignored.
- **Names.** `<db>` is the service name with `-` replaced by `_`. The same rule applies to databases, roles, slots and publications (R2-R2).

Step 1 checks the exact rendering of the header values, as finding K-3.

**The publisher's name is enforced by the platform, not the producer.**

- **Only Kafka Connect can produce, in two layers.**
  - The Connect worker's own principal, `connect`, handles its internal config, offset and status topics and its group.
  - The principal every connector produces with, set once for the whole worker with `producer.sasl.jaas.config`, is `connect-producer`. Its ACLs allow write **only** on the prefixes `ev.`, `audit.` and `cmd.`.
  - So no outbox row can reach a Connect internal topic, even if the `allow` filter were wrong.
  - Each service's principal, `svc-<name>`, may only read its declared topics and use its own consumer groups.
- **Each connector stamps `ce_source` itself,** from its generated config (E-4).
- **The chassis refuses at write time any event type not in the service's declarations,** so a row can never name an undeclared topic that would stall the connector. The connector runs with `errors.tolerance=none`, so a fault stops it loudly rather than skipping a row (R11 design M-6).
- **Service names** match `[a-z][a-z0-9-]*`. The generator refuses any other name, so no name can widen another service's topic pattern.
- **The chassis sets `topic`.** `trx.publish` and `trx.audit` use the service's own namespace. `trx.command` accepts only targets the service declares it sends to (E-3, layer 1).
- **The consumer checks the sender.** On `ev.<svc>.*` and `audit.<svc>`, `ce_source` must equal `<svc>`. On a service's own `cmd.<me>`, `ce_source` must be a declared sender. A mismatch is dropped and raises an alert. It is not parked. Together this meets M0007's rule, "stop one service publishing under another's name", even against code that bypasses the chassis.

**Ordering at bring-up** (R1-1, critical). For each service the generated `compose` file has:

1. `<svc>-migrate` runs and completes, creating the table, the publication and the grant.
2. `<svc>-connector`, a one-shot container on `data`, waits for Connect to be healthy. It puts the connector config and waits until the connector reports `RUNNING`.
3. `<svc>` depends on both.

`scripts/up` therefore creates the connector after its table and before the service writes anything. `snapshot.mode=initial` also catches any rows written earlier.

**Recovery when the slot is invalidated** (S5; R1 design 2; R2-D7):

1. Stop the connector with `PUT /connectors/<name>/stop`. Only a stopped connector's offsets can be deleted.
2. Drop the invalidated slot with `pg_drop_replication_slot('cdc_<db>')`. A slot that is invalidated but not dropped fails again on reuse.
3. Delete the connector's offsets with `DELETE /connectors/<name>/offsets`.
4. Resume it with `PUT /connectors/<name>/resume`.

**`<svc>-connector`** depends on `kafka-init` having completed, so its topics and access rules exist. It puts the config, then waits until the connector **and its task** are both `RUNNING`. A failed task gets `POST /connectors/<name>/restart?includeTasks=true&onlyFailed=true`. The container gives up and exits non-zero after 120 s, because Kafka Connect does not restart failed tasks by itself (R3 design M-8).

**Retrying and redrive (R6-R2, critical).** C0011's schedule carries over unchanged:

- The consumer process retries each parked key on its own timer, after 1 s, 5 s, 30 s and 2 min, with jitter: five attempts in all. This is part of `chassis-events`, not a `defineJob`.
- When the attempts run out, the key stays parked. The chassis reports it (C0024 R-1), and the parked count per subscriber becomes a metric the alert reads (M0018, M0029).
- **Redrive** is a CLI only, `scripts/compose exec <svc> node /app/node_modules/@outer-pale/chassis-events/bin/redrive.js <subscriber> <key>`. There is no HTTP route for it on the service port (R6 design M-11).
- Redrive and the consumer's parked-key check both take the per-key lock on `hashtext(subscriber || ':' || partition_key)`. It is `pg_advisory_xact_lock` in the normal mode. In `outsideTransaction` mode it is a session lock on a dedicated connection, so no transaction is held across the OpenFGA call (R12 design M-2). This stops a race that could strand one row (R8-R M6).

**The prune rule, after the skeleton (R2-D7).** Prune only when the slot is active and its heartbeat is less than 5 minutes old. Otherwise skip pruning and alert. A connector that is down for a week must never lose undelivered rows. The snapshot re-reads the retained rows in `seq` order, and consumers absorb the duplicates through the inbox or a version check.

**Inbox and parking** (R1 readiness 5):

```sql
create table chassis_inbox (                 -- chassis:global
  subscriber text not null, source text not null, id text not null,
  received_at timestamptz not null default now(),
  primary key (subscriber, source, id));
create table chassis_parked (                -- chassis:global
  subscriber text not null, partition_key text not null,
  topic text not null, kafka_partition int not null, kafka_offset bigint not null,
  headers jsonb not null, body jsonb not null, attempts int not null, last_error text,
  parked_at timestamptz not null default now(),
  primary key (subscriber, partition_key, topic, kafka_partition, kafka_offset));
```

One key always lands on one partition of one topic, so the offset orders a key's parked messages and redrive replays them in that order.

The consumer runs each record in `db.tx` with a `message` context, in this order:

1. **A delivery count, committed before anything else runs (R8-1, critical).**
   - `chassis_delivery (subscriber, topic, kafka_partition int, kafka_offset bigint, deliveries int not null, primary key (subscriber, topic, kafka_partition, kafka_offset))` is shipped by `chassis-db`.
   - The consumer increments the row **in its own short transaction, committed before** the handler's transaction or the `outsideTransaction` path begins. A crash therefore cannot roll the count back.
   - At the third delivery the record is parked without running the handler. That replaces C0011's NATS-only `MaxDeliver` guard.
   - The row is deleted in the transaction that writes the record's inbox row or its parked row, and also when the record is skipped as a duplicate or dropped as not newer. At the third delivery the inbox is checked before parking, so a record that was already handled is skipped, not parked (R9 design M-5).
   - Parked retries raise `attempts` the same way, in their own transaction before each attempt.
   - If parking itself fails, the consumer pauses the partition and seeks back to the record, so no later offset is committed past it.
1a. **The sender check, including the type (R14-1, critical).** A record that fails any part is dropped, its delivery row is deleted, and a stable event code is logged, which alerts:
   - **Events and audit records:** the service part of `ce_type` must equal `ce_source`, and the topic must be the one derived from `ce_type`. A record on `ev.sample.*` carrying `permissions.relationship.*` is therefore refused, even though its topic and stamped source agree.
   - **Commands:** `ce_source` must be a declared sender, and the target in `ce_type` must be the receiving service.
   - Handlers are chosen by **(topic, type)**, never by type alone.
1b. **An event or audit type or major the consumer does not subscribe to** is skipped before the schema check. The delivery row is deleted, no inbox row is written, and nothing is parked (C0012 N-7; R13 design M-2). **An unknown command type or major on `cmd.<me>` is parked and alerts**, because a dropped command, such as a fallback grant, would be lost silently (R14 design M-2).
1c. **The schema check on receipt** (M0025; C0012 N-7).
   - An **event** or **audit record** is validated against the highest revision installed in the consumer of the producer's contract package for that major. Unknown fields are ignored, so a newer revision does not park consumers that have not upgraded.
   - A **command** is validated against the **receiver's own** schema.
   - A missing or wrongly typed required field parks the record (R11 design M-2; R12 design M-1).
2. **The parked-key check.** If the key is parked, append the record to `chassis_parked` and commit, **with no inbox row**.
3. Otherwise, check whether the inbox already holds the record. If it does, skip it.
4. Run the handler, then insert the inbox row, then commit.

On a failure, the transaction rolls back and the record is parked in a fresh transaction, again with no inbox row. Parked rows are inserted with `on conflict do nothing`, so a redelivered record that is already parked does not loop. A retried or redriven parked record is checked against the inbox before its handler runs (R7-R M1). An inbox row is therefore written only when the handler succeeds, so a redriven message is never mistaken for a duplicate (R2-D8).

**`outsideTransaction` mode** (used only by `permissions`; R11-R M4):

```ts
subscribe(type, { mode: 'outsideTransaction' },
  async (msg, ctx, commit) => {
    // 4.5b: the lock, the upsert and event (step 2), then the OpenFGA apply and the lock check
    await commit(lockConnection);   // writes only the inbox row and deletes the delivery row
  });
```

- The chassis does the delivery-count, sender, schema, parked-key and inbox-read checks first.
- `commit(connection?)` runs one transaction, on the connection the handler passes (the lock connection in 4.5b), that writes the inbox row and deletes the delivery row. `permissions` calls it **only after its OpenFGA apply has succeeded and the lock check has passed** (4.5b step 5). A failed OpenFGA apply during an outage leaves no inbox row, so the command is retried or redriven and the fallback grant still lands (R12-3, critical).
- A handler that returns without calling `commit` is treated as a failure.
- **A refusal is not a failure.** If `permissions` refuses a command under W-3, for example a grant on a type the sender does not own, the handler calls `commit(conn, { audit })` with no apply. That writes the audit outbox row in the same transaction as the inbox row, so a crash cannot audit it twice (R14 design M-4). The command is not parked and does not hold its key (W-9; R13 design M-6).

The Kafka offset is committed after the database commit. A crash in between causes a redelivery, which the inbox absorbs.

### 4.3 Postgres on Compose

- One `postgres:18` container, named by digest like every base image (M0027).
  - Settings: `wal_level=logical`, `max_replication_slots=16`, `max_wal_senders=16` and `max_slot_wal_keep_size=10GB`.
  - The slot settings are **fixed constants** in the hand-written base file. The generator fails if the services would need more (R5-R4).
  - The slot alert fires long before the 10 GB limit.
- **`compose.services.yaml` never overrides a container that `scripts/up` step 2 starts** (Postgres, OpenFGA, `pg-init`). Merging the two files would otherwise make Compose recreate them, which is an outage on every run (R5-R4, critical).
- **`pg-init` is safe to run any number of times** (R3-3, critical in round 3). It runs on every `scripts/up`. **`pg-init-services`** runs the following psql for each service, reading the passwords from secret files that `scripts/secrets-init` has already written (4.10). `<db>` is the service name with `-` replaced by `_`. `create database` cannot run inside a `DO` block, and psql variables are not substituted inside dollar quotes. So creation uses `\gexec`, and passwords are set on every run:

  ```sql
  select format('create role %I login', r) from unnest(array['<db>_owner','<db>_app']) r
    where not exists (select 1 from pg_roles where rolname = r) \gexec
  select 'create role <db>_cdc login replication'
    where not exists (select 1 from pg_roles where rolname = '<db>_cdc') \gexec
  alter role <db>_owner password :'owner_pw';
  alter role <db>_app   password :'app_pw';
  alter role <db>_cdc   password :'cdc_pw';
  select 'create database <db> owner <db>_owner'
    where not exists (select 1 from pg_database where datname = '<db>') \gexec
  revoke all on database <db> from public;
  grant connect on database <db> to <db>_app, <db>_cdc;
  \c <db>
  revoke all on schema public from public;
  grant usage on schema public to <db>_app, <db>_cdc;
  alter default privileges for role <db>_owner in schema public
    grant select, insert, update, delete on tables to <db>_app;
  alter default privileges for role <db>_owner in schema public
    grant usage, select on sequences to <db>_app;
  ```

  The owner owns the database, which is why it may create the publication (R2-R2).
- **Tracking tables (R4-1, R4-2, critical in round 4).**
  - Both tracks run through node-pg-migrate, with different `migrationsTable` settings: `chassis_migrations` for the chassis's own files, then `pgmigrations` for the service's. node-pg-migrate creates each table in its own shape.
  - After both tracks, on every run, `chassis migrate` revokes `insert`, `update`, `delete` and `truncate` on both from `<db>_app`, guarded by `to_regclass`.
  - **`select` stays**, because `/readyz` reads the versions as `<db>_app`.

  `pg-init` also creates a `monitor` login role in `pg_monitor`, for the Collector's slot query, the same way.
- **Two `pg-init` containers (R4-3, critical in round 4).**
  - `pg-init` is in `compose.base.yaml`. It runs the hand-written `pg/init.base.sql`, which creates the Keycloak, OpenFGA and `monitor` databases and roles. `openfga-migrate` and `keycloak` depend on it.
  - `pg-init-services` is in `compose.services.yaml`. It runs the generated `pg/init.sql`, with every service's secrets mounted. Each `<svc>-migrate` depends on it.
  - So the base-only start in `scripts/up` step 2 never sees per-service SQL.
- **`pg_hba.conf` is an allowlist (R4 design M-2; R5-R4).**
  - `pg/hba.d/.gitkeep` is committed in step 1, so the directory exists before the generator writes into it (R11-R M7).
  - The hand-written base `pg_hba.conf` holds the superuser line, `host all postgres samenet scram-sha-256`, which only `pg-init` and `pg-init-services` use, and the base pairs (Keycloak, OpenFGA, `monitor`) and ends with `include_dir 'hba.d'`. The **directory** is mounted, not the file.
  - The generator writes `pg/hba.d/services.conf`, one line per database and role pair, and `pg-init-services` runs `select pg_reload_conf()`. A new service's roles therefore work on a running Postgres.
  - `init.base.sql` revokes `CONNECT` from `PUBLIC` on the `postgres`, Keycloak and OpenFGA databases.
  - Each `<db>_cdc` may connect for logical replication to its own database only: `host <db> <db>_cdc samenet scram-sha-256`.
  - There is no `host replication all` line, so a leaked `_cdc` password cannot take a physical base backup of the whole server.
- **The migrate container tolerates a database that is ahead** (R3 design M-5). On a rollback, the older image's `chassis migrate` finds migrations it does not know. It accepts them, because expand-then-contract makes an older image compatible with the newer schema, and exits 0. It still fails on a database that is **behind**, or whose history differs from what the code expects. Step 9 proves a rollback: deploying the previous release after a migration still gives a healthy platform.
- **The chassis's own migrations** ship inside `chassis-db`. They are tracked in a separate table, `chassis_migrations`, and run before the service's own files, which are tracked in `pgmigrations`. Both run in the same `<svc>-migrate` container. `/readyz` checks both against the versions the code expects (R2-R3).
- **No pooler.** The pool maximums add up to less than `max_connections`. This is a recorded deviation from M0004, whose consequences mention a pool per database.
- Only the `<svc>-migrate` container gets the owner's password.

### 4.4 Tenancy, concretely

- **The tenant id is owned by the platform, not by Keycloak (R4-6, critical in round 4).** Keycloak creates an organisation's UUID at run time, and a rebuilt Keycloak would mint a new one. Every row, event and RLS policy would then point at an id that no longer exists, against M0021's "never changes".
  - The deployment's tenant list is committed as `deploy/tenants.yaml`: a fixed UUID per tenant, chosen once at first install, plus the organisation's alias.
  - `keycloak-init` sets `tenant_id` as an **organisation attribute**. The realm turns on "Add organization attributes" on the Organization Membership mapper, so the attribute is in the token.
  - `edge-auth` takes the tenant from that attribute. It refuses an organisation that is missing from the list, or whose attribute does not match it.
  - If Keycloak is rebuilt, `keycloak-init` sets the same attribute again, so **tenant ids** do not change. Person ids are a separate matter, covered by R-15.
  - `edge-auth` reads `deploy/tenants.yaml`, which is mounted read-only into it from step 5. Organisation attributes arrive as arrays of strings. `edge-auth` requires exactly one `tenant_id` value (R5-R3, critical).
  - The realm-as-code also creates a test organisation and test users for K-4, S1 and the conformance suite, in development and CI only.
- `edge-auth` refuses a token that names no organisation or more than one.
- The reserved platform tenant is `00000000-0000-0000-0000-000000000000`, and `edge-auth` refuses it.
- The chassis tables are marked `-- chassis:global` and have no RLS (R-3).

### 4.5 Idempotency (X4; R1 design 4 and 5; readiness 8; zoom-out 6)

```sql
create table chassis_idempotency (           -- chassis:global; pruned after 24 h, after the skeleton
  tenant_id text not null, caller_sub text not null, client_id text not null,
  route text not null, key text not null, request_hash text not null,
  response_status int, response_headers jsonb, response_body jsonb, created_at timestamptz not null default now(),
  primary key (tenant_id, caller_sub, client_id, route, key));
```

- **The key is scoped to tenant, caller, client and route.** For a service-context caller, both `caller_sub` and `client_id` are `svc:<name>`. The same key from another person is a different key.
- **Before anything else runs, including a revoke made before the transaction, there is a short read.** A stored response is replayed at once; a different hash gets 422. A retry therefore never sends a second revoke.
- **Inside the handler's transaction:**
  1. `set local lock_timeout = '100ms'`.
  2. Insert the key row.
  3. Set `lock_timeout` back to its default, so the handler's own row locks keep their normal wait.

  Outcomes of the insert:
  - A lock timeout means a twin is still running, and the request gets 409.
  - A unique violation (`23505`) means a twin finished between the short read and the insert. That aborts the transaction. The chassis re-reads the stored response in a **new** transaction, checks `request_hash` (a mismatch gets 422), and replays it (R2-R9).
- **The handler builds its response inside the `db.tx` callback.** Work that must happen after the commit, such as the direct grant call (S2), is registered with `trx.afterCommit(fn)`. The chassis runs it after commit and before it sends the response (R3 readiness M5).
- **Only a 2xx response is stored** (R-13), just before commit, with its status, body and the headers `ETag`, `Location` and `Content-Type`. Any error rolls back, which leaves the key free.
- A route with `idempotent: 'required'` and no key gets 400.
- **A grant or revoke must be on the aggregate the transaction changes (R7 design M-4).** Otherwise versions from two different counters would be compared.
  - `trx.grant` is refused when its object is not the aggregate passed to `trx.change`.
  - `ctx.revoke(aggregateRef, …)` takes the aggregate reference. The transaction then fails at commit if `trx.change` did not touch that aggregate. The revoke stands, which is the safe direction (R8 design M-3).
- **A revoke's version is never taken from the client (R6-2, critical).**
  - Before the revoke, a short read takes the aggregate row's stored version, *n*. If `If-Match` is missing, the request gets 428; if it differs from *n*, 412. Both happen before any network call.
  - The revoke then carries *n* + 1, which is the version the change will take.
  - A client can therefore never write an arbitrary number into the permission version store.
  - The revoke's idempotency key is `hash(request key, object, relation, subject)`. Every retry sends an identical revoke. A revoke route always requires an `Idempotency-Key`, so there is always a request key to derive from. That closes R1 design 4. Finding A-2's tie rule is still for OUT-5.

### 4.5b The permissions write path: proposed for OUT-5 (R5-2, R8, R9-2)

M0022 promises that "a late grant cannot undo a revoke".

**Why this is a proposal, not a settlement.** Rounds 5, 8 and 9 each found a new interleaving in this algorithm. The permissions service is a platform service designed a level above the chassis (C0008), and M0022 leaves its write path open under OUT-5. So this section is **proposed for OUT-5 as ruling R-16**, with its remaining risk stated. Step 8 builds it only after OUT-5 accepts it, with the tests below as its gate. Nothing in the chassis packages depends on how `permissions` does this internally.

**Proposed algorithm: store first, then converge.** For each grant or revoke `(relationship, version v, op)`:

1. Check out a connection from a dedicated lock pool for this one write. Take `pg_advisory_lock(hash(relationship))` on it, with a 5 s `lock_timeout`. Session locks are re-entrant within one session, which is why the connection is not shared.
2. **On that same connection**, in one short transaction:
   - Run the upsert `insert … on conflict … do update set version, op … where stored.version < v` on `relationship_version (store, object, relation, subject, version, op)`.
   - Write `permissions`' own event `ev.permissions.relationship`, numbered by its own `trx.change` on a relationship aggregate, **only when the upsert changed a row**.

   Running this on the lock connection means a lost lock session makes the transaction fail. The write then starts again at step 1.
3. Read the stored `(version, op)`. This is now the newest op, whether or not this write won.
4. **Apply the stored op** to OpenFGA, with `on_duplicate: ignore` or `on_missing: ignore`. No transaction is open, so C0008 R1 holds.
5. **Check the lock is still held** on the same connection, through `pg_locks` for this backend.
   - If it is not, another writer may have run in between. Start again from step 1, which re-reads and re-applies the newest stored op. A writer whose OpenFGA call landed late therefore always converges to the newest state before it finishes.
6. Release the lock in `finally`. If the unlock fails, destroy the connection.

**Notes on the algorithm:**

- A write that is not newer still runs steps 3 to 5, so every writer ends by applying the newest stored op.
- The `cmd.permissions` handler runs in the consumer's `outsideTransaction` mode, in the same order. Its delivery count and inbox check come first (4.2).
- `permissions`' own routes do not use chassis idempotency (4.5). The version rule makes a repeat harmless, and the key row could not live inside step 2's transaction without holding it across the OpenFGA call.

**Remaining risk, stated for OUT-5.** If a writer's OpenFGA call lands late and the writer then crashes before step 5, OpenFGA may disagree with the stored op. The next write to that relationship, or reconciliation (C0008 W-5, proposed), repairs it. Until W-5 exists, the platform test runs a post-crash check.

**Step 8's gate:**

- a grant and a revoke racing on one relationship, a thousand times
- a lock session killed mid-write, in the interleaving round 9 found
- a crash after the OpenFGA call

None may leave a revoke undone, except the stated crash case before repair.

### 4.6 Kong and `edge-auth` (G-1, K-1, R1 readiness 9 and 14)

- **Kong 3.9.x, DB-less.** `kong.yaml` is generated. The admin API is off. TLS uses a mounted certificate.
- **Gateway telemetry (R5-4, critical).** The generated `kong.yaml` turns on Kong's open-source `prometheus` and `opentelemetry` plugins.
  - The `opentelemetry` plugin starts the trace, so one trace id runs from the gateway through every service (M0016).
  - The `prometheus` plugin, scraped by the OTLP Collector on Kong's status listener (on `ops` only), gives M0018's per-service success rate "at the gateway".
- **Reloading configuration (R10-R M5).**
  - The generator emits a `kong:` override in `compose.services.yaml` that holds **only** a label with the hash of `kong.yaml`. This is allowed because Kong is not started in `scripts/up` step 2.
  - **Every container that mounts a generated or deploy file gets a label with that file's content hash, written by the generator** (R12-R1, critical). That covers `platform/index.json` in every service, and `deploy/tenants.yaml` and `edge-auth/clients.json` in `edge-auth`. Both are mounted, not built into the image. A release that changes only those files therefore recreates the containers that read them, and so does a rollback.
  - For **every bind-mounted file named in the hand-written `compose.base.yaml`**, `scripts/up` computes the hash and passes it through an environment variable used in that container's labels. That covers the Collector's config, Grafana's alert and recording-rule files in otel-lgtm, Kong's certificate, and Kafka's `start.sh` and properties template (R13 design M-3). One cost is accepted: a change to `platform/index.json` recreates every service.
  - **`scripts/compose`** wraps `docker compose`. It sets `COMPOSE_FILE`, the env file (`.env` or `.env.dev`) and every hash variable, and every runbook command uses it, including redrive. The list of hashed mounts is derived from `docker compose config`, and CI checks that every bind mount carries a label. A bare `docker compose` command therefore cannot blank the labels and recreate Postgres or Kafka (R14 design M-5).
  - A changed file therefore recreates its container, and is never silently ignored.
- **`pre-function` (access phase) on every generated route:**
  - Read the client's `Authorization` header, then **always remove `Authorization`, `Cookie`, every `x-chassis-*` header and every forwarded-identity header** before the request goes on (R2-D4, critical in round 2). The identity provider's token never reaches a service, on public routes as well (M0012).
  - **The `edge-auth` call runs in `post-function`,** which runs after `rate-limiting` in the access phase. The header stripping stays in `pre-function`. Kong's open source cannot reorder plugins, and a flood of bad tokens must be limited before it reaches `edge-auth` (R7 design M-1). K-1 proves the order and that Kong sees real client addresses.
  - That call is `POST http://edge-auth:8080/v1/authorize`, through `resty.http`. The body is `{ authorization, route, method, path }`, and the timeout is 2 s. `edge-auth` looks up the target service and everything else from `route` in its own `clients.json` (R6 design M-10).
  - `route` is the declared route template, for example `GET /v1/examples/{id}`. The generator writes it into each route's config, and `edge-auth` uses it to look up the timeout and `callers`.
  - Kong runs with `untrusted_lua=sandbox`, and `untrusted_lua_sandbox_requires=resty.http`.
  - On 200, set `Authorization: Bearer <x-chassis-internal-token>`, `x-chassis-correlation-id` and `x-chassis-budget-ms` from the response, then proxy.
  - Otherwise return `edge-auth`'s status and Problem body. If the call itself fails, return 503.
- **No public service routes in the skeleton** (R3 design M-7). M0012 says a request without a valid token "never reaches a service". C0006 I-1's `public: true` is therefore suspended until a master record allows it. The generator refuses a declared public route **that Kong would serve**.
- **The actor on a service's call made for a person (R11 design M-3).** The chassis accepts an `onBehalfOf` field **only** from a service-context caller, and only on routes that declare `acceptsOnBehalfOf`. **The generator refuses `acceptsOnBehalfOf` in any service but `permissions`.** The field changes **only the envelope's actor**, which is `authid` = the person, with `authclaims.via` = the calling service. `can`, `allowed` and `which` always take their subject from the token's `sub`, so no service can have a check made as someone it names (M0022; R12-2, critical). `authclaims` is exactly `{"via": "<service>"}` on both paths, for an actor that came through `onBehalfOf`. On the outbox path `via` = `ce_source`. The person's own `client_id` is not carried through a service hop. A request made directly by a person keeps `{"client_id": …}` (R-14; R13-R M5). Both the direct path and the outbox path to `permissions` therefore produce the same envelope, and service code never sets `authid` (M0025, M0017). Step 8 compares the two.
- **Service-context tokens** carry `sub = svc:<name>`, which is the same string as `ce_authid` for a service actor (R11-R M8).
- **`/v1/service-tokens` contract (R9-R M3).** The request uses HTTP Basic with user id `<service name>` and password `<secret>` (RFC 7617), and a body of `{ audience, tenant }`. Each service mounts **its own** client secret. `edge-auth` mounts all of them. The person who caused a grant or revoke is never in the token: `chassis-authz` puts the unverified actor in the `/v1/grants` and revoke bodies, and in the `cmd.permissions` payload (R10 design M-2). Whether a `system` context may ask for the reserved platform tenant is decided with R-3, after the skeleton. `edge-auth` checks the audience against the caller's declared `calls`, and the tenant against `deploy/tenants.yaml`.
- **`edge-auth`'s internal routes (R4-4, critical in round 4).** `/v1/authorize`, the JWKS and `/v1/service-tokens` cannot carry an internal token. `/v1/service-tokens` authenticates with the calling service's client secret (R-5).
  - These routes are declared `auth: 'none-internal'`. That route kind is allowed **only in `edge-auth`**. It is never written into `kong.yaml`, and it is listed in `edge-auth`'s OpenAPI document. The chassis refuses it in any other service.
  - `edge-auth` takes the target service, the timeout and the callers from its own `clients.json`, keyed by the route template Kong sends. It never takes them from the request body.
- **Keycloak's own routes,** for its sign-in pages and its token endpoint, are generated **without** the `pre-function`. Its cookies and its `Authorization: Basic` must pass through, and Keycloak is not a chassis service. Only `/realms/<realm>/protocol/openid-connect/…`, `/realms/<realm>/login-actions/…` and `/resources/…` are routed. `/admin`, `/realms/master` and `/realms/<realm>/clients-registrations` never are (R4 design M-6; R5 design M-10).
- **Timeouts.** Kong sets timeouts on its Services, so the generator emits one Kong Service per route group with a different timeout.
- **`/v1/authorize` needs no shared secret.** It mints nothing unless it receives a valid Keycloak access token addressed to the edge. Now that Kong removes `Authorization` on every route, services never hold one. Kong never routes outside traffic to it.
- **`keycloak-init` runs `keycloak-config-cli`** (pinned image) against a realm file that **the generator writes from `deploy/tenants.yaml`**: one organisation per tenant, with its `tenant_id` attribute. Step 5 proves that `keycloak-config-cli` manages organisations and their attributes. If it cannot, the fallback is a `kcadm.sh` script in the same container (R12-R M2). Test users and the test organisation come from a separate file, which is applied only when `SEED_TEST_USERS=true`. That is set by `scripts/up --dev` and CI, and never by deploy (R11-R M5).
- **Keycloak realm as code (`keycloak-init`) sets five things,** and is the only place they are listed. Without all five, every token is refused (R2-D14, R2-R12, R6-R major 3):
  1. an audience mapper that puts the edge client in `aud`
  2. `organization` as a default client scope
  3. "Add organization attributes" on the Organization Membership mapper, so the `tenant_id` attribute from 4.4 is in the token
  4. `at+jwt` on for each client
  5. a `client_id` claim mapper, because Keycloak user tokens carry `azp`, and C0006 I-2 requires `client_id`
- **Rate limits (R6 design M-4).** Kong's open-source `rate-limiting` plugin, in local mode, sits on every generated route and on Keycloak's sign-in and token routes. The default limits are in the generator and can be changed per route.
- **Kong's upstream checks** are active on `/readyz` and passive on 5xx (documented for the open-source edition; proved in K-2).

### 4.7 Health and timeouts (R-6, R-7)

| Setting | Value |
|---|---|
| `/readyz` fails on | Not started, draining, own database unreachable, migration version behind the code |
| `/readyz` reports only | OpenFGA, Kafka, `edge-auth`'s JWKS |
| Compose health check | Exec form, `["node", "/app/node_modules/@outer-pale/chassis-core/bin/health.js"]`, which calls `/readyz`. The distroless image has no shell, so a pnpm `.bin` shim would not run. Every 5 s, 3 retries, start period 60 s. `/livez` and `/readyz` need no token and are never routed through Kong |
| Start order | `depends_on: service_healthy` for each declared `uses`, plus the migrate and connector ordering in 4.2 |
| Request timeout | 15 s default, 18 s at most. Kong's route timeout is that plus 1 s, so the chassis's Problem response reaches the client before Kong times out |
| Drain | 20 s. `stop_grace_period` 30 s |
| Consumer handler timeout | 15 s. A message unfinished at drain is rolled back and delivered again |

### 4.8 Background jobs

After the skeleton. A job is an interval timer holding a session advisory lock on a direct connection, in a `job` or `system` context, under `defineJob` in core. DBOS replaces it behind the same name when the first saga arrives.

### 4.9 Telemetry storage (R-9)

The Collector sends to one `grafana/otel-lgtm` container. Services speak only OTLP, so this can change without touching them.

**otel-lgtm keeps its data on a named volume, with metric retention of 35 days.** The image has no setting for it, so the base file overrides the bundled Prometheus's start flag. Logs and traces keep 7 days. The volume counts towards the disk alert (R12 design M-5). M0018's targets run over a rolling four weeks, and the image's defaults keep data inside the container for about 15 days. Step 1 checks that the volume survives a container recreate (R11 design M-1).

### 4.10 Generation, release and deploy (R-11; zoom-out 8)

- **`compose.base.yaml`** is written by hand and committed. It holds every off-the-shelf container: Postgres, Kafka, Connect, Keycloak, OpenFGA, Kong, both Collectors and otel-lgtm. Step 1 produces it. **`compose.dev.yaml` is loaded only by `scripts/up --dev`** (R7-1, critical).
- `scripts/deploy` refuses the flag and fails if the file is named.
- Until step 5 the file holds step 3's hand-written `sample` entry, which uses `build:`. Before `scripts/build-local` exists, `--dev` skips it (R10-R M1). From step 5 it holds **overrides only**: the source mount and `node --watch`, and never `image` or `build`. A CI check enforces that.
- Production therefore always runs the signed image named by digest (M0027).
- **`pnpm platform:generate`** reads every `declarations.json` and writes:

| File | Contents |
|---|---|
| `compose.services.yaml` | For each service: `<svc>-migrate`, `<svc>-connector`, `<svc>`, with health checks, `depends_on`, secrets and grace periods |
| `platform/services.txt` | The long-running services `scripts/up` waits for |
| `kong/kong.yaml` | Routes and Kong Services with timeouts, `pre-function`, `rate-limiting`, `post-function`, the `prometheus` and `opentelemetry` plugins, upstream checks, and Keycloak's scoped routes |
| `kafka/init.sh` | Topics, partitions and retention; `svc-<name>` users; read ACLs |
| `connect/<svc>.json` | 4.2 |
| `fga/fga.mod` and its modules | The composed modular model, written by `fga model write --file fga/fga.mod` |
| `pg/init.sql`, `pg/hba.d/services.conf` | Databases and roles; the `pg_hba` allowlist |
| `keycloak/realm.json` | The realm and one organisation per tenant, with its `tenant_id` attribute, from `deploy/tenants.yaml` |
| `edge-auth/clients.json` | Each service's `calls`, for service-context tokens, and its routes' `callers` |
| `platform/index.json` | Type ownership (W-3), the senders each service accepts, and the tenant list. Mounted read-only into every service. Generated from step 7 |

  CI fails if any generated file differs from what is committed.

- **`scripts/up` is the only way to start the platform,** both for development and for deploy. It is **safe to run any number of times**; running it twice in a row is part of step 1's test.
  - It includes `compose.services.yaml` only when that file exists, and runs `fga-init` only when `fga/fga.mod` exists. So it works from step 1, before either is generated (R3-4, critical in round 3).
  - It never names a one-shot container in `--wait`. It pins the Compose version that step 1 proves.
  - It runs these steps in order (R2-D2, critical in round 2):

  1. **`scripts/secrets-init`** runs on the host and is safe to repeat. It reads the service list from `contracts/*/declarations.json` and the base list from `platform/secrets.base.yaml`. It writes every secret file that does not exist yet into `./secrets/`, which git ignores. The list below is illustrative; the base file is the authority (R9-R M2):
     - the Postgres superuser password, and the Keycloak, OpenFGA and `monitor` database passwords
     - the Grafana admin password and the `svc-collector` SCRAM password
     - the key that signs page tokens (C0009 9.5)
     - a **self-signed TLS certificate and key** for Kong, when none exists, so a clean checkout and a fresh host come up. Where the real certificate comes from stays open (R13 design M-4). The generated certificate's subject marks it as self-signed. `scripts/deploy` warns loudly on it, and the outside check fails while it is in use (R14 design M-6)
     - each `<db>_owner`, `_app` and `_cdc` password
     - the SCRAM passwords for `admin`, `connect`, `connect-producer` and each `svc-<name>`
     - the OpenFGA preshared key
     - `edge-auth`'s Ed25519 signing keys (C0006 I-7)
     - each service's `edge-auth` client secret (R-5)
     - the Keycloak admin password

     Every **password** is alphanumeric and written **with no trailing newline**. `edge-auth`'s signing key is an Ed25519 private key in PKCS#8 PEM, made by `openssl genpkey -algorithm ed25519`. `--add-scram` cannot parse `,`, `]` or `=`, and `DirectoryConfigProvider` passes a trailing newline through unchanged. `secrets-init` also creates an **empty** `./generated/fga.env` if there is none.

     Compose finds every secret file in place when it creates a container. `pg-init` and `kafka-init` only *apply* these secrets.
  2. **With `compose.base.yaml` only:** `docker compose up -d --wait postgres openfga`, then `docker compose run --rm fga-init`. Here `openfga-migrate` is a dependency of `openfga`, and is not named.
     - `fga-init` is **safe to repeat** (R3-3, critical in round 3). It finds the store by its fixed name, or creates it if it is missing, and never makes a second one. It writes a new model only when the composed model differs from the latest one. Then it writes the store id and the current model id to `./generated/fga.env`.
     - `fga-init` is under a Compose profile, so step 3 never runs it again.
     - It runs the pinned **platform init image** (`platform/images/init/`). Step 7 builds, pushes and pins it with curl, jq and the connector scripts, for `<svc>-connector`. Step 8 adds the `fga` CLI and the `fga-init` scripts (R9-R1).
     - Every service that reads `fga.env` declares it as `env_file: [{path: ./generated/fga.env, required: false}]`. Compose checks `env_file` when it loads the project, so a required file would break every command on a clean checkout (R3-2, critical in round 3).
     - Services pin the model id (C0008 M-3).
  3. **`docker compose up -d --wait <every long-running service>`**, named explicitly so the one-shot containers are not waited on, with both files, brings up everything else, using the per-service ordering from 4.2. `compose.services.yaml` also extends `connect` and `kafka-init` with each service's secrets, and gives `pg-init-services` its secrets. Only the generator knows which those are. Neither `connect` nor `kafka-init` is started in step 2, so extending them never recreates a running container.

- **Which file holds each one-shot container.**
  - `compose.base.yaml` holds `pg-init`, `kafka-init`, `keycloak-init`, `openfga-migrate` (which depends on `pg-init`) and `fga-init`.
  - `compose.services.yaml` holds `pg-init-services`, and each service's `<svc>-migrate` and `<svc>-connector`.
  - `<svc>-connector` runs from the pinned **platform init image** (`platform/images/init/`). It is built in the Setpiece repo, published to GHCR and pinned by digest from step 7.
  - `kafka-init` runs from the pinned `apache/kafka` image, using its admin tools and an admin client config (R5-R1, critical).
  - Neither runs a service image.
- **Generator rules for steps 5 to 7.** It emits `<svc>-migrate` only for a service that uses `postgres(...)`, and `<svc>-connector` only once the service uses `events(...)`.
- **Building images on the host (R11-R2, critical).** `pnpm install` of `@outer-pale/*` from GitHub Packages always needs a token.
  - A read-only package token lives in `~/.config/setpiece/packages-token`, outside `./secrets` and outside the repository.
  - The template `Dockerfile` reads it only through BuildKit, `RUN --mount=type=secret,id=npm …`, so it never enters an image layer. `scripts/build-local` and step 3's `build:` entry pass it.
  - The same token is used for `docker login ghcr.io` on the deploy host, which pulls images and never builds them.
  - Step 3 proves the build, and that the token is absent from `docker history`.
- **Restart policy.** Long-running containers use `restart: unless-stopped`. After a host reboot, a systemd unit runs `scripts/up`, so ordering and the one-shot containers apply again (R5 design M-8).
- **Images by digest (R4 design M-4; R5-R5, critical).**
  - `compose.services.yaml` names each image as `${IMAGE_<SVC>:?}`, where `<SVC>` is the service name in upper case with `-` replaced by `_`. A missing variable fails loudly.
  - `scripts/build-local` builds every service image and writes the `IMAGE_*` lines to **`.env.dev`**, never to `.env`. `scripts/up --dev` runs it on every call and passes `--env-file .env.dev`.
  - On a host that has been deployed to, marked by `/etc/setpiece/deployed`, `--dev` refuses to run.
  - A plain `scripts/up` checks every `IMAGE_*` in `.env` against the signed `release.json` before it starts anything (R8 design M-4).
  - Steps 3 to 8 run with `scripts/up --dev`; from step 9 the host runs releases. The systemd unit on a development host runs `scripts/up --dev`.
  - The list of long-running services that `--wait` names is **`platform/services.txt`**, which is committed. Step 3 writes it by hand, the base file's list plus `sample`, and from step 5 the generator writes it, so CI's diff covers it. `generated/` holds only the git-ignored `fga.env`.
  - `scripts/build-local` relies on Docker's layer cache, so an unchanged service costs almost nothing, and a newly added service or edited source is never left stale (R7-R M2). `scripts/deploy` never runs `build-local`.
  - `scripts/deploy` writes `.env` from the release's `release.json` instead.
  - `release.json` is a **CI-built release artefact**, made after the images are pushed. It is not a committed, generated file.
- **Connector repair (R4 design M-3).** `<svc>-connector` runs on every `scripts/up` and restarts failed tasks. So the S5 runbook for a task that failed during an outage is "run `scripts/up`".
- **Kafka (`apache/kafka` 4.4).** A mounted start script, `kafka/start.sh`, replaces the image's command:
  1. It reads the SCRAM and JAAS passwords from `/run/secrets` **at run time**, so they never appear in the container's command or environment, or in `docker inspect` (M0013).
  2. It renders `server.properties` from a committed template.
  3. It runs `kafka-storage.sh format --ignore-formatted -t <cluster id> -c server.properties --add-scram …` for `admin`, `connect` and `connect-producer`. The cluster id is kept in a file on the data volume.
  4. It starts the broker.

  **The design-level settings** follow. The exact file is produced and committed in step 1, which proves it starts:
  - `process.roles=broker,controller`, `node.id`, and a controller quorum on localhost
  - **`CONTROLLER://127.0.0.1:9093`**, reachable from inside the container only (R3-1, critical in round 3). `User:ANONYMOUS` is a super user there, and nothing outside the container can reach it.
  - `SASL_PLAINTEXT://:9092` for every client, advertised as `kafka:9092`
  - `inter.broker.listener.name=SASL_PLAINTEXT`
  - `sasl.mechanism.inter.broker.protocol=SCRAM-SHA-512`
  - a protocol map listing both listeners
  - `StandardAuthorizer`, with `super.users=User:admin;User:ANONYMOUS`
  - the internal topics at replication factor 1
  - `auto.create.topics.enable=false`

  The health check runs `kafka-broker-api-versions.sh` with an admin client config. `kafka-init` signs in as `admin` and creates three things:
  - **Topics:** `ev.<svc>.<aggregate>` with 3 partitions, `cmd.<svc>` and `audit.<svc>`. Retention follows R-10.
  - **Users:** `svc-*`.
  - **ACLs:** `connect` gets its internal topics and group. `connect-producer` gets write on the prefixes `ev.`, `audit.` and `cmd.`. Each `svc-*` gets read on its declared topics and its own group prefix.
- **Kafka Connect** runs the `quay.io/debezium/connect:3.7` image. The worker sets:
  - `config.providers=dir` with `DirectoryConfigProvider`
  - SASL for the worker itself (`connect`)
  - `producer.*` SASL as `connect-producer`
  - `consumer.*` and `admin.*` SASL as `connect`
  - its config, offset and status topics at replication factor 1
  - the REST listener on the `data` network only
  - `connector.client.config.override.policy=None`, so no connector config can switch to another principal (R3 design M-9)

  The Compose health check calls `GET /connectors`.
- **Every service's platform context** is generated as `platform/index.json` and mounted read-only into each service container. It carries:
  - which object types each service owns, which `permissions` uses for W-3
  - which senders each service accepts commands from, which the consumer's sender check uses
  - the tenant list

  `chassis-core` reads it at start-up when it exists. It is optional until step 7 generates it (R2-D10).
- **Logs and the slot alert (R2-D10).**
  - **No Collector reads host files (R8-2, critical; this replaces the host-file reading of rounds 5 to 7).**
    - Adding `CAP_DAC_READ_SEARCH` re-enables `open_by_handle_at`, the known "Shocker" container escape, so a Collector that read `/var/lib/docker/containers` could read the whole host disk.
    - **Container output instead travels through Docker's `fluentd` log driver**, with `fluentd-async: "true"`, `mode: non-blocking` and a buffer. Without `fluentd-async`, a container cannot start while the Collector is down. With it, containers start in any order, after a reboot, or while the Collector is being recreated, and their lines arrive later (R9-1, critical). The OTel Collector and otel-lgtm use Docker's `local` driver, never `fluentd`. The JSON `log` field is parsed back into fields. **The chassis logger caps every line below 16 KB**, truncating fields if it must, so Docker never splits a service's line. Lines from off-the-shelf products may still split, which M0017 tolerates (R10 design M-3). It goes to the **OTel Collector's `fluentforward` receiver**, published on host loopback only (`127.0.0.1:24224`), which is where the Docker daemon sends it.
    - Docker's dual logging keeps a local copy, so `docker logs` still works and a crash still leaves the last lines (M0017). The driver runs in the daemon, not in the container, so a container that crashes loses nothing it had already written.
    - The **OTel Collector** is on `services` and `ops`. It runs non-root with `cap_drop: [ALL]` and has no host mounts. It receives OTLP and fluent-forward, scrapes Kong, and runs the `sqlquery` receiver as `monitor`.
    - A small **host-metrics Collector** is on `ops` only. It runs non-root with no capabilities, with a uid no other container uses. It **does not mount the host's `/proc`**, because that would expose other processes' environments and secret mounts. Its own `/proc` already shows host-wide CPU, memory, load and disk statistics. One empty probe directory on the data filesystem gives disk usage. It mounts no Docker socket, no container logs and no `./secrets` (R9 design M-2).
    - A Kafka principal, `svc-collector`, with read on consumer group offsets, gives the consumer-lag metric (M0018).
  - It queries `pg_replication_slots` (`active`, and `pg_wal_lsn_diff` for retained bytes) with its `sqlquery` receiver, as a read-only monitoring role. That is where M0029's "connector stopped, or slot growing" alert comes from.
- **Deploy** runs on the host with `scripts/deploy <version>`:
  1. Pull the release and check its signature and every image's signature.
  2. Refuse anything unsigned.
  3. Run `git checkout --force --detach <sha>`, using the commit SHA in the signed `release.json`, which also carries the tree id. Every plain `scripts/up` then requires a clean `git status` for tracked files, and `HEAD^{tree}` equal to the signed tree id. That one check covers every tracked file, generated or hand-written: `compose.base.yaml`, `clients.json`, `platform/index.json`, `kafka/init.sh`, the model, `deploy/tenants.yaml` and the scripts. A tag that was moved or a local edit cannot slip through (R10 design M-1).
  4. On the first deploy, write the marker `/etc/setpiece/deployed`. The release checks in a plain `scripts/up` apply only when the marker exists. Before it exists, during steps 1 to 8 and on a fresh host before its first deploy, `scripts/up` has no release to check (R11-R M1).
  - **How `release.json` is signed (R11-R M2).** CI signs it with `cosign sign-blob`, keyless. `scripts/deploy` verifies it with `cosign verify-blob`, with these pins (R12-1; R13-1, critical):
    - **`release.json` is signed by Setpiece's own release workflow** (`.github/workflows/platform-release.yml`), because Setpiece tooling assembles it. It is verified with an **exact** identity: that workflow's path at `refs/tags/v<version>` (R14 design M-1).
    - **Images** are signed by the chassis's reusable workflow, called from Setpiece's CI on `main`. They are verified by `--certificate-identity-regexp`, anchored to that workflow's path and a version-tag ref: `^https://github.com/Outer-Pale/<chassis repo>/\.github/workflows/release\.yml@refs/tags/v[0-9]+\.[0-9]+\.[0-9]+$`. A chassis upgrade changes that ref, so it cannot be an exact pin, or the first upgrade would be refused (S6). The `uses:` line for that workflow is pinned by **tag**, never by commit SHA, and Renovate is set to keep it so; a SHA would not match the regex.
    - **The issuer:** `https://token.actions.githubusercontent.com`.
    - **The caller, exactly:** `--certificate-github-workflow-repository Outer-Pale/<platform repo>`, and the trigger.
    - **The ref that built each file, exactly:** images are built on `refs/heads/main`, and `release.json` is signed on `refs/tags/v<version>`, which `scripts/deploy` already knows.
    - **The platform init image** is built and signed the same way as service images, and named in `release.json` as `IMAGE_INIT`, so deploy refuses an unsigned one (R14-R M5).

    A release signed from an app repository or a stranger's repository is refused. App images, once they exist, need their own repository pins.
  - **Offline verification (R12 design M-4).** The release bundle carries each Sigstore bundle. `cosign verify-blob --bundle` runs against a trusted root cached on the host, so a reboot with no network still verifies.
  - **Where the release comes from (R12-R M3).** It is a GitHub Release asset: `release.json` and its bundles. CI writes the digests of unchanged services from the previous release into the new `release.json`. The host keeps the current release in `/etc/setpiece/release/`.
  5. Run `scripts/up`.

  **Rollback** returns to the previous release's images. The schema stays, which expand-then-contract makes safe.
- **CI.** Setpiece's root workflow calls the chassis's reusable workflow once for each affected service. That is the same workflow app repos call (R1 design 8).

### 4.11 Testing the outbox

- A service's own tests assert outbox rows through a `chassis-testing` helper.
- Consumer tests feed real Kafka, using headers built by the same envelope code.
- One platform test in Setpiece runs the real chain (Postgres, Debezium, Kafka, consumer) in step 7 and on every release.
- Under M0026, Debezium's delivery is platform behaviour that the platform test proves, not chassis behaviour that must be proved in every service.

### 4.12 Compose networks (N-1)

| Network | Members |
|---|---|
| `edge` | Kong (443 is the only port published to the outside; Grafana is published on host loopback only, see `ops`) |
| `idp` | Keycloak, `edge-auth`, `keycloak-init`, Kong (for the sign-in routes), Postgres. Services cannot reach Keycloak's admin or management endpoints (R5 design M-4) |
| `services` | Kong, `edge-auth`, every chassis service and its `<svc>-migrate`, OpenFGA, Postgres, Kafka, the OTLP Collector, `pg-init`, `pg-init-services`, `openfga-migrate`, `fga-init` |
| `data` | **Only** Postgres, Kafka, Kafka Connect, each `<svc>-connector` and `kafka-init`. No container built from a service image joins it (R4-5, critical in round 4) |
| `ops` | The OTel Collector, the host-metrics Collector, Kong's status listener, and otel-lgtm. Grafana is published only on `127.0.0.1` on the host, is reached by an SSH tunnel, and has anonymous login off. Services cannot reach Grafana or its stores (R4 design M-1) |
| `mail` | Keycloak only: its way out to send email, because `idp` has no route off the host (added 25 Dec 2026, people and access release 1) |

- Kafka Connect's REST API is unauthenticated, and it resolves secret files. So Connect sits on `data` only, and no service can reach it.
- `edge-auth` fetches the JWKS from `http://keycloak:8080/realms/<realm>/protocol/openid-connect/certs`. It checks `iss` against the public issuer URL (`KC_HOSTNAME`), not the internal one (R2-D1, critical in round 2).

### 4.12b Container hardening (R6-1, critical)

A service image chooses its own `USER`. Run as root, it keeps Docker's default `NET_RAW`, which is enough to ARP-spoof the bridge and read plain-HTTP traffic between containers. That traffic includes Keycloak tokens on their way to `/v1/authorize`, and service-context tokens.

**Settled:** for every service, migrate and one-shot container it generates, the generator writes:

- `cap_drop: [ALL]`
- `security_opt: [no-new-privileges:true]`
- a forced non-root `user:` (the distroless `nonroot` id)
- `read_only: true` with a `tmpfs` for `/tmp`
- `mem_limit` and `pids_limit` defaults (R6 design M-8)

The hand-written base file does the same for each off-the-shelf container: `cap_drop: [ALL]`, then an explicit `cap_add` list for each product, recorded in step 1. Postgres's entrypoint, for example, needs `CHOWN`, `SETUID`, `SETGID`, `DAC_OVERRIDE` and `FOWNER`. `idp` and `data` are `internal: true` networks, with no route out of the host.

K-6 checks **every** long-running container: none can open a raw socket.

**Secret files (R6 design M-9).** `./secrets` on the host is mode `0700`, owned by the deploy user. Each file in it is `0444`, so any uid can read a file that is mounted into its container. Compose mounts only the files a container declares. Step 1 checks that each product can read its own file. A product that cannot read a secret from a file gets a config file rendered by `secrets-init` and mounted as a secret. OpenFGA's `/etc/openfga/config.yaml`, holding its preshared key and database URI, is the known case (R7-R M4).

### 4.13 Library choices (checked 24 Nov 2026)

| Need | Choice | Evidence |
|---|---|---|
| Kafka client | `@platformatic/kafka` 2.19 | Its engines allow Node 26, and CI runs on 26. `@confluentinc/kafka-javascript` has no Node 26 binaries |
| Kafka | `apache/kafka` 4.4, combined KRaft | Official image and docs |
| Debezium | 3.7 | Supports Postgres 14 to 18 |
| OpenFGA | v1.23 | Release notes |
| Kong | 3.9.x open source | R-0 |

### 4.14 Smaller settlements from rounds 6 and 7

| Point | Settled |
|---|---|
| Event identity formats are permanent (M0025), so they are part of ruling R-1 | **`ce_type`:**
- an event is `<svc>.<aggregate>.<verb>.v<major>`
- a command is `<target>.<command>.v<major>`
- an audit record is `<svc>.audit.<action>.v<major>`; `audit` is a reserved aggregate name, which the generator refuses (R8 design M-5)

**`ce_subject`:** the aggregate id for an event, the command key for a command, and the actor's id for an audit record.

**`ce_source`:** `<svc>`, stamped by the connector.

**Actor:** a person is `authtype=app_user`, `authid=<Keycloak sub>`. A service is `authtype=service_account`, `authid=svc:<name>`.

**`ce_dataschema`:** `<base URL from R-1>/<svc>/<ce_type>/<rev>.json`.

**Who owns which schema (R12-R2, critical):**

- **Events:** the publishing service, in its contract package.
- **Commands:** the **receiving** service. `permissions.grant.v1` and `permissions.revoke.v1` live in `permissions`' contract package and are published under `/permissions/…`. Senders depend on that package. `chassis-authz` declares `@setpiece/permissions-contract` as an **optional peer dependency**, and each sending service declares it as a normal dependency, so pnpm's strict layout resolves it. `chassis-authz` loads the command schema and its revision from there, to validate before commit (O-2) and to set `ce_dataschema`. In Setpiece, service images are built from the repository root with `pnpm deploy --filter <svc>`, so workspace contract packages reach the image. App repositories get contract packages from GitHub Packages (R14 design M-3). The chassis repository therefore never depends on a Setpiece package (R13 design M-5).
- **Audit records** supplied by the chassis, such as the refusal audit: `chassis declarations export` writes their schemas into each service's own `contracts/<svc>/schemas/`, under that service's name.

**Where `<rev>` comes from (R11-R1, critical):**

- Each event type is declared in `src/events/*.ts` as `{ type, major, rev, schema }`.
- `chassis declarations export` writes each revision to `contracts/<svc>/schemas/<ce_type>/<rev>.json`, and the file is committed.
- CI refuses to edit a committed revision. A changed schema needs `rev + 1`, and is checked against every earlier revision of its major. A breaking change needs a new major.
- The reusable workflow's Pages job publishes every committed revision of every service in the repository, as a full-site rebuild.

All of these are settled with R-1, before step 7 (R7 design M-5) |
| Outbox depth (M0018) now that rows are kept | Measured as each replication slot's lag in bytes, from the OTLP Collector's slot query. "Rows not yet sent" no longer exists as a count |
| The refusal-audit window (R-12) | Held in memory, per instance. The skeleton runs one instance of each service. More instances may each record one refusal per window, which is acceptable |
| Who ships the chassis tables' DDL | `chassis-db` ships every `chassis_*` table's migration, including the tables `chassis-events` uses, on the single `chassis_migrations` track and in file order. `chassis-events` ships none |
| The conformance suite before step 9 | `conformance()` grows one step at a time from step 4, with each step's checks. Step 9 adds the broken fixtures that prove the checks |
| Kafka down while Connect runs (R6 design M-5) | The worker sets `producer.delivery.timeout.ms` and retries very high, so a task waits instead of failing. Any task that does fail is mended by the next `scripts/up` (4.10), and the alert on a growing slot fires meanwhile |
| Grafana and rules | Grafana's admin password is a secret file from `secrets-init`. Service-level targets are recording rules in the Prometheus rule format, evaluated by the Prometheus inside otel-lgtm (M0018). Alerts are Grafana-managed rules, provisioned from committed YAML files, and notifications are sent by Grafana (M0029; R7-R M6) |

### 4.15 Accepted for the skeleton, and stated

- **Forged log lines.** Any service on `services` can send OTLP or fluent-forward lines under any `service.name`, so an exception report or `event` code could be forged. This is accepted for one builder's own services. Alerts that matter (the slot, consumer lag, the breaker, disk) come from metrics the platform itself produces.
- **Signing-key rotation** for `edge-auth` (C0006 I-7: publish the next key before using it) comes after the skeleton. `secrets-init` writes one key.

### 4.16 Left out of the first build

gRPC, sagas and DBOS, views, GrowthBook, compaction, a pooler, onward tokens, jobs and pruning, the audit service, the identity domain service, the front end, Copier's `app` target, mutation and load testing.

---

### 4.17 Punch list: majors from the final review round, settled at their build step

Round 15 found no critical finding. Its majors are listed here and **not yet worked into the sections above**. Applying them unreviewed is how earlier rounds created new critical findings. Each one is settled, and checked, in the step named.

| # | Major | Settle in step |
|---|---|---|
| P-1 | `connect` depends on `kafka-init` (`service_completed_successfully`), and `edge-auth` (the stub, then the real one) depends on `keycloak-init`. Without these, the one-shot containers never run | 1, 5 |
| P-2 | `IMAGE_INIT` everywhere as `${IMAGE_INIT:?}`. `build-local` pulls the pinned digest into `.env.dev`. The init image is signed by Setpiece's own workflow and gets its own exact identity pin | 7 |
| P-3 | The template `Dockerfile` has two stages: a `node:26` build stage with pnpm running `pnpm deploy --filter <svc>`, then distroless. The build context is the repository root. A committed root `.dockerignore` keeps out `secrets/`, `.env*` and `generated/`, with a CI check. Set `inject-workspace-packages=true`. Contract packages ship JSON and JavaScript, never `.ts` | 3 |
| P-4 | Directory mounts that are reloaded, not recreated (`pg/hba.d`, Grafana provisioning), are exempt from hash labels and listed. Labels are written as `${X_HASH:?use scripts/compose}`, so a bare `docker compose` fails instead of recreating Postgres or Kafka | 6 |
| P-5 | In a message context on `cmd.<me>`, the chassis sets `authclaims` to `{"via": ce_source}`. Events keep the producer's `authclaims` | 8 |
| P-6 | Keycloak's networks are as 4.12 says. The diagram and K-6 are corrected to match | 1 |
| P-7 | Step 1 writes `platform/services.txt`. From step 5 the generator reads the base file's service list with `docker compose config --services` | 1, 5 |
| P-8 | "Parked at the third delivery" is the one wording | 7 |
| P-9 | `declarations.json` names the service's model module, which is where `fga.mod` and W-3 type ownership come from | 8 |
| P-10 | S5's pruning line is marked "after the skeleton" | 9 |
| P-11 | An audited `chassis events discard <subscriber> <key>` for a parked head that can never succeed. Parked keys that failed as an unknown type are retried automatically at start-up | 7 |
| P-12 | The contract package is `@outer-pale/permissions-contract`, because the GitHub Packages scope must equal the owner. It is named before step 2 publishes anything | 2 |
| P-13 | After step 7, a service that subscribes to commands or owns types refuses to start without `platform/index.json` | 7 |
| P-14 | `scripts/up` step 3 runs with `--remove-orphans` (never step 2). Connectors not in the generated set are deleted. Step 9's rollback test covers a release that removed a service | 9 |
| P-15 | `pg-init-services` sets passwords as client-computed SCRAM verifiers, never plain text, so they cannot show in `pg_stat_activity` or the logs | 6 |

## 5. Traceability matrix

There is one row per capability. The 291 detailed requirements stay in `chassis-requirements.md`, checked by `adr-trace.mjs`. Scenarios are defined in `checkpoint-scenarios.md`. "Later" marks a capability that belongs after the skeleton.

| # | Requirement | Record | Element | Scenario | Open point |
|---|---|---|---|---|---|
| 1 | Refuse a bad sign-in token at the edge | M0012 | Kong `pre-function`, `rate-limiting`, `post-function`, and `edge-auth` | S1 | K-1, R-0 |
| 2 | Every service checks an internal token addressed to it | C0006 I-1 to I-4 | `chassis-http` | S1 | |
| 3 | Identity never comes from headers; headers are stripped at the edge | C0006 I-3 | Kong, `chassis-http` | S1 | |
| 4 | The tenant comes from the token only | M0021 | `edge-auth`, `ctx` | S1 | K-4 |
| 5 | RLS on tenant tables; a runtime role that does not own them | M0021 | `chassis-db`, `pg-init` | S2 | |
| 6 | Permission check, fail closed, straight to OpenFGA | M0022 | `chassis-authz` | S1, S5 | |
| 7 | Only the permissions service writes | M0022 | `permissions`; lint as interim | S2 | R-8, OUT-5 |
| 8 | Revoke before the transaction; grant after the commit, with an outbox fallback | C0008 W-2 | `chassis-authz` (4.5) | S2 | A-2, OUT-5 |
| 9 | Change and event in one transaction | M0010 | Outbox | S2 | |
| 10 | Commit order per aggregate, including after a re-snapshot | M0010 | `seq`, snapshot order | S2, S5 | |
| 11 | No publishing under another service's name | M0007 | Read-only service principals; `ce_source` stamped; consumer check | S2 | |
| 12 | Envelope attributes as headers | M0025 | Columns and router placement | S2 | K-3 |
| 13 | Schema check before commit, and again on receipt | M0025 | `chassis-events` | S2 | |
| 14 | A duplicate has no second effect | C0012 N-1 | Inbox | S2 | |
| 15 | A failing key parks alone; redrive keeps order | C0011, C0012 N-3 | `chassis_parked` | S2 | |
| 16 | Versions without gaps; a second writer is refused | C0023 | `trx.change`, unique index | S2 | |
| 17 | Every event names its actor | C0021 21.1 | `ce_auth*` | S2 | |
| 18 | Work without a request has a kind, a tenant and an actor | C0021 21.2 | `ctx` | S2 (message), S3 later | |
| 19 | Service-context tokens for calls to platform services | C0022 22.2, P-7 | `edge-auth`, token source | S2 | R-5 |
| 20 | Onward tokens | C0022 22.1 | Later | S4 later | R-4 |
| 21 | Deadline travels with the request; 504 when it runs out | M0023 | `chassis-http`, outbound client | S1, S5 | |
| 22 | Retries, retry budget, bulkhead, breaker | M0020, C0016 | Outbound client | S5 | |
| 23 | Idempotency-Key | M0023 | 4.5 | S2 | |
| 24 | `ETag` and `If-Match` | M0023 | `trx.change` | S2 | |
| 25 | Problem Details | M0023 | `chassis-http` | S1 | |
| 26 | Ready, alive and drain | M0028 | Core, Compose, Kong | S5, S7 | K-2 |
| 27 | Start order from declarations | M0028 | Generator | S7 | |
| 28 | Config and secrets | M0013 | Core | S7 | |
| 29 | Log fields and correlation id | M0017 | Core | S1, S2 | R-1 |
| 30 | Traces across HTTP and Kafka | M0016 | OTel, `ce_traceparent` | S2 | |
| 31 | One report per unexpected failure | C0024 | Core | S5 | |
| 32 | A refused check is audited | C0025 N-1 | `chassis-authz` | S1 | R-12 |
| 33 | Audit records kept durably | C0025 | Retention (R-10), then the audit service later | S2 | R-10 |
| 34 | Alerts on slot, lag, parked, breaker, errors and disk; the outside check | M0029 | Rule files | S6 | Channel, check |
| 35 | Code and declarations agree; generated files match | M0015 | Export and generator, with CI diffs | S7 | |
| 36 | Signed release; unsigned refused | M0027 | Deploy script | S7 | |
| 37 | A chassis upgrade reaches every service | C0004, M0027 | Renovate, Copier | S6 | |
| 38 | Conformance suite with broken fixtures | M0026 | `chassis-testing` | S7 | 144 requirements have no named check |
| 39 | Service boundaries enforced in Setpiece | C0003 T-7 | dependency-cruiser | S7 | |
| 40 | Success rate and latency measured at the gateway | M0018 | Kong `prometheus` plugin, scraped by the OTLP Collector | S6 | |
| 41 | One trace id from the gateway through every service | M0016 | Kong `opentelemetry` plugin | S1, S2 | |
| 42 | A late grant cannot undo a revoke | M0022 | `permissions` store-first, converge (4.5b) | S2 | R-16, OUT-5 |
| 43 | A person's id never changes | M0021, M0025 | Keycloak user id, kept by restoring Keycloak with its users | S7 | R-15 |

Every row has exactly one home.

---

## 6. Build plan · walking skeleton

The steps are in dependency order. No step needs a later one. "On Compose" means on the target host, from a clean checkout, with `scripts/up`.

| Step | What | Implements | Done when |
|---|---|---|---|
| 0 | Rulings R-0 to R-16. "Superseded by" blocks on the 14 flagged records | All | Rulings recorded. `adr-check` passes |
| 1 | **Host spike.** `compose.base.yaml` on the networks in 4.12, with `scripts/secrets-init`, `scripts/up`, `pg-init` for the Keycloak and OpenFGA databases, `openfga-migrate`, the Kafka format, a hand-written realm, and `kafka-init` with the full ACL set from 4.10 plus one test topic and one read-only test principal, plus a stub `edge-auth` in plain Node | M0003, M0006, M0007, M0010, M0014, M0016 | Every container healthy after `scripts/up` from a clean checkout, **and again after a second `scripts/up`** (nothing duplicated), with memory recorded by `docker stats`. **K-1:** Kong 3.9's `pre-function` strips headers and puts the token in `kong.ctx.shared`. `rate-limiting` then runs, and limits by the real client address. `post-function` then calls the stub through `resty.http` under the sandbox and forwards the header the stub returns. **K-2:** Kong takes an unhealthy upstream out of service. **K-3:** a hand-made outbox table, publication and connector (the JSON from 4.2) deliver a row whose headers match every `ce_*` column, including `ce_authclaims`, with a plain-string key, a plain JSON body, every header and the stamped `ce_source`. A row naming another service's topic, or `connect-configs`, is dropped. The heartbeat moves the slot on a quiet database. A re-snapshot comes out in `seq` order. **K-4:** a Keycloak token carries `typ: at+jwt`, the edge client in `aud`, `client_id`, and the organisation's `tenant_id` attribute, set by step 1's hand-written realm (step 5's `keycloak-init` takes over). **K-5:** `@platformatic/kafka` on Node 26 reads it, headers included, as a read-only principal, and that principal cannot produce. A container on `services` cannot reach port 9093. A container started while the Collector is stopped still starts, and its lines arrive later. Secret files have no trailing newline. **K-6:** no container on `services` or `ops`, including a stand-in container on `services` (repeated in step 6 with a real migrate container), and Keycloak on `idp` and `edge`, can reach Connect's REST API on port 8083. No Collector can reach a Docker socket, container log files or `./secrets`, and none holds an added capability. Base images are pinned by digest. Off-the-shelf products (Keycloak, OpenFGA, Kong's certificate key) read their secrets from files, and a non-root container can read its mounted secret files. **Stop rule:** if the host cannot carry these containers, or K-1 fails, stop and bring it to Harry |
| 2 | The chassis repo: shared configs, the reusable workflow, the distroless base image, empty packages published to GitHub Packages; the Setpiece workspace | C0002, C0019, M0027 | Each chassis package grants the Setpiece repository Actions read access, and Setpiece CI installs `@outer-pale/chassis-core@0.1.0` with `GITHUB_TOKEN` |
| 3 | `chassis-core`, including `chassis declarations export` (the outbound client follows in step 8, with the token source); template v1 (core only); `sample` generated from it and run from a hand-written `compose.dev.yaml` entry until step 5's generator replaces it | C0001 contract, C0004, M0013, M0016, M0017, M0028, C0024 | `sample` runs from `.ts` on Node 26 in the distroless image, with telemetry. A bad config lists every error and stops. `config describe` hides secrets. Logs carry the fixed fields and reach the store through Docker's `fluentd` log driver and the Collector's `fluentforward` receiver, with the JSON fields intact. SIGTERM drains within 20 s. A thrown error produces one report. The exec-form health check works. `/readyz` checks only the process and draining until step 6 |
| 4 | `chassis-http`, `chassis-testing` (token minter); template v2 adds an example route with no database | M0023, C0005, C0006 I-1 to I-7, C0009 (not idempotency) | Conformance identity checks pass: forged header ignored, ID token refused, wrong `aud` refused, HS256 refused. Problem shape. 504 on a spent budget |
| 5 | `scripts/build-local`; the `none-internal` route kind; `deploy/tenants.yaml` and the generated `keycloak/realm.json`; the step 1 stub `edge-auth` removed from `compose.base.yaml`; real `edge-auth` (stateless: no database and no events in the skeleton; its keys come from secret files, and each token it issues is logged with its `jti`, audience, tenant and caller, never the token itself; the conformance suite checks it); the generator for `kong.yaml`, `compose.services.yaml` and the route part of `edge-auth/clients.json`; `keycloak-init` | M0006, M0012, M0014, M0015, C0006 | **S1's identity half on Compose:** a Keycloak token reaches `sample` as an internal token, and bad tokens and forged headers are refused at the edge. Generated files match in CI |
| 6 | `chassis-db`, `pg-init`, migrate containers; template v3 adds a migration and an aggregate; idempotency | M0004, M0021, C0007, C0010, C0023 23.1, 4.5 | Tenancy conformance passes. K-6 is repeated from a real migrate container. A concurrent change at the same version gets 412 from `trx.change`. `If-Match` gives 412 and 428. Idempotency replays with headers, returns 422, 409 and 400, and scopes keys per caller. Readiness fails when either migration track is behind. A hyphenated service name maps to valid identifiers |
| 7 | `chassis-events`; the platform init image (built, pushed and pinned); `platform/index.json` (generated); schema revision files and the Pages publish job; generator for `kafka/init.sh`, `connect/*.json` and the connector containers; template v4 adds an event, and `sample` subscribes to its own `ev.sample.example` with a test-only handler that fails on request. The subscription is declared, so `kafka-init` grants `svc-sample` read (R10-R M4); the platform chain test | M0007, M0010, M0025, C0011 parking, C0012 | **S2's event half on Compose:** a rollback publishes nothing; a commit always arrives with every header; a duplicate has no second effect; a poison key parks alone and redrives in order, **with no message lost to the inbox**; an event missing a required field is parked on receipt; an undeclared event type is refused at write; a record carrying another service's type on its own topic is dropped by the sender check; an edited committed schema revision fails CI; `outsideTransaction` mode commits the inbox row in its own transaction; a record that kills the process is parked after three deliveries; two outbox writers at one version, one refused by the unique index; an outbox row naming another service's topic is dropped by the connector filter; a forged record on a topic is dropped by the consumer's sender check, which logs its stable event code; the slot recovery runbook works, with a test-only Compose override, run by the chain test outside `scripts/up`, that sets a small `max_slot_wal_keep_size` so a slot can be invalidated on purpose; the generator writes the `cmd` alternative only when a service declares targets |
| 8 | `chassis-authz`, `acceptsOnBehalfOf`, the outbound client (undici and cockatiel: S-1's breaker, the bulkhead, retries), `permissions`, base model, `fga-init`, service-context tokens, and the `calls` part of `clients.json`; template v5 adds the model | M0022, C0008, C0022 22.2 | **S1 and S2 complete:** 403 plus one audit record per minute; OpenFGA down gives 503; a cross-tenant check is denied; a failed revoke fails the request; a retried revoke is identical; a lost grant call arrives through the outbox (registering `authz()` in `defineService` adds `permissions` to the exported command targets and `calls`; the generator writes `fga/fga.mod`, an OpenFGA modular model listing the base module and every service's module); a write call outside `permissions` fails lint; the 4.5b gate passes, once R-16 is ruled; a revoke with a forged `If-Match` gets 412 and stores nothing;  a second `scripts/up` reuses the OpenFGA store |
| 9 | The conformance suite with broken fixtures (C0008's "a service's own credential cannot write" recorded as **known failing** under R-8); alert rules; release and deploy script; the upgrade test | M0020, M0026, M0027, M0029, C0004 | **S5 passes. S7 passes through `scripts/deploy` on a fresh host.** Deploying release N−1 after a migration leaves a healthy platform (rollback). S6 passes up to the alert firing in Grafana; delivering it to a person waits for the channel ruling. Deploy refuses an unsigned image and a changed generated file. Keycloak restored by `pg_restore` keeps every person id (R-15). Chassis 0.2.0, with one package change and one template change, reaches `sample` through Renovate and `copier update` with CI green |

**After the skeleton, in this order:**

1. Jobs, pruning and `actsFor`, with S3. Needed before the first production use.
2. Onward tokens and `sample-peer`, with S4.
3. The audit service.
4. The front end, once the session decision is made.
5. Views.
6. The first saga, with DBOS.
7. GrowthBook.
8. The identity domain service.
9. The first product application.
