# E01 · ADR register

18 Nov 2026. One row per decision record. The reasons behind each verdict are in `adr-review-findings.md` (X = contradiction, M = missing decision, numbered there). No decision has been changed.

**Ruled 18 Nov: the whole chassis design is work in progress and nothing stands yet.** The records and the standard now live in `docs/chassis/`. All 21 records are now Proposed. "Accepted in drafting" on a Status line marks the 18 you ruled on while drafting; those rulings can still change.

## What exists now

| Thing | Where | How it is checked |
|---|---|---|
| 24 records, all Proposed: 21 accepted in drafting and 3 with no full ruling yet (0020, 0021, 0022), Nygard format (Status, Context, Decision, Consequences), numbered sub-decisions kept inside | `docs/chassis/adr/` | `node scripts/adr-check.mjs` |
| Reference review (not a decision) | `docs/chassis/adr/reference/0000-…` | |
| One combined file, generated | `docs/chassis/adr-combined.md` | `node scripts/adr-build.mjs --check` |
| 291 requirements, each traced to a record | `docs/chassis/chassis-requirements.md` | `node scripts/adr-trace.mjs` |
| Link check | | `node scripts/adr-links.mjs` |
| The collaboration standard (Draft), copied in unchanged on 18 Nov | `docs/chassis/standards/service-collaboration-standard.md` | Reviewed against the records in `collaboration-standard-review.md` (findings S1 to S22) |

## Register

Verdicts are the final ones after comparing with the independent review. Confidence is in the verdict, not in the decision.

