# Requirements: Setpiece platform

**Defined:** 2026-12-01 (milestone v1.0, replacing the 30 Nov list that was grouped by build step)
**Core Value:** A platform whose services run on one host from a clean checkout, with identity, data, events and permissions proven end to end.

Written as capabilities from the skeleton scenarios S1, S2, S5, S6 and S7 in `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md` and the master ADRs in `docs/adr/` (M00NN below). Design-checkpoint §6 and the epic specs are reference for how each is checked; they don't set the grouping. Each requirement is checked by code in an ephemeral Docker environment (a GitHub Actions runner or a Claude cloud session) unless it names the host (Harry, 7 Dec 2026).

## v1 Requirements

### Platform on one host (S7)

- [ ] **PLAT-01**: Harry can bring the whole platform up on `harry-msi-server` from a clean checkout with `scripts/up`, every container healthy, and a second run changes nothing (S7; M0003)
- [ ] **PLAT-02**: The host carries the full stack, with memory per container recorded by `docker stats` (§6 step 1; M0003)
- [ ] **PLAT-03**: Every generated platform file is produced from the services' declarations by `pnpm platform:generate`, and CI fails when committed output is stale (S7; M0015)
- [ ] **PLAT-04**: Secrets are written as files before any container starts, and each container can read only its own (S7 R2-D2; M0013)
- [ ] **PLAT-05**: No service or ops container can reach Kafka Connect's REST API or Kafka's admin listener, no Collector can reach the Docker socket, container logs or secrets, and every image is pinned by digest (K-6; §4.12, §4.12b)
- [ ] **PLAT-06**: Before any chassis code is written, a hand-made outbox row reaches Kafka through Debezium with every `ce_*` header and the stamped sender, a Keycloak token carries the expected claims, and Node 26 reads Kafka as a read-only principal that cannot produce (K-3, K-4, K-5; §6 step 1)

### Building a service on the chassis

- [ ] **SVC-01**: A developer can create a service from the chassis template, and it runs on Node 26 in the distroless image with health routes, telemetry and a graceful drain within 20 s (M0005, M0016, M0028)
- [ ] **SVC-02**: A service with a bad config stops and lists every error, and `config describe` shows its settings with secrets hidden (M0013)
- [ ] **SVC-03**: A service's logs carry the fixed fields and reach the store, and a thrown error gives one exception record and a 500 Problem with no detail (M0017; S5)
- [ ] **SVC-04**: Setpiece CI installs the chassis packages from GitHub Packages with `GITHUB_TOKEN` and runs each changed service's checks and conformance suite (M0026, M0027)

### Identity through the edge (S1)

- [ ] **IDN-01**: A person holding a Keycloak access token can call `sample` through Kong, and the request reaches it as a 60 s internal token addressed to `sample` (S1; M0006, M0012, M0014)
- [ ] **IDN-02**: Forged identity headers, ID tokens, a wrong `aud`, HS256 and an unknown or reserved tenant are all refused (S1; conformance identity checks)
- [ ] **IDN-03**: Kong rate-limits by the real client address and takes an unhealthy upstream out of service (K-1, K-2; M0006)
- [ ] **IDN-04**: When a request's time budget is spent, the service answers 504 without calling onward (§6 step 4)

### Data and tenancy (S1, S2)

- [ ] **DATA-01**: Each service has its own database and roles, and a role can connect only to its own database (M0004)
- [ ] **DATA-02**: A request sees only its own tenant's rows, so another tenant's row answers 404 (S1; M0021)
- [ ] **DATA-03**: Reads return an `ETag`; a change at a stale version gets 412 and a change without `If-Match` gets 428 (S2; M0023)
- [ ] **DATA-04**: A retried create with the same `Idempotency-Key` replays the stored response; a running twin gets 409 and a changed body gets 422 (S2; M0023)
- [ ] **DATA-05**: Migrations run in their own container before the service starts, and the service reports not ready while either migration track is behind (S7; M0028)

### Events (S2)

- [ ] **EVT-01**: A service's event is published only if its transaction commits, arrives with every `ce_*` header, and a duplicate delivery has no second effect (S2; M0010, M0025)
- [ ] **EVT-02**: A service can't publish as another service: the connector stamps the sender, and consumers drop records whose sender, topic or type don't match (S2 E-3, E-4)
- [ ] **EVT-03**: A message that keeps failing is parked while other keys keep flowing, and parked messages redrive in order (S5; M0010)
- [ ] **EVT-04**: Event schemas are versioned in contract packages, and an edited committed revision fails CI (M0025)
- [ ] **EVT-05**: A quiet database's replication slot keeps moving, and a lost slot is recovered by the runbook without losing events (S5)

