# Roadmap: Setpiece platform

## Milestones

- **v1.0 Walking skeleton** (complete, closed 19 Dec 2026; hand-off in `v1.0-HANDOFF.md`): Phases 1 to 7

## Overview

Milestone v1.0 is done when the walking skeleton runs on the target host `harry-msi-server` and passes the skeleton's checkpoint scenarios S1, S2, S5, S6 and S7 (`epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md`). S3 and S4 come after the skeleton.

The phases are derived from the 40 v1 requirements in `REQUIREMENTS.md` (Harry, 1 Dec 2026), not copied from the epic split. Design-checkpoint §6 "Build plan · walking skeleton" and the epic specs in `epics/<CODE>-…/notes/` are reference for dependency order, risk and how a requirement is checked. Where a phase boundary matches a §6 step, the phase says why.

**Shape: risk spike, then one thin end-to-end slice, then deepening.** Phase 1 retires the host and gateway risks before any chassis code is written, because ruling R-0's fallback (option B, a gateway such as Caddy with `forward_auth`) would change the generator and the edge in every later phase. Phase 2 is the thinnest vertical slice through every layer: chassis packages, a service built from the template, CI, the real `edge-auth`, Keycloak and Kong, with a person's token reaching `sample`. Phases 3 to 5 each deepen that same path by one capability (tenant data, events, permissions), checked end to end through Kong rather than built as separate layers. Phase 6 proves the failure behaviour and alerts over the finished stack, and Phase 7 proves release, deploy and upgrade on a fresh host.