| ADR | Decision in a sentence | Verdict | Confidence | Reversal cost | What I need from you |
|---|---|---|---|---|---|
| 0001 | Kubernetes in every environment, behind a runtime contract the chassis implements | Sound with reservations | Medium | Medium (platform) | ~~Confirm 0014 wins on config (X2).~~ Restate "portable APIs only" now that later records use operator CRDs |
| 0002 | Node 26 running `.ts` directly; pnpm 12, Turbo in Setpiece, ESLint 10 | Sound with reservations | Medium | High (language rules) | Nothing yet; the workspace-package build gap is a skeleton test |
| 0003 | Services bounded by domain; platform in one repo (Setpiece), apps in their own | Sound with reservations | High | High (boundaries) | ~~OK to correct "schema" to "database" in T-7 (X7)~~ Done |
| 0004 | Versioned chassis packages plus a thin Copier template; one `defineService` call | Sound with reservations | High | High | ~~**Q2:** where the `defineService` declarations get decided (M1)~~ See 0020 |
| 0005 | Fastify 5 wrapped by the chassis; TypeBox; code-first OpenAPI 3.1, committed and gated | Sound | High | High (schema library) | Contract package scope: `@setpiece` can't be published on GitHub Packages (X6) |
| 0006 | Keycloak; the edge mints a 60 s per-audience internal token; Envoy Gateway plus `edge-auth` | Sound with reservations; onward hops underspecified | Medium | High (token model) | ~~**Q3:** identity off the request path and the onward-token protocol (M2, M3)~~ See 0021 and 0022 |
| 0007 | Tenant id everywhere, silo first, RLS on every tenant table, tenant in the event envelope | Sound with reservations | High | High | Status of the chassis's own tables under RLS (X13); later batch |
| 0008 | OpenFGA called directly through `can()`; services write their own tuples through the outbox | Engine and interface sound; **tuple writes questionable** | Medium | High (`can()`) | **Q1:** revokes that lag or park, and apps holding an unscoped OpenFGA credential (X1) |
| 0009 | Path majors, RFC 9457, Idempotency-Key, If-Match, cursor pages, a deadline header | Sound with reservations | High | Medium to high | Idempotency storage rule can't be built as written (X4); later batch |
| 0010 | Postgres 18 on CloudNativePG, a database per service, `pg`, Kysely, SQL migrations | Sound with reservations | Medium | High (store, isolation) | First-install ordering and the startup schema check; later batch |
| 0011 | NATS JetStream, with per-key parking and redrive built in the chassis | Broker sound; consumer settings underspecified | Medium | High (delivery semantics) | Commands have no subject they may be published on (X3); later batch |
| 0012 | CloudEvents envelope in TypeBox; one outbox for events, commands and tuples; polling relay; inbox | Sound with reservations | Medium | High | Relay's Kubernetes `Lease` against the runtime contract (X12); later batch |
| 0013 | DBOS, opt-in, behind `defineSaga` and `defineJob` | Sound with reservations | Medium | Low now | Nothing; unknowns are already listed in the record |
| 0014 | Typed config from a mounted ConfigMap; secrets only as files; rotation hooks | Sound with reservations | High | Low to medium | ~~OK to correct the readiness slip in X-3~~ Done. Reload against checksum; later batch |
| 0015 | OTel SDK loaded by the chassis; OTLP out; Victoria stack plus Jaeger by default | Sound with reservations | Medium | Low to medium | An alerting path is undecided; later batch |
| 0016 | Probe, drain, shedding and retry defaults, with numbers | Sound with reservations | Medium | Low each, high together | Readiness on NATS (X9); 30 s requests against a 20 s drain (X10); later batch |
| 0018 | Vitest, real dependencies, a conformance suite with broken fixtures, static gates | Sound with reservations | Medium | High (the suite) | Nothing yet; 104 of 223 requirements have no check named |
| 0019 | GitHub Packages under `@outer-pale`; one reusable workflow; signed images; Kyverno; Helm and Flux | Sound with reservations | Medium | Medium (registry, scope) | Repo home and visibility; later batch |
| 0017 | No record. App manifest, removed 17 Nov | | | | Declarations now proposed in 0020; run-time app install still deferred |
| 0020 | **Proposed.** A service registry holding services, versions, instances and each service's declarations; instances self-register (your ruling) | Not reviewed: I wrote it | | High (registration shape) | ~~20.3~~ ruled 18 Nov: Kubernetes Service address. Still to rule: 20.1, 20.4 and G-7 |
| 0021 | **Proposed.** Work without a request gets a context with a kind, a tenant and an actor carried in the event envelope | Not reviewed: I wrote it | | High | ~~21.1~~ ruled 19 Nov: every event carries an actor. Still to rule: 21.2 to 21.4 |
| 0022 | **Proposed.** The edge mints the onward tokens up front; the token service issues service-context tokens | Not reviewed: I wrote it | | High | Rule on 22.1 and 22.2 |
| 0023 | **Accepted in drafting, 19 Nov.** An aggregate helper with one version per aggregate; every change published with gap-free numbers; payload kinds; views built from events, rebuilt from an owner's snapshot route | Not reviewed: I wrote it | | High (numbering, payload kinds) | Nothing. Its changes to ADRs 0004, 0009, 0012, 0015 and 0020 were applied on 19 Nov, each with a dated amendment |
| 0024 | **Accepted in drafting, 19 Nov.** Exception tracking: the chassis reports only unexpected failures, as OpenTelemetry log records; the tracker is a platform choice | Not reviewed: I wrote it | | Low to medium | Nothing. Its changes to ADRs 0015 and 0018 were applied on 19 Nov |
| 0025 | **Accepted in drafting, 19 Nov.** Audit logging: the trail is built from the events every service publishes; every event carries an opaque actor; one chassis call for actions that change nothing | Not reviewed: I wrote it | | High (the actor on events) | Nothing. Rule N-1 was corrected on acceptance and confirmed by you: rejected tokens are logged, not audited |

## Evidence in brief

- **Code citations:** 23 checked at the pinned commits. The central claims hold. Five line ranges are wrong, two claims are overstated, and one pair of files cited in 0008 was not found.
- **Links:** 153 of 155 answered; the other two refused automated requests.
- **Quotes:** 59 of 72 found at their source; 3 in 0004 are not at the source cited; the rest could not be machine-checked.
- **Not verified:** version and release-date facts from late 2026.

## Questions for you · batch 1

Highest reversal cost first. Each needs your ruling; I have changed nothing.

~~**Q1 · 0008 · How should permission changes reach OpenFGA?** As written, a grant or revoke waits for the outbox relay, and a revoke that parks stays unapplied until redriven. Separately, a third-party app would hold an OpenFGA credential that can write any tuple. Choices I can see:~~
- **A.** Keep the outbox for grants, but apply revokes to OpenFGA directly inside the request and fail the request if that fails (reconcile repairs the rest). Treat a parked tuple write as a paging alert.
- **B.** Keep the outbox for both and accept the lag: state a bound as a requirement, and drop the "same request" consistency claim.
- **C.** Put a small write proxy in front of OpenFGA that scopes each caller to its own types. This also answers the third-party-app problem, but brings back a service you removed.
- My recommendation is A now, and C when apps from others are designed.

**Answered 18 Nov (B1): a permissions service is the only writer. ADR 0008 rewritten; to be interrogated in OUT-5.**