### Permissions (S1, S2)

- [ ] **AUTHZ-01**: Every permission check goes to OpenFGA; a refusal answers 403 and writes one audit record per actor, action and object per minute (S1; M0022)
- [ ] **AUTHZ-02**: The creator of an example becomes its owner, and the grant still arrives through the outbox when the direct call fails (S2 E-5)
- [ ] **AUTHZ-03**: A revoke is sent before the change it belongs to, a retried revoke is identical, and a revoke with a forged `If-Match` stores nothing (S2)
- [ ] **AUTHZ-04**: Only the `permissions` service writes relationships (enforced by lint), and it refuses a grant on a type the caller doesn't own (S2 W-3; M0022)
- [ ] **AUTHZ-05**: Grants and revokes racing on one relationship never leave a revoke undone (design-checkpoint §4.5b gate). Waived by Harry 2026-12-07 for the skeleton; see `.planning/phases/05-permissions/HARRY-ACTIONS.md` Rulings

### Resilience (S5)

- [ ] **RES-01**: With Kafka or Debezium down, writes still commit, nothing is lost, and consumers resume from their offsets (S5; M0010)
- [ ] **RES-02**: With Postgres down, every service reports not ready and Kong answers 503, and services recover by themselves when it returns (S5; M0028)
- [ ] **RES-03**: With OpenFGA down, checks fail closed with 503; with `edge-auth` down, Kong answers 503; with Keycloak down, tokens already issued still verify (S5; M0012, M0014, M0022)
- [ ] **RES-04**: Calls to other services go through a circuit breaker, on by default, with starting thresholds of 50% failures over at least 20 calls in 10 s and 5 s open (S5 S-1, confirmed by Harry 1 Dec 2026; M0020)

### Observability and alerts (S6)

- [ ] **OPS-01**: A trace follows a request across HTTP and Kafka, and per-service metrics are visible in Grafana (M0016, M0018)
- [ ] **OPS-02**: Alert rules are committed files, and Grafana fires for consumer lag, slot lag and an open breaker (S6; M0029)

### Release and upgrade (S6, S7)

- [ ] **REL-01**: A tagged platform release builds signed images, and deploy refuses an unsigned image or a changed generated file (M0027)
- [ ] **REL-02**: Harry can deploy a release to a fresh host with `scripts/deploy` and get a running platform (S7)
- [ ] **REL-03**: Deploying the previous release after a migration leaves a healthy platform (§6 step 9)
- [ ] **REL-04**: A chassis release reaches every service through one Renovate PR plus `copier update`, with CI green (S6)
- [ ] **REL-05**: Keycloak restored with `pg_restore` keeps every person id (R-15)

## v2 Requirements

### After the skeleton (§6 "After the skeleton")

- **JOB-01**: A scheduled job runs once per tenant with only one instance active (S3)
- **CALL-01**: A service calls another service on behalf of the same person with an onward token (S4)
- **OPS-03**: An alert reaches Harry through the chosen channel, with a check from outside the host (S6 last step; M0029 open)

### Product (PRD, deferred beyond this milestone)

Source: `docs/designs/setpiece-product-definition.md` (provisional, Harry, 18 Nov 2026). The PRD has no user stories. Only REQ-product-definition and REQ-example-journey have acceptance text in the source; the rest have none ("absent"). None of these is delivered by the walking skeleton, and none is mapped to a phase. They become buildable only after the skeleton, in the order "After the skeleton" lists (§6): jobs, onward tokens, audit service, front end, views, first saga, GrowthBook, identity domain service, first product application. Application work goes in separate repositories (ADR 0002).