**Linear:** project [Setpiece v1.0 · Walking skeleton](https://linear.app/outer-pale/project/setpiece-v10-walking-skeleton-f73a57f2f014) (P-OUT-22). Phase N's parent issue is OUT-193+N (OUT-194 to OUT-200), each blocked by the one before; each GSD plan becomes a sub-issue. The old epic projects E01 to E09 were deleted on 1 Dec 2026, so the Linear links in `epics/*/index.md` no longer resolve.

**Chassis work is in scope** (Harry, 1 Dec 2026): each phase plans the `Outer-Pale/chassis` capabilities it needs, named under "Chassis capabilities". Platform work in this repository is named under "Platform work".

**Where checks run:** the platform is code: from Phase 1, `scripts/up` brings the stack up on any Docker host, so success criteria are checked in an ephemeral environment (a GitHub Actions runner, or a Claude cloud session, which can run Docker) unless a criterion names the host (Harry, 7 Dec 2026). `harry-msi-server` is needed for host capacity (PLAT-02) and the real deploys; Phase 7's fresh-host deploy needs a second, clean host.

## Gates (go/no-go stops for Harry)

A gate sits where a phase retires a major risk. The pipeline parks at each one (`docs/process/overnight-project-instructions.md`, "Always park").

| Gate | After | Risk retired | What Harry decides |
|------|-------|--------------|--------------------|
| G0 | Before Phase 1 | Design rulings | Met: `node scripts/adr-check.mjs` passes and the 14 "Superseded by" blocks exist |
| G1 | Phase 1 | Host capacity; Kong 3.9 open source can do the edge (K-1, K-2; ruling R-0); the Debezium, Kafka and Keycloak-token assumptions (K-3 to K-5) | Go, or switch to R-0 option B. Stop rule (§6 step 1): if the host cannot carry the containers, or K-1 fails, stop and bring it to Harry. Does not block Phase 2, which runs in parallel (Harry, 1 Dec 2026) |
| G2 | Phase 2 | The chassis delivery model (packages, template, reusable workflow) and the identity chain work end to end | Go on building every later capability on this slice |
| G3 | Phase 4 | Transactional outbox through Debezium: no loss, no forgery, slot recovery | Go on events as the backbone for grants and audit |
| G4 | Phase 7 | Release, deploy, rollback and upgrade on a fresh host | Milestone close: S1, S2, S5, S6 (to the alert firing) and S7 pass |

**Who decided** (skeleton review 08-04, M34). On 8 Dec 2026 (11:50) Harry ruled that during the walking skeleton an agent decides gates G1 to G4, records the evidence and reasoning, and carries on; he tests and reviews at the release (first recorded in `phases/04-events-through-the-outbox/HARRY-ACTIONS.md`). Rulings on one-way names and waivers stay his. The decisions:

| Gate | Decision | By | Date | Record |
|------|----------|----|------|--------|
| G1 | Go (no switch to R-0 option B) | Agent | 15 Dec 2026 | Host run passed (07-16); Linear OUT-375 |
| G2 | Go | Agent | 8 Dec 2026 | Phase 2 (plan 02-25) |
| G3 | Go | Agent | 8 Dec 2026 | `phases/04-events-through-the-outbox/HARRY-ACTIONS.md`, "Gate G3" |
| G4 | Go | Agent | 11 Dec 2026, final 16 Dec 2026 | `phases/07-release-deploy-and-upgrade/07-SUMMARY.md`; Linear OUT-200 |

## Phases

- [ ] **Phase 1: The platform stack as code** - The full off-the-shelf stack comes up from code on any Docker host, checked in CI, and Kong 3.9 does the edge work; ends at gate G1
- [ ] **Phase 2: A person reaches a chassis service through the edge** - First chassis release, `sample` from the template, real `edge-auth` and generators; S1's identity half; ends at gate G2
- [ ] **Phase 3: Tenant-scoped data** - Database per service, row-level tenancy, versioned changes, idempotent creates, migrate containers
- [ ] **Phase 4: Events through the outbox** - Outbox, Debezium, inbox, sender checks, parking, schema revisions, slot recovery; S2's event half; ends at gate G3
- [ ] **Phase 5: Permissions** - OpenFGA checks, the `permissions` service, grants and revokes, the outbound client with its breaker; S1 and S2 complete
- [ ] **Phase 6: Failure behaviour and alerts** - S5's dependency failures behave as stated, traces and metrics in Grafana, alerts fire from rule files
- [ ] **Phase 7: Release, deploy and upgrade** - Signed release, fresh-host deploy, rollback, chassis upgrade, Keycloak restore; ends at gate G4

## Phase Details

### Phase 1: The platform stack as code
**Goal**: The platform's whole off-the-shelf stack is defined in this repository and comes up from a clean checkout with one command on any Docker host, safely isolated, and Kong 3.9 open source is proven to do the edge work the design relies on, before chassis code depends on it. Nothing is installed by hand: a GitHub Actions runner, a Claude cloud session and `harry-msi-server` all run the same files (Harry, 7 Dec 2026).
**Depends on**: Nothing (first phase). G0 met.
**Requirements**: PLAT-02, PLAT-04, PLAT-05, PLAT-06, IDN-03
**Why this boundary**: it matches §6 step 1 because the order is forced by risk: R-0 option B changes the gateway, the generator and the edge for every later phase. It differs from §6 step 1 in where the proof runs: an ephemeral environment built from code, checked in CI, rather than a host set up by hand (Harry, 7 Dec 2026). Only host capacity (PLAT-02) needs the real host.
**Chassis capabilities**: none. The stub `edge-auth` is plain Node in this repository.
**Platform work**: `compose.base.yaml` on the networks in design-checkpoint §4.12, every image pinned by digest; `scripts/secrets-init`; `scripts/up` and `scripts/down`, which need only Docker with Compose and work unchanged on a CI runner, a Claude cloud session and the host; `pg-init` for Keycloak and OpenFGA; `openfga-migrate`; Kafka format; a hand-written Keycloak realm; `kafka-init` with the §4.10 ACLs; Kong 3.9 with the `pre-function`/`post-function` Lua (R-0 option A); the stub `edge-auth`; a `stack` workflow that brings the stack up on a GitHub Actions runner and runs the K-1 to K-6 checks against it; how to start the Docker daemon in a cloud session, and the registry mirror it needs (Docker Hub rate-limits the shared proxy).
**Reference**: design-checkpoint §6 step 1, §4.12, §4.12b, ruling R-0; `epics/E03-prove-the-host/notes/spec.md` and `plan.md` (reference; their host setup steps are replaced by code).
**Success Criteria** (what must be TRUE):
  1. From a clean checkout, `scripts/up` brings every off-the-shelf container (Postgres, Kafka, Connect, Keycloak, OpenFGA, Kong, Collector, LGTM) to healthy in the `stack` workflow on a GitHub Actions runner and in a Claude cloud session; a second run changes nothing, and `scripts/down` removes every container, network and volume it made.
  2. In the `stack` workflow, a request through Kong has its identity headers stripped, is rate-limited by the real client address, and reaches the upstream carrying the header the stub `edge-auth` returned (K-1); stopping an upstream's health takes it out of service (K-2).
  3. In the `stack` workflow, every secret file exists before any container starts, has no trailing newline, and each container (including off-the-shelf products and a non-root container) can read its own mounted secrets and no other's.
  4. In the `stack` workflow, a stand-in container on `services` or `ops`, and Keycloak, cannot reach Connect's REST API (8083) or Kafka's admin listener (9093); no Collector can reach the Docker socket, container log files or `./secrets`, or holds an added capability; every image is pinned by digest (K-6).
  5. In the `stack` workflow, the risk probes pass before any chassis code depends on them (Harry, 1 Dec 2026): a hand-made outbox table, publication and connector deliver a row to Kafka with every `ce_*` header and the stamped `ce_source`, and a row naming another service's topic is dropped (K-3); a Keycloak token from the hand-written realm carries `typ: at+jwt`, the edge client in `aud`, `client_id` and `tenant_id` (K-4); `@platformatic/kafka` on Node 26 reads as a read-only principal that cannot produce (K-5).
  6. On `harry-msi-server`, the same `scripts/up` brings the stack to healthy and `docker stats` output with memory per container is recorded in the phase folder (PLAT-02). This is the phase's only host step.
**Gate**: **G1 (go or no-go for Harry)**, on the `stack` workflow's evidence and the host's `docker stats`. Stop rule applies. If K-1 fails, Harry chooses R-0 option B.
**Plans**: TBD

### Phase 2: A person reaches a chassis service through the edge
**Goal**: A person holding a Keycloak access token can call `sample`, a service built from the chassis template, through Kong, and every bad identity is refused. This is the first thin slice through every layer of the platform.
**Depends on**: Nothing that blocks it. Runs in parallel with Phase 1; gate G1 does not block Phase 2 development (Harry, 1 Dec 2026). If K-1 fails and Harry chooses R-0 option B, Phase 2's edge and generator are reworked.
**Requirements**: SVC-01, SVC-02, SVC-03, SVC-04, IDN-01, IDN-02, IDN-04, PLAT-03
**Why this boundary**: it does not match §6, which splits this work over steps 2 to 5. It is one phase because none of steps 2 to 4 gives Harry an end-to-end outcome on its own; together they prove S1's identity half, the first point where the chassis model and the edge are shown to work as one.
**Chassis capabilities**: the chassis repository's shared configs, reusable workflow and distroless base image; packages published to GitHub Packages with Actions read access for this repository; `chassis-core` (config with validated overrides and `config describe`, fixed-field logs, telemetry, `/livez` and `/readyz`, drain, `declarations export`); `chassis-http` (Problem responses, time budget and 504, internal-token verification); `chassis-testing` (token minter, conformance identity checks); template v1 and v2.
**Platform work**: the Setpiece pnpm workspace and CI on the reusable workflow; `sample` generated from the template; the real, stateless `edge-auth`; `deploy/tenants.yaml`, generated `keycloak/realm.json` and `keycloak-init`; `pnpm platform:generate` for `kong.yaml`, `compose.services.yaml` and the route part of `edge-auth/clients.json`; `scripts/build-local`; the stub `edge-auth` removed.
**Reference**: design-checkpoint §6 steps 2 to 5; scenario S1; `epics/E04-chassis-packages-and-the-first-service/notes/spec.md` (open questions Q-1 to Q-8) and `plan.md`; `epics/E05-sign-in-through-the-edge/` (no spec yet).
**Success Criteria** (what must be TRUE):
  1. Setpiece CI installs the chassis packages from GitHub Packages with `GITHUB_TOKEN` and runs `sample`'s checks and conformance suite; `pnpm platform:generate` produces the generated platform files from declarations, and CI fails when committed output is stale.
  2. `sample`, created from the template, runs on Node 26 in the distroless image on the host: healthy by its exec-form health check, its telemetry reaches the Collector, and SIGTERM drains it within 20 s.
  3. Started with a bad config, `sample` stops and lists every error; `config describe` shows its settings with secrets hidden; its logs arrive in the store with the fixed fields intact, and a thrown error gives one exception record and a 500 Problem with no detail.
  4. A person's Keycloak access token sent to Kong reaches `sample` as a 60 s internal token addressed to `sample`.
  5. Forged identity headers, an ID token, a wrong `aud`, HS256, and an unknown or reserved tenant are all refused, and a request whose time budget is spent gets 504 without an onward call.
**Gate**: **G2 (go or no-go for Harry).**
**Plans**: 31 plans (18 waves; chassis and Setpiece tracks in parallel; plan numbers are not wave order; Harry's only stops are the D-13 grant in wave 15, host availability in wave 16 and gate G2 in wave 17; the phase ships as one Setpiece PR in wave 18)

Plans:
**Wave 1**
- [ ] 02-01-PLAN.md — (wave 1) Chassis repo scaffold with one package checked in CI
- [ ] 02-02-PLAN.md — (wave 1) The platform generator, from tenant list to Keycloak realm
- [ ] 02-29-PLAN.md — (wave 1) Setpiece repository hygiene: Renovate, Scorecard, .dockerignore and repo checks

**Wave 2** *(blocked on Wave 1 completion)*
- [ ] 02-04-PLAN.md — (wave 2) Declarations schema v1 and the chassis config loader
- [ ] 02-26-PLAN.md — (wave 2) The other seven chassis packages, published at 0.1.0 with provenance
- [ ] 02-27-PLAN.md — (wave 2) The test realm and the tenant and realm test tables

**Wave 3** *(blocked on Wave 2 completion)*
- [ ] 02-03-PLAN.md — (wave 3) Reusable release workflow and the distroless base image
- [ ] 02-05-PLAN.md — (wave 3) Realm import proven in CI with the token shape
- [ ] 02-06-PLAN.md — (wave 3) Chassis logs, exception reports and telemetry
- [ ] 02-07-PLAN.md — (wave 3) Kong config and edge-auth route table generated from declarations

**Wave 4** *(blocked on Wave 3 completion)*
- [ ] 02-09-PLAN.md — (wave 4) Service lifecycle, drain, defineService and declarations export
- [ ] 02-28-PLAN.md — (wave 4) Safe route strings, Keycloak's routes and the Kong/clients consistency test

**Wave 5** *(blocked on Wave 4 completion)*
- [ ] 02-08-PLAN.md — (wave 5) Compose service entries generated from declarations
- [ ] 02-10-PLAN.md — (wave 5) Fastify preset with health routes and a real-route drain

**Wave 6** *(blocked on Wave 5 completion)*
- [ ] 02-11-PLAN.md — (wave 6) Problem Details and one report per handler failure

**Wave 7** *(blocked on Wave 6 completion)*
- [ ] 02-12-PLAN.md — (wave 7) Internal-token verification and the test token minter

**Wave 8** *(blocked on Wave 7 completion)*
- [ ] 02-13-PLAN.md — (wave 8) Request deadline and signed pagination

**Wave 9** *(blocked on Wave 8 completion)*
- [ ] 02-14-PLAN.md — (wave 9) OpenAPI gates and the conformance suite, chassis 0.1.2

**Wave 10** *(blocked on Wave 9 completion)*
- [ ] 02-15-PLAN.md — (wave 10) Service template v1 and v2
- [ ] 02-16-PLAN.md — (wave 10) The none-internal route kind and Keycloak-like test tokens, chassis 0.1.3

**Wave 11** *(blocked on Wave 10 completion)*
- [ ] 02-17-PLAN.md — (wave 11) sample generated from the template, with its contract and conformance suite

**Wave 12** *(blocked on Wave 11 completion)*
- [ ] 02-18-PLAN.md — (wave 12) edge-auth's token exchange, as a pure function

**Wave 13** *(blocked on Wave 12 completion)*
- [ ] 02-19-PLAN.md — (wave 13) edge-auth's HTTP routes, JWKS, keys and issue log

**Wave 14** *(blocked on Wave 13 completion)*
- [ ] 02-21-PLAN.md — (wave 14) Reconcile with Phase 1's base stack: keycloak-init in, stub edge-auth out
- [ ] 02-23-PLAN.md — (wave 14) The host edge check script
- [ ] 02-30-PLAN.md — (wave 14) edge-auth to sample, two processes, no Kong

**Wave 15** *(blocked on Wave 14 completion)*
- [ ] 02-20-PLAN.md — (wave 15) Setpiece CI installs the chassis with GITHUB_TOKEN and runs each service's suite
- [ ] 02-22-PLAN.md — (wave 15) Local image builds, the dev overlay rule, and Phase 1's spike routes kept

**Wave 16** *(blocked on Wave 15 completion)*
- [ ] 02-24-PLAN.md — (wave 16) Host run: sample on harry-msi-server

**Wave 17** *(blocked on Wave 16 completion)*
- [ ] 02-25-PLAN.md — (wave 17) Host run: S1's identity half through Kong, and gate G2

**Wave 18** *(blocked on Wave 17 completion)*
- [ ] 02-31-PLAN.md — (wave 18) Ship Phase 2: propose the CLAUDE.md change and open the one PR

### Phase 3: Tenant-scoped data
**Goal**: `sample` keeps its data in its own database, every request sees only its own tenant's rows, and changes are versioned and safe to retry.
**Depends on**: Phase 2
**Requirements**: DATA-01, DATA-02, DATA-03, DATA-04, DATA-05
**Why this boundary**: it matches §6 step 6. The order is forced: the outbox in Phase 4 is a table in a service's own database, written in the same transaction as the change, so data and tenancy must exist first.
**Chassis capabilities**: `chassis-db` (tenant-scoped transactions with row-level security), the no-raw-db lint, `chassis migrate` with two migration tracks, `/readyz` migration checks, `trx.change` with versions, `chassis-http` ETag and `If-Match`, idempotency keys, the route declaration check, `conformance()` tenancy checks, template v3 (a migration and an aggregate).
**Platform work**: `pg-init-services`, generated Postgres init SQL and `pg_hba` allowlist, migrate containers in the generated Compose file, hash labels, `sample` on template v3, K-6 repeated from a real migrate container.
**Reference**: design-checkpoint §6 step 6, §4.5; scenarios S1, S2, S7; `epics/E06-data-and-tenancy/notes/spec.md` and `plan.md`.
**Success Criteria** (what must be TRUE):
  1. `sample` has its own database and roles; its role cannot connect to any other service's database, and tenancy conformance passes.
  2. Through Kong, a person reading another tenant's `sample` row gets 404.
  3. A read returns an `ETag`; a change at a stale version gets 412 and a change without `If-Match` gets 428.
  4. A retried create with the same `Idempotency-Key` replays the stored response; a running twin gets 409 and a changed body gets 422.
  5. `sample`'s migrations run in their own container before it starts, and `sample` reports not ready while either migration track is behind.
**Plans**: 22 plans (11 waves; chassis and Setpiece tracks in parallel until the 0.1.4 release in wave 7; Harry's only stop is host availability in wave 10; the phase ships as one Setpiece PR in wave 11)

Plans:
**Wave 1**
- [ ] 03-01-PLAN.md — (wave 1) chassis-db foundation: pool, db.tx with the tenant, and a Postgres 18 test fixture
- [ ] 03-02-PLAN.md — (wave 1) Declarations gain the database field, and create or change routes must declare idempotency
- [ ] 03-03-PLAN.md — (wave 1) Lint: no raw database path outside chassis-db
- [ ] 03-04-PLAN.md — (wave 1) SCRAM verifiers and the database secrets for each service

**Wave 2** *(blocked on Wave 1 completion)*
- [ ] 03-05-PLAN.md — (wave 2) chassis migrate: two tracks, revokes, ahead, behind and diverged
- [ ] 03-06-PLAN.md — (wave 2) ETag and If-Match in chassis-http, with the published precondition Problem codes
- [ ] 03-07-PLAN.md — (wave 2) The generator writes the Postgres init SQL and the pg_hba allowlist, and checks the pool sum

**Wave 3** *(blocked on Wave 2 completion)*
- [ ] 03-08-PLAN.md — (wave 3) trx.change: one-statement version check, delete as a change, one aggregate per transaction, afterCommit
- [ ] 03-09-PLAN.md — (wave 3) Migration file gates: squawk on the four rules, released files immutable, additive-only
- [ ] 03-10-PLAN.md — (wave 3) pg-init-services proven on Postgres 18: idempotent, SCRAM only, roles fenced to their own database
- [ ] 03-11-PLAN.md — (wave 3) Compose entries for pg-init-services and a migrate container per database service

**Wave 4** *(blocked on Wave 3 completion)*
- [ ] 03-12-PLAN.md — (wave 4) Idempotency, part 1: key scope, short read, replay with headers, 422 and 400
- [ ] 03-13-PLAN.md — (wave 4) Reconcile with Phase 1's base stack: database secrets, connection caps and hash labels
- [ ] 03-14-PLAN.md — (wave 4) The host check scripts: data-check and k6-check

**Wave 5** *(blocked on Wave 4 completion)*
- [ ] 03-15-PLAN.md — (wave 5) Idempotency, part 2: running twin 409, the 23505 replay, rollback frees the key, afterCommit order
- [ ] 03-16-PLAN.md — (wave 5) conformance() grows the tenancy, ETag and route-declaration checks

**Wave 6** *(blocked on Wave 5 completion)*
- [ ] 03-17-PLAN.md — (wave 6) Readiness tracks the database and both migration tracks

**Wave 7** *(blocked on Wave 6 completion)*
- [ ] 03-18-PLAN.md — (wave 7) Release chassis 0.1.4 with the Phase 3 packages

**Wave 8** *(blocked on Wave 7 completion)*
- [ ] 03-19-PLAN.md — (wave 8) Service template v3: a migration, an aggregate, and the database checks in template CI

**Wave 9** *(blocked on Wave 8 completion)*
- [ ] 03-20-PLAN.md — (wave 9) sample on template v3 and chassis 0.1.4, with its database in the generated platform files

**Wave 10** *(blocked on Wave 9 completion)*
- [ ] 03-21-PLAN.md — (wave 10) Host run: tenant data on harry-msi-server, and the Phase 3 exit evidence

**Wave 11** *(blocked on Wave 10 completion)*
- [ ] 03-22-PLAN.md — (wave 11) Ship Phase 3: jit:run and the one PR for OUT-196

### Phase 4: Events through the outbox
**Goal**: `sample` publishes an event only when its transaction commits, consumers handle duplicates, forgeries and poison messages without loss, and a lost replication slot can be recovered.
**Depends on**: Phase 3
**Requirements**: EVT-01, EVT-02, EVT-03, EVT-04, EVT-05
**Why this boundary**: it matches §6 step 7. Events are the second major risk (Debezium, Connect and the slot), and Phase 5's grant-through-outbox needs them, so they come before permissions and carry a gate.
**Chassis capabilities**: `chassis-events` (outbox writer, inbox with duplicate suppression, consumer sender check, parking and in-order redrive, `outsideTransaction` mode), declaration event fields, schema revision files and the CI check on committed revisions, AsyncAPI export, template v4 (an event and a test-only failing handler).
**Platform work**: the platform init image; generated `platform/index.json`; generators for `kafka/init.sh`, `connect/*.json` and the connector containers; the connector's sender stamp and topic filter; the heartbeat; the schema publish job; the platform chain test; the slot recovery runbook and its test-only Compose override.
**Reference**: design-checkpoint §6 step 7, §4.2, §4.3, §4.10; scenarios S2, S5; `epics/E07-events-and-the-outbox/notes/spec.md` (open questions OQ-1 to OQ-3, decision log D-005 to D-007) and `plan.md`.
**Success Criteria** (what must be TRUE):
  1. A rolled-back change publishes nothing; a committed change's event arrives with every `ce_*` header; a duplicate delivery has no second effect.
  2. An outbox row naming another service's topic is dropped by the connector, the connector stamps the sender, and a consumer drops a forged record whose sender, topic or type does not match, logging its stable event code.
  3. A message that keeps failing is parked while other keys keep flowing, and parked messages redrive in order with none lost.
  4. Editing a committed schema revision fails CI.
  5. A quiet database's slot keeps moving, and a slot invalidated on purpose is recovered by the runbook with no event lost.
**Gate**: **G3 (go or no-go for Harry).**
**Plans**: 37 plans (23 waves; chassis and Setpiece tracks in parallel until the 0.1.6 release in wave 12; plan numbers are not wave order (04-32 to 04-37 were split out of earlier plans); Harry's stops are Pages, D-13, D-19, D-24 and gate G3 in wave 22; wave 21 runs the chain on Phase 1's stack in Actions (Harry, 7 Dec 2026); the phase ships as one Setpiece PR in wave 23; Linear sub-issues: plan 04-NN is OUT-(253+NN), OUT-254 to OUT-290)

Plans:
**Wave 1**
- [ ] 04-01-PLAN.md — (wave 1) The chassis event tables: 0002_events.sql, a logical-decoding test Postgres, and the schema snapshot
- [ ] 04-02-PLAN.md — (wave 1) Declarations gain the events field, and chassis-core reads platform/index.json
- [ ] 04-03-PLAN.md — (wave 1) The Kafka client in chassis-events only: legitimacy check, exact pin, package wiring and the import ban
- [ ] 04-04-PLAN.md — (wave 1) The platform init image: the connector script, its stub-Connect tests, and a signed, digest-pinned build

**Wave 2** *(blocked on Wave 1 completion)*
- [ ] 04-05-PLAN.md — (wave 2) The chassis-db extension seam: extensions on db.tx, trx.create, per-transaction results, advanceVersion, db.session and the data-migration helper
- [ ] 04-06-PLAN.md — (wave 2) The envelope, event identities and headers in chassis-events
- [ ] 04-07-PLAN.md — (wave 2) The declarations export writes schema revision files and asyncapi.yaml
- [ ] 04-08-PLAN.md — (wave 2) schemaGates: edited revisions and breaking revisions fail against git
- [ ] 04-09-PLAN.md — (wave 2) The generator writes connect/<svc>.json, with the cmd alternative only for declared targets

**Wave 3** *(blocked on Wave 2 completion)*
- [ ] 04-10-PLAN.md — (wave 3) events(...) and trx.publish with every write-time check, A-6 at commit, and the outbox assertion helper
- [ ] 04-11-PLAN.md — (wave 3) The reusable Pages job and the schema contract steps in release.yml
- [ ] 04-12-PLAN.md — (wave 3) The generator writes kafka/init.sh, and the Kafka secrets reach kafka-init and Connect
- [ ] 04-17-PLAN.md — (wave 3) The slot recovery runbook: script, tests with a fake Compose, documentation, and the test-only override

**Wave 4** *(blocked on Wave 3 completion)*
- [ ] 04-14-PLAN.md — (wave 4) The generator writes the <svc>-connector containers, platform/index.json and the service's Kafka secret
- [ ] 04-32-PLAN.md — (wave 4) trx.audit, trx.command and the discard audit type

**Wave 5** *(blocked on Wave 4 completion)*
- [ ] 04-13-PLAN.md — (wave 5) Consumer, part 1: a Kafka test container, the serial loop, the delivery count, the inbox, and the offset after commit

**Wave 6** *(blocked on Wave 5 completion)*
- [ ] 04-15-PLAN.md — (wave 6) Consumer, part 2: the sender, type and schema checks, unknown types, handlers by topic and type, and the event codes
- [ ] 04-16-PLAN.md — (wave 6) conformance() grows the event checks, each proven red on a broken fixture

**Wave 7** *(blocked on Wave 6 completion)*
- [ ] 04-18-PLAN.md — (wave 7) Consumer, part 3: parking per key, the third-delivery rule, and the parking-failure hold

**Wave 8** *(blocked on Wave 7 completion)*
- [ ] 04-34-PLAN.md — (wave 8) Consumer, part 3b: retries on a schedule, the exhaustion report, the parked gauge and the start-up retry

**Wave 9** *(blocked on Wave 8 completion)*
- [ ] 04-19-PLAN.md — (wave 9) Consumer, part 4: the redrive CLI and discard with its audit record

**Wave 10** *(blocked on Wave 9 completion)*
- [ ] 04-33-PLAN.md — (wave 10) Consumer, part 4b: outsideTransaction mode with its session lock and commit()

**Wave 11** *(blocked on Wave 10 completion)*
- [ ] 04-20-PLAN.md — (wave 11) Consumer, part 5: startEvents wiring, Kafka reported but not failing /readyz, drain, and the trace across Kafka

**Wave 12** *(blocked on Wave 11 completion)*
- [ ] 04-21-PLAN.md — (wave 12) Release chassis 0.1.6 with the Phase 4 packages

**Wave 13** *(blocked on Wave 12 completion)*
- [ ] 04-22-PLAN.md — (wave 13) Service template v4, part 1: an event per change and the events wiring, with outbox tests

**Wave 14** *(blocked on Wave 13 completion)*
- [ ] 04-35-PLAN.md — (wave 14) Service template v4, part 2: committed schemas and AsyncAPI, the revision gate, and the events conformance checks

**Wave 15** *(blocked on Wave 14 completion)*
- [ ] 04-23-PLAN.md — (wave 15) sample on template v4 and chassis 0.1.6, with its contracts and the generated platform files

**Wave 16** *(blocked on Wave 15 completion)*
- [ ] 04-24-PLAN.md — (wave 16) sample subscribes to its own events, with test-only fault switches off by default

**Wave 17** *(blocked on Wave 16 completion)*
- [ ] 04-25-PLAN.md — (wave 17) The command-subscriber fixture sample-sink

**Wave 18** *(blocked on Wave 17 completion)*
- [ ] 04-27-PLAN.md — (wave 18) Setpiece publishes its schemas through the chassis Pages job, pinned by SHA
- [ ] 04-36-PLAN.md — (wave 18) sample sends the fixture command to sample-sink, and the three kinds go through one outbox

**Wave 19** *(blocked on Wave 18 completion)*
- [ ] 04-26-PLAN.md — (wave 19) The CI chain job: the generated connector against real Postgres, Kafka and Connect, clause by clause

**Wave 20** *(blocked on Wave 19 completion)*
- [ ] 04-28-PLAN.md — (wave 20) The host chain tests for every consumer-side clause, and scripts/chain-check
- [ ] 04-37-PLAN.md — (wave 20) The CI chain job, part 2: the unique index, principals, kafka-init, the heartbeat and the slot recovery runbook

**Wave 21** *(blocked on Wave 20 completion)*
- [ ] 04-29-PLAN.md — (wave 21) Stack run: the chain on Phase 1's stack in GitHub Actions, and the Phase 4 exit evidence

**Wave 22** *(blocked on Wave 21 completion)*
- [ ] 04-30-PLAN.md — (wave 22) Gate G3: Harry's list completed, and his go or no-go on events as the backbone

**Wave 23** *(blocked on Wave 22 completion)*
- [ ] 04-31-PLAN.md — (wave 23) Ship Phase 4: jit:run, the CLAUDE.md proposal, and the one PR for OUT-197

### Phase 5: Permissions
**Goal**: Every permission check goes through OpenFGA, the creator of an example owns it, grants and revokes stay correct across failures, and calls to other services go through a breaker. S1 and S2 are complete.
**Depends on**: Phase 4 (grants arrive through the outbox). AUTHZ-05 also needs OUT-5 or a waiver (see below).
**Requirements**: AUTHZ-01, AUTHZ-02, AUTHZ-03, AUTHZ-04, AUTHZ-05, RES-04
**Why this boundary**: it matches §6 step 8, because the outbound client (and its breaker) arrives with the first service-to-service call, which is `sample` calling `permissions`. RES-04 sits here for that reason, not in Phase 6.
**Chassis capabilities**: `chassis-authz` (`can()`, refusal audit records), the outbound client (undici and cockatiel: breaker on by default, bulkhead, retries), service-context tokens, `acceptsOnBehalfOf`, the lint rule that only `permissions` writes relationships, template v5 (the model).
**Platform work**: the `permissions` service and its write path; the base model and `fga-init`; the generated `fga/fga.mod`; service tokens from `edge-auth` and the `calls` part of `clients.json`; `sample` on template v5.
**Reference**: design-checkpoint §6 step 8, §4.5b, ruling R-16, finding S-1; scenarios S1, S2; `epics/E08-permissions/notes/spec.md` and `plan.md`.
**Blocked item**: waived by Harry on 7 Dec 2026, so plans 05-34 to 05-37 are canceled (dated note on ADR 0022). Before that: AUTHZ-05 (the §4.5b race gate) is blocked until OUT-5 accepts §4.5b or Harry waives it (decision log D-003). OUT-5 is archived in Linear, so a waiver may be the only route; Harry decides before this phase closes. The other five requirements do not wait on it.
**Success Criteria** (what must be TRUE):
  1. A refused check answers 403 and writes one audit record per actor, action and object per minute, and a cross-tenant check is denied.
  2. Creating an example makes its creator the owner, and when the direct grant call fails the grant still arrives through the outbox.
  3. A revoke is sent before its change, a failed revoke fails the request, a retried revoke is identical, and a revoke with a forged `If-Match` gets 412 and stores nothing.
  4. A relationship write outside `permissions` fails lint, and `permissions` refuses a grant on a type the caller does not own.
  5. `sample`'s calls to `permissions` go through a breaker that is on by default with stated starting thresholds (finding S-1: opens at 50% failures over at least 20 calls in 10 s, stays open 5 s); and, once OUT-5 or a waiver allows, racing grants and revokes never leave a revoke undone.
**Plans**: 37 plans (23 waves; chassis and Setpiece tracks in parallel until the 0.1.7 release in wave 8; wave 17 runs authz-check on Phase 1's stack in Actions (re-planned 8 Dec 2026); Harry's stop is the D-11, D-17 and D-30 confirmations in wave 18 (AUTHZ-05 waived 7 Dec 2026); the phase ships as one draft Setpiece PR in wave 19; plans 05-34 to 05-37 are canceled (AUTHZ-05 waived); the Setpiece `services` and `authz` proofs stay pending while Phase 2's D-13 grant is missing; Linear sub-issues: plan 05-NN is OUT-(290+NN), OUT-291 to OUT-327)

Plans:
**Wave 1**
- [ ] 05-01-PLAN.md — (wave 1) outsideTransaction records retry and redrive like any other (closing Phase 4's OUTSIDE_NOT_RETRIABLE gap)
- [ ] 05-02-PLAN.md — (wave 1) Declarations gain calls, the authz block and acceptsOnBehalfOf; defineService merges an authz registration
- [ ] 05-03-PLAN.md — (wave 1) chassis-testing gains an OpenFGA container and a fake OpenFGA
- [ ] 05-04-PLAN.md — (wave 1) Lint: no OpenFGA SDK, no relationship writes outside permissions, no role checks
- [ ] 05-18-PLAN.md — (wave 1) fga-init in the platform init image, with the fga CLI, and Harry's list seeded

**Wave 2** *(blocked on Wave 1 completion)*
- [ ] 05-05-PLAN.md — (wave 2) chassis-events entries accept a typed database, so the forEvents cast can go
- [ ] 05-06-PLAN.md — (wave 2) The outbound client, part 1: one pool and one S-1 breaker per target
- [ ] 05-07-PLAN.md — (wave 2) chassis-http enforces the declared caller kind and reads onBehalfOf on permissions' routes only
- [ ] 05-19-PLAN.md — (wave 2) The calls part of clients.json, the vendored schema, and the acceptsOnBehalfOf refusal

**Wave 3** *(blocked on Wave 2 completion)*
- [ ] 05-08-PLAN.md — (wave 3) The outbound client, part 2: settings with fixed target keys, retries with a 10% budget, bulkhead, timeouts, and the service-token source
- [ ] 05-09-PLAN.md — (wave 3) The actor on a call made for a person, and refusals that are final in message handlers
- [ ] 05-20-PLAN.md — (wave 3) edge-auth mints service-context tokens, and secrets-init gets a client secret per service
- [ ] 05-21-PLAN.md — (wave 3) The generator writes fga/fga.mod and fga/model.json, and the base module lands in fga/

**Wave 4** *(blocked on Wave 3 completion)*
- [ ] 05-10-PLAN.md — (wave 4) chassis-authz, part 1: can, allowed and which over plain HTTP, fail closed
- [ ] 05-22-PLAN.md — (wave 4) ownedTypes and the permissions sender cross-check in platform/index.json, and the Compose mounts for authz
- [ ] 05-23-PLAN.md — (wave 4) In CI, fga-init runs twice against a real OpenFGA and the real fga CLI composes the generated model

**Wave 5** *(blocked on Wave 4 completion)*
- [ ] 05-11-PLAN.md — (wave 5) chassis-authz, part 2: the refusal audit, once per actor, action and object per minute

**Wave 6** *(blocked on Wave 5 completion)*
- [ ] 05-12-PLAN.md — (wave 6) conformance() grows the authz checks the chassis can prove alone
- [ ] 05-13-PLAN.md — (wave 6) chassis-authz, part 3: trx.grant writes the grant command and makes the direct call after commit

**Wave 7** *(blocked on Wave 6 completion)*
- [ ] 05-14-PLAN.md — (wave 7) chassis-authz, part 4: the revoke before the change, and the write entry point for permissions

**Wave 8** *(blocked on Wave 7 completion)*
- [ ] 05-15-PLAN.md — (wave 8) Release chassis 0.1.7 with the Phase 5 packages

**Wave 9** *(blocked on Wave 8 completion)*
- [ ] 05-16-PLAN.md — (wave 9) Service template v5, part 1: authz registration, the owner grant on create, the check on read, and no forEvents cast

**Wave 10** *(blocked on Wave 9 completion)*
- [ ] 05-17-PLAN.md — (wave 10) Service template v5, part 2: the model test, share and unshare, and the authz conformance checks

**Wave 11** *(blocked on Wave 10 completion)*
- [ ] 05-24-PLAN.md — (wave 11) The permissions service from template v5: its database, its events, its contract and the D-16 check

**Wave 12** *(blocked on Wave 11 completion)*
- [ ] 05-25-PLAN.md — (wave 12) permissions' write path: the direct routes, the ownership refusal, the versioned store and the apply after commit
- [ ] 05-26-PLAN.md — (wave 12) sample on template v5 and chassis 0.1.7, sample-sink on 0.1.7, and the generated platform files

**Wave 13** *(blocked on Wave 12 completion)*
- [ ] 05-27-PLAN.md — (wave 13) permissions' cmd.permissions subscriber: the outbox path of the grant

**Wave 14** *(blocked on Wave 13 completion)*
- [ ] 05-28-PLAN.md — (wave 14) The CI authz job, part 1: the creator owns, a lost grant arrives through the outbox, cross-tenant is denied, refusals are audited once a minute

**Wave 15** *(blocked on Wave 14 completion)*
- [ ] 05-29-PLAN.md — (wave 15) The CI authz job, part 2: revokes, OpenFGA down, the breaker, and a foreign type

**Wave 16** *(blocked on Wave 15 completion)*
- [ ] 05-30-PLAN.md — (wave 16) The host check script for Phase 5, linted in CI

**Wave 17** *(blocked on Wave 16 completion)*
- [ ] 05-31-PLAN.md — (wave 17) Stack run: S1 and S2 through Kong on Phase 1's stack in GitHub Actions, and the Phase 5 exit evidence

**Wave 18** *(blocked on Wave 17 completion)*
- [ ] 05-32-PLAN.md — (wave 18) Harry's list completed, his AUTHZ-05 ruling, and his confirmation of the one-way names

**Wave 19** *(blocked on Wave 18 completion)*
- [ ] 05-33-PLAN.md — (wave 19) Ship Phase 5: jit:run, the CLAUDE.md proposal, and the one draft PR for OUT-198

**Wave 20** *(blocked on Wave 19 completion)*
- [ ] 05-34-PLAN.md — (wave 20) [BLOCKED on AUTHZ-05] chassis-db: db.tx on a session connection, and commit with an audit on the given connection

**Wave 21** *(blocked on Wave 20 completion)*
- [ ] 05-35-PLAN.md — (wave 21) [BLOCKED on AUTHZ-05] Release chassis 0.1.8 with the session seam

**Wave 22** *(blocked on Wave 21 completion)*
- [ ] 05-36-PLAN.md — (wave 22) [BLOCKED on AUTHZ-05] The §4.5b lock in permissions: lock pool, store on the lock connection, converge, lock check

**Wave 23** *(blocked on Wave 22 completion)*
- [ ] 05-37-PLAN.md — (wave 23) [BLOCKED on AUTHZ-05] The §4.5b gate in the CI authz job

### Phase 6: Failure behaviour and alerts
**Goal**: When a dependency fails while services run, the platform behaves as S5 states, and Harry can see it: traces and per-service metrics in Grafana, and alerts firing from committed rule files.
**Depends on**: Phase 5 (every dependency in S5 exists only once permissions are in)
**Requirements**: RES-01, RES-02, RES-03, OPS-01, OPS-02
**Why this boundary**: it does not match §6, which folds S5 and S6 into step 9 with release work. Failure behaviour and its alerts are one verifiable outcome (each S5 failure is what an alert reports), and they are checkable on `harry-msi-server` without the fresh host Phase 7 needs.
**Chassis capabilities**: per-service metrics and trace propagation across HTTP and Kafka (`chassis-core`, `chassis-events`); readiness that tracks Postgres; fail-closed `can()` with `retryable: true`.
**Platform work**: Grafana alert rules as files for consumer lag, slot lag and an open breaker; the Collector's slot query; a failure drill script that stops each dependency in turn.
**Reference**: scenario S5, S6 step 5; design-checkpoint §6 step 9; ADRs 0016, 0018, 0020, 0028, 0029; `epics/E09-release-deploy-and-conformance/notes/spec.md`.
**Success Criteria** (what must be TRUE):
  1. With Kafka or Debezium stopped, writes still commit; when it returns, every event arrives and consumers resume from their offsets.
  2. With Postgres stopped, every service reports not ready and Kong answers 503; when Postgres returns, services recover without a restart.
  3. With OpenFGA stopped, checks fail closed with 503; with `edge-auth` stopped, Kong answers 503; with Keycloak stopped, tokens already issued still verify.
  4. One trace follows a request from Kong through `sample` and across Kafka to its consumer, and per-service metrics show in Grafana.
  5. Alert rules are committed files, and Grafana fires for consumer lag, slot lag and an open breaker during the drill (delivery to a person is v2, OPS-03).
**Plans**: TBD

### Phase 7: Release, deploy and upgrade
**Goal**: Harry can cut a signed release, deploy it to a fresh host with one command, roll it back, restore Keycloak without losing people, and take a chassis upgrade across services with CI green. The whole platform comes up cleanly from a checkout.
**Depends on**: Phase 6
**Requirements**: REL-01, REL-02, REL-03, REL-04, REL-05, PLAT-01
**Why this boundary**: it is the S6 upgrade path and S7 on a fresh host, the milestone's closing proof. PLAT-01 sits here because "the whole platform" only exists once every service is in.
**Chassis capabilities**: image signing in the reusable workflow; the chassis 0.2.0 release with one package change and one template change; the conformance suite with broken fixtures (C0008's "a service's own credential cannot write" recorded as known failing under R-8).
**Platform work**: the release workflow; `scripts/deploy` (signature and generated-file checks); the rollback test; the Renovate setup and the `copier update` script; the Keycloak `pg_restore` check.
**Reference**: design-checkpoint §6 step 9, ruling R-15; scenarios S6, S7; `epics/E09-release-deploy-and-conformance/notes/spec.md` (open question Q-5; no plan yet).
**Success Criteria** (what must be TRUE):
  1. On `harry-msi-server`, `scripts/up` from a clean checkout brings the whole platform to healthy, and a second run changes nothing.
  2. A tagged release builds signed images, and `scripts/deploy` refuses an unsigned image and a changed generated file.
  3. `scripts/deploy` on a fresh host gives a running platform that passes S1 and S2, and deploying the previous release after a migration leaves it healthy.
  4. Chassis 0.2.0 reaches every service through one Renovate PR plus `copier update`, with CI green.
  5. Keycloak restored with `pg_restore` keeps every person id.
**Gate**: **G4 (milestone close; go or no-go for Harry).** Needs a fresh host.
**Plans**: 19 plans, tracked in Linear under OUT-200 (OUT-346 to OUT-364); the record is `phases/07-release-deploy-and-upgrade/07-SUMMARY.md`

## Progress

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. The platform stack as code | 11/12 | Complete with a gap (host run passed and gate G1 go, 15 Dec 2026; 01-11's per-container `docker stats` were never committed, only the 3.6 GiB of 14 GiB total in `07-SUMMARY.md`; Harry waived that record on 19 Dec 2026) | 2026-12-15 |
| 2. A person reaches a chassis service through the edge | 31/31 | Complete (gate G2 passed 8 Dec 2026) | 2026-12-08 |
| 3. Tenant-scoped data | 21/22 | Complete (merged in PR 23, 8 Dec 2026) | 2026-12-08 |
| 4. Events through the outbox | 37/37 | Complete (gate G3 passed 8 Dec 2026) | 2026-12-08 |
| 5. Permissions | 33/33 | Complete (merged in PR 25, 10 Dec 2026; 05-34 to 05-37 canceled) | 2026-12-10 |
| 6. Failure behaviour and alerts | 17/17 | Complete (breaker values and thresholds kept, 9 Dec 2026) | 2026-12-09 |
| 7. Release, deploy and upgrade | 19/19 | Complete with a gap (gate G4 go, 16 Dec 2026). On the fresh host, S1, S2 and the Keycloak restore were skipped (no seeded people) and one hand sign-in stood in for them; they pass on the CI stack. Harry waived them for v1.0 and deferred a seeded fresh-host run (Linear OP-451) on 19 Dec 2026. Record in `phases/07-release-deploy-and-upgrade/07-SUMMARY.md` | 2026-12-16 |

## After the skeleton (not in this milestone)

From design-checkpoint §6, in order: jobs, pruning and `actsFor` (S3); onward tokens and `sample-peer` (S4); the audit service; the front end, once the session decision is made; views; the first saga with DBOS; GrowthBook; the identity domain service; the first product application. Alert delivery and the outside check (OPS-03) wait for the ADR 0029 ruling.