~~**Q2 · 0004 and 0017 · Where do the `defineService` declarations get decided?** Six records depend on declared relations, events, egress hosts, retention and dependencies, and deploy-time tools (the chart, NATS permissions, the OpenFGA model Job, the edge) need them as data outside the process. No record specifies them since 0017 was removed. I recommend a new record, 0020, for the declaration schema and its export, leaving run-time app install deferred.~~

**Answered 18 Nov: a service registry with self registration. Written up as proposed ADR 0020.**

~~**Q3 · 0006 · What identity does work have when there is no request?** Event handlers, the relay, sagas and jobs have no caller and no user token, and `can()` always uses the caller. Also undecided: how a service gets a token for the next hop without `edge-auth` being on every call. I recommend one new record covering both, because they share the answer to "who may act for whom".~~

**Answered 18 Nov: propose two records. Written up as proposed ADR 0021 and ADR 0022.**

~~**Q4 · Stale text · May I apply dated amendments where a later ruling of yours already settles the point?** That covers: 0001's config row (0014 wins), "schema" to "database" in 0003, 0004, 0008 and 0009, the `@outer-pale` package names throughout, the readiness wording in 0014 X-3, and "proposed" wording in records that are Accepted. Each would be marked "Amended 18 Nov 2026" in the record, as the earlier amendments are.~~

**Answered 18 Nov: yes. Done; each amended record carries an "Amended: 18 Nov 2026" line.**

## Questions for you · from the collaboration standard review

Added 18 Nov. Detail is in `collaboration-standard-review.md`.

**Q5 · Is the collaboration standard binding, and which copy is the master?** It is a Draft awaiting your acceptance, yet seven accepted records cite it as the rule (S7). There are now two identical copies: this repo's and the one in `setpiece-design`.

**Answered in part, 18 Nov: not yet binding.** The standard stays a Draft. Where a record cites it, the record's own text is the decision and the standard is background. Still open: which copy is the master, and what has to change before you accept it. The changes are drafted in `collaboration-standard-proposed-changes.md`: Group A follows accepted records, Group B (B1 to B6) needs your choice.

**Q6 · The event envelope (S4, S8).** Add `tenantid` to the standard's table, say what `scope` holds and who sets it, and pick how `aggregateversion` stays contiguous: an event for every version, a published-event number, or a `previousversion` attribute.

~~**Q7 · May I propose one record for aggregates and views (S9, S10, S11, S17)?** It would cover the aggregate version helper, the snapshot query, the view helper and the payload kind. No record covers any of them today.~~

**Answered 18 Nov: yes, CQRS is needed. Written up as proposed ADR 0023.**

Q1 gains an argument: the standard's §7.1 says the authorisation store has exactly one owning service (S1).

Batch 2, once these are answered: X3 and the consumer settings (0011), X4 (0009), X13 (0007 and 0012), X9 and X10 (0016), the first-install ordering (0010), X6 and the repo home (0019), and the names in permanent identifiers (M6).

## Rulings from the 18 Nov discussion of the standard

All are design-phase rulings: nothing is built until versioning and authority are settled. No record or standard text has been changed for them yet.

| Item | Ruling | Still open |
|---|---|---|
| B6 | This repo holds the master copy of the chassis documents. Harry will reconcile the other copies later | |
| Q6 | For the scope being designed now: one organisation, one deployment, as ADR 0007 already says. `tenantid` stays in every row and event, so an enterprise with several tenants in one deployment remains possible later | Nothing now. Cross-tenant administrators and row-level security as the live boundary are questions for that later case |
| B3 | The floor is business logic, a level above the chassis, and belongs to the data. The envelope reserves an optional `scope` attribute; the platform layer defines its meaning and sets it from the aggregate | ADR 0006 puts a floor in the internal token; it needs the same treatment |
| B4 | Event sourcing is not enforced. The chassis is mandatory; the template switches optional parts, such as event sourcing, on or off | Whether contiguous version numbers and the unique index apply to every service that publishes, sourced or not |
| B1 | Two platform services, following the Zanzibar model: identity (Keycloak) and permissions. The permissions service is the only writer to OpenFGA. Services check OpenFGA directly, read-only. **ADR 0008 is rewritten to this.** | To be stressed and interrogated in Linear issue OUT-5. Rules W-2, W-4, W-5 and W-6 in ADR 0008 are proposed. ADR 0012 no longer lists tuple writes (amended 19 Nov) |
| B2 | Chassis level: the chassis checks each event against its schema before commit, and consumers validate on receipt. Every service and app uses the chassis and is in the service registry | ADR 0012 N-7 should park an event with a missing or wrongly typed required field. The gateway for apps written by others is parked for the level above |
| Naming | Another agent is preparing naming documents, to be reconciled here | |