| ID | Product-level requirement | Acceptance in source | Status |
|----|---------------------------|----------------------|--------|
| REQ-product-definition | One-page product definition and premise | Yes (new reader can say what Setpiece is, for whom, what the first customer can do) | Deferred, documentation |
| REQ-glossary | Glossary of user-facing words, one meaning each | Absent | Deferred |
| REQ-example-journey | Sign in, open artifacts, upload a report into "alpha team reports" on a deployed customer | Yes ("runs end to end on a deployed customer"; files survive removal of the library) | Deferred; needs shell, library, artifacts, floors |
| REQ-deployed-customer | One deployed customer with the foundation working | Absent | Deferred; the skeleton on the host is the platform precondition only |
| REQ-shell | Shell: notification bar, menu, file browser | Absent | Deferred; needs front-end session decision (ADR 0024 open items) |
| REQ-applications | Applications plug in and inherit platform look and standards | Absent | Deferred |
| REQ-library-app | First application: library | Absent | Deferred; own repository |
| REQ-floors | Floor hierarchy as access scope inside a tenant | Absent | Deferred (ADR 0021) |
| REQ-artifacts | Artifacts move work between floors | Absent | Deferred |
| REQ-projects | Projects as lens on context and tools | Absent | Deferred |
| REQ-personal-floor | Personal floor as safe place | Absent | Deferred |
| REQ-day-one-patterns | Roles, markings, areas and other day-one patterns | Absent | Deferred |
| REQ-people-model | Person, persona, work role, identity | Absent | Deferred (ADR 0014, 0021, 0022 hold the implementation decisions) |
| REQ-standard-object-model | Standard object model with admin-defined additions | Absent | Deferred |
| REQ-agent-entry-point | Agent entry point document | Absent | Deferred, documentation |
| REQ-intent | Intent as project context | Absent | Deferred (author has not confirmed it is day one) |

## Out of Scope

| Item | Reason |
|------|--------|
| Chassis packages, template and reusable workflow code | Built in `Outer-Pale/chassis` (ADR 0002); an external dependency |
| Product applications | Own repositories later (ADR 0002) |
| Steps 0 and the design (E01, E02) | Prior work, not phases |
| Jobs and `actsFor` (S3), onward tokens and `sample-peer` (S4) | After the skeleton (§6) |
| Alert delivery channel and the outside check | Open in ADR 0029 and checkpoint §1.3; the milestone stops at the alert firing |
| Run-time install of other people's applications, multi-host, availability target | Excluded by ADR 0003 and ADR 0015 |

## Traceability

Filled by the roadmapper (1 Dec 2026, from ROADMAP.md).

| Requirement | Phase | Status |
|-------------|-------|--------|
| PLAT-01 | Phase 7 | Pending |
| PLAT-02 | Phase 1 | Pending |
| PLAT-03 | Phase 2 | Pending |
| PLAT-04 | Phase 1 | Pending |
| PLAT-05 | Phase 1 | Pending |
| PLAT-06 | Phase 1 | Pending |
| SVC-01 | Phase 2 | Pending |
| SVC-02 | Phase 2 | Pending |
| SVC-03 | Phase 2 | Pending |
| SVC-04 | Phase 2 | Pending |
| IDN-01 | Phase 2 | Pending |
| IDN-02 | Phase 2 | Pending |
| IDN-03 | Phase 1 | Pending |
| IDN-04 | Phase 2 | Pending |
| DATA-01 | Phase 3 | Pending |
| DATA-02 | Phase 3 | Pending |
| DATA-03 | Phase 3 | Pending |
| DATA-04 | Phase 3 | Pending |
| DATA-05 | Phase 3 | Pending |
| EVT-01 | Phase 4 | Pending |
| EVT-02 | Phase 4 | Pending |
| EVT-03 | Phase 4 | Pending |
| EVT-04 | Phase 4 | Pending |
| EVT-05 | Phase 4 | Pending |
| AUTHZ-01 | Phase 5 | Pending |
| AUTHZ-02 | Phase 5 | Pending |
| AUTHZ-03 | Phase 5 | Pending |
| AUTHZ-04 | Phase 5 | Pending |
| AUTHZ-05 | Phase 5 | Waived |
| RES-01 | Phase 6 | Pending |
| RES-02 | Phase 6 | Pending |
| RES-03 | Phase 6 | Pending |
| RES-04 | Phase 5 | Pending |
| OPS-01 | Phase 6 | Pending |
| OPS-02 | Phase 6 | Pending |
| REL-01 | Phase 7 | Pending |
| REL-02 | Phase 7 | Pending |
| REL-03 | Phase 7 | Pending |
| REL-04 | Phase 7 | Pending |
| REL-05 | Phase 7 | Pending |

**Coverage:**
- v1 requirements: 40 total
- Mapped to phases: 40
- Unmapped: 0

---
*Requirements defined: 2026-12-01*