## Parked for the level above the chassis

Harry, 18 Nov: these records are for the chassis only, to inform the next level. A change the template or platform design later requires of the chassis is acceptable. The items below came up here and are not chassis decisions.

| Item | Why it is not chassis | What the chassis still needs |
|---|---|---|
| A gateway through which apps written by others publish events | It is a platform service | Nothing new |
| The permissions service and the identity service themselves | Platform services (issue OUT-5) | The `can()` client and the grant and revoke client (ADR 0008) |
| The service registry itself | A platform service | The registration client and the declarations export (ADR 0020) |
| Services that are important but optional, with their own releases (example: a knowledge graph) | A topology question for ADR 0003's level: what separates a core service, an optional service and an app | That an optional dependency being absent does not stop a service starting or being ready |
| What the floor means and who sets `scope` | Business logic | An optional `scope` attribute reserved in the envelope |
| The template's questions and switches, such as event sourcing on or off | The template is the next level | Each optional part is a separate chassis package |
| Which exception tracking service the platform runs, who is notified, and whether reports leave a deployment | Platform and privacy decisions | OpenTelemetry log records that any tracker can take (ADR 0024) |
| The audit service, how long it keeps records, who may read them, and whether they must be tamper-evident | Platform and compliance decisions | The actor on every event and the audit call (ADR 0025) |
| An enterprise with several tenants in one deployment | Later scope | The tenant id on every row and event (already in ADR 0007) |

The pattern map is a working note at `notes/pattern-map.md`. It is not authoritative and is not maintained. It was rerun on 19 Nov, with a second design review in `notes/design-review-2.md` (findings R1 to R10 and I1 to I20). R1 to R10 and I1 to I20 were ruled on 19 Nov and written into the records; that also answers the older findings X3, X5, X14, S2, S4 and S5.

## Master architecture lock-ins and their effect on the chassis

Harry, 19 Nov: three decisions for the whole platform, recorded in `docs/adr/` (a separate series from the chassis records). When the two disagree, the master record wins and the chassis record is reworked. Ten chassis records were flagged for rework on 19 Nov, with a line in each Status section. Their decision text is unchanged and still describes Kubernetes.

| Master record | Decision | Effect on the chassis records |
|---|---|---|
| 0001 | Microservice architecture | None. It is what chassis 0003 and 0004 assume |
| 0002 | Monorepo, for the platform services only (ruled 19 Nov) | None. The chassis and each application keep their own repositories, as chassis 0003 and 0019 say |
| 0003 | GitHub, GitHub Actions, Docker Compose | **Large.** Reverses chassis 0001 and reaches into 0006, 0010, 0011, 0012, 0014, 0015, 0016, 0019 and 0020. The table is in the master record |
| 0004 | Postgres, a database per service on one server | None in the decision; it is chassis 0010 (10.1, 10.3). How Postgres is run changes with 0003, and chassis 0010 is already flagged |
| 0005 | Node.js 26 and Fastify | None. It is chassis 0002 (Node 26) and chassis 0005 part 5.1 (Fastify 5, wrapped by the chassis) |
| 0006 | Kong as the API gateway (I advised a Fastify edge service; Harry chose Kong) | Moderate. Kong replaces Envoy Gateway in chassis 0006, which was already flagged. The `edge-auth` service, the token model and stripping headers at the edge all stand |
| 0007 | Apache Kafka for asynchronous events (I advised staying on NATS; Harry chose Kafka) | **Large.** Reverses chassis 0011 and reaches into 0012, 0020, 0023 and 0025. All five are flagged. The outbox, inbox and per-key parking are unaffected |
| 0008 | gRPC for high-throughput synchronous internal calls | Moderate, and an addition: no chassis record mentions gRPC. Chassis 0005, 0009 and 0016 assume HTTP with JSON. No chassis work until a call path is measured to need it. Not flagged in the records |
| 0009 | Sagas, every one coordinated by orchestration (confirmed 19 Nov) | Small, and simpler. Chassis 0013 allows choreography for sagas of up to three participants; that allowance and its test go. DBOS as the engine stands. Not flagged in the record |
| 0010 | Transactional outbox, published by Debezium | Moderate, and consistent with Kafka. The outbox, inbox and parking in chassis 0012 stand; its polling relay (12.3) is reversed. Chassis 0010, 0015, 0016 and 0020 need small changes. All five flags updated |
| 0011 | CQRS with read models for queries across services (a lookup by id may still be a direct call: confirmed 19 Nov) | Small. Chassis 0023 already provides the read model as a view, but makes API composition the default; this turns the emphasis round. Not flagged in the record |
| 0012 | Token validation at the gateway, with OAuth 2 and OpenID Connect | None in the decision; chassis 0006 already verifies once at the edge. Services still check the internal token (I-1, I-2, I-4). Kong calls edge-auth to validate and to issue the internal token (ruled 20 Nov); how the call and the token hand-over work in Kong is still to confirm |
| 0013 | Config from a YAML file, overrides from environment variables (non-secret only), secrets from files | Small. The file (K-1) and secrets as files (X-1, X-2) match chassis 0014. The deviation is that any non-secret setting may be overridden from the environment. Chassis 0014's flag updated |
| 0014 | Keycloak as the identity provider | None. It is chassis 0006 part 6.1, and chassis 0010 already gives it its own database |
| 0015 | No service registry: discovery by Compose name, declarations as generated files (replaces the 18 Nov ruling for a registry with self registration) | **Large for chassis 0020:** the registry service and self registration are withdrawn; its declarations document (20.1) stands as the file format. Simpler for 0008, 0011, 0012, 0018, 0022 and 0023, which read the generated files. Two 19 Nov rulings are replaced (the controller, the deployer's identity). Seven flags added or updated |
| 0016 | OpenTelemetry for observability | None. It is chassis 0015. One correction for the rework: the Fastify instrumentation should be `@fastify/otel`; the older package is deprecated. Where telemetry is stored is left to chassis 0015 |
| 0017 | Logging, exceptions and audit, carried through from the chassis records | None, by design. It restates chassis 0015, 0024 and 0025 and decides nothing new. It lists four details that later master records carry differently (Kafka, Compose, Kong, generated files) |
| 0018 | Metric monitoring, carried through from chassis 0015 | None in the design. Three metrics change: relay lag and fence age become Debezium connector lag and replication slot size; Kafka consumer lag is added; targets are rule files, not chart values. The alerting path is still undecided |
| 0019 | GrowthBook for feature flags (I advised flags in the config file; Harry chose GrowthBook) | An addition. No chassis record covers flags. Needs a small optional chassis piece that wraps the SDK. Brings its own container and MongoDB |
| 0020 | Circuit breaker on calls to other services (taken as: on by default) | Small. Chassis 0016 part 16.4 has the breaker in the outbound client but off by default. Nothing new is installed; the default changes. Chassis 0016's flag updated |
| 0021 | Tenancy, carried through from chassis 0007 | None, by design |
| 0022 | Authorization with OpenFGA, carried through from chassis 0008 as it stood on 19 Nov | None, by design. The write path is still under OUT-5 |
| 0023 | REST as the API style, with chassis 0009's conventions | None. It also corrects review finding S13: chassis 0009 part 9.7 does have a convention for work that finishes later |
| 0024 | React and Vite for the front end | An addition; no chassis record covers the front end. How the browser holds its session is open |
| 0025 | The event contract, carried through from chassis 0012, 0021, 0023 and 0025 | None, by design. JSON and no schema registry are kept. Kafka and Debezium change how the envelope travels and what publishes it; one point to confirm about Debezium headers |
| 0026 | Testing strategy: unit, integration against real dependencies, contract checks, the conformance suite, a few end-to-end journeys | None. It is chassis 0018, with Kafka in place of NATS and an end-to-end layer added for the front end |
| 0027 | Release and versioning: semantic versions, chassis as versioned packages, a platform release naming every service's version and image, images by content | None in what is versioned. Compose removes Helm, the GitOps tool and signature enforcement at start from chassis 0019, which is already flagged |
| 0028 | Health checks and graceful shutdown: keep the chassis routes, wire them to Compose and to Kong | Small, forced by Compose. Chassis 0016 parts 16.1 and 16.2 stand; one Compose health check and Kong's upstream checks replace three Kubernetes probes |
| 0029 | Alerting: Grafana, plus one check from outside the host | Fills a gap. Chassis 0015 left alerting undecided |

Harry confirmed Docker Compose on 19 Nov after I advised a lighter Kubernetes: this is a personal project, run-time install of other people's applications is out of scope for the first release, and Kubernetes can be redone later.

Today's rulings that assumed Kubernetes need another look: the registry controller and the deployer's identity (I11), and addresses by the Kubernetes naming convention (I19; Compose gives the same by service name).
