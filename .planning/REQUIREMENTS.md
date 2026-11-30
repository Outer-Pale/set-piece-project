# Requirements: Setpiece platform

Milestone: walking skeleton (gate G4 at the end of build step 9). Defined 2026-11-30.

Sources: v1 requirements trace to `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` §6 "Build plan · walking skeleton" ("Done when" column, rows 1 to 9) and to each epic's `spec.md` in `epics/E0N-…/notes/`. Scenario references (S1 to S7) are in `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md`. The chassis itself (packages, template, reusable workflow) is built in `Outer-Pale/chassis`, an external dependency. A requirement below is v1 here when the proof runs in this repository (or on the target host from this repository); chassis-side work is listed per phase in ROADMAP.md as an external dependency.

Wording here is a short form. The checkpoint §6 text and the epic spec win.

## v1 Requirements (platform, this milestone)

### Prove the host (E03, build step 1)

- [ ] **HOST-01**: Every container is healthy after `scripts/up` from a clean checkout on `harry-msi-server`, and again after a second `scripts/up` with nothing duplicated; memory is recorded by `docker stats`. (§6 step 1; E03 spec A-1)
- [ ] **HOST-02**: K-1. Kong 3.9's `pre-function` strips headers and puts the token in `kong.ctx.shared`; `rate-limiting` then limits by the real client address; `post-function` calls the stub `edge-auth` through `resty.http` under the sandbox and forwards the header the stub returns. (§6 step 1)
- [ ] **HOST-03**: K-2. Kong takes an unhealthy upstream out of service. (§6 step 1)
- [ ] **HOST-04**: K-3. A hand-made outbox table, publication and Debezium connector deliver a row whose headers match every `ce_*` column (including `ce_authclaims`), with a plain-string key, plain JSON body and stamped `ce_source`; rows naming another service's topic or `connect-configs` are dropped; the heartbeat moves the slot on a quiet database; a re-snapshot arrives in `seq` order. (§6 step 1)
- [ ] **HOST-05**: K-4. A Keycloak token carries `typ: at+jwt`, the edge client in `aud`, `client_id` and the organisation's `tenant_id`, from the hand-written realm. (§6 step 1)
- [ ] **HOST-06**: K-5. `@platformatic/kafka` on Node 26 reads the outbox topic, headers included, as a read-only principal that cannot produce; a container on `services` cannot reach port 9093; a container started while the Collector is stopped still starts and its log lines arrive later; secret files have no trailing newline. (§6 step 1)
- [ ] **HOST-07**: K-6. No container on `services` or `ops` (including a stand-in) and not Keycloak on `idp` and `edge` can reach Connect's REST API on 8083; no Collector can reach a Docker socket, container log files or `./secrets` and none holds an added capability; base images are pinned by digest; Keycloak, OpenFGA and Kong's certificate key read secrets from files and a non-root container can read its mounted secret files. (§6 step 1)

### Workspace, chassis consumption and the first service (E04, build steps 2 to 4)

- [ ] **WS-01**: Setpiece is a pnpm and Turbo workspace (`services/*`, `contracts/*`, catalog holding the single `@outer-pale/chassis-*` version) whose CI installs `@outer-pale/chassis-core@0.1.0` with `GITHUB_TOKEN`. (§6 step 2; E04 spec step 2)
- [ ] **WS-02**: `sample`, generated from template v1, runs from `.ts` on Node 26 in the distroless image on the host with telemetry; a bad config lists every error and stops; `config describe` hides secrets; logs carry the fixed fields and reach the store through the `fluentd` log driver and the Collector's `fluentforward` receiver; SIGTERM drains within 20 s; a thrown error produces one report; the exec-form health check works; `/readyz` checks only the process and draining. (§6 step 3; E04 spec step 3)
- [ ] **WS-03**: `sample` on template v2 passes the conformance identity checks (forged header ignored, ID token refused, wrong `aud` refused, HS256 refused), returns the Problem shape, and answers 504 on a spent budget. (§6 step 4; E04 spec step 4)

### Sign-in through the edge (E05, build step 5)

- [ ] **EDGE-01**: A Keycloak token reaches `sample` as an internal token, on Compose: S1's identity half. (§6 step 5; S1)
- [ ] **EDGE-02**: Bad tokens and forged headers are refused at the edge. (§6 step 5; S1)
- [ ] **EDGE-03**: The real stateless `edge-auth` (keys from secret files, each issued token logged with `jti`, audience, tenant and caller, never the token) replaces the step 1 stub, passes the conformance suite, and `keycloak-init` plus the `none-internal` route kind exist. (§6 step 5)
- [ ] **EDGE-04**: The generators for `kong.yaml`, `compose.services.yaml`, the route part of `edge-auth/clients.json` and `keycloak/realm.json` (from `deploy/tenants.yaml`) produce files that match in CI. (§6 step 5)

### Data and tenancy (E06, build step 6)

- [ ] **DATA-01**: Tenancy conformance passes, and K-6 is repeated from a real migrate container. (§6 step 6; E06 spec)
- [ ] **DATA-02**: A concurrent change at the same version gets 412 from `trx.change`; `If-Match` gives 412 and 428. (§6 step 6)
- [ ] **DATA-03**: Idempotency replays with headers, returns 422, 409 and 400, and scopes keys per caller. (§6 step 6)
- [ ] **DATA-04**: Readiness fails when either migration track is behind; a hyphenated service name maps to valid identifiers. (§6 step 6)

### Events and the outbox (E07, build step 7)

- [ ] **EVT-01**: Publish side of S2's event half on Compose: a rollback publishes nothing; a commit always arrives with every header; an undeclared event type is refused at write; two outbox writers at one version, one refused by the unique index; an outbox row naming another service's topic is dropped by the connector filter; an edited committed schema revision fails CI. (§6 step 7)
- [ ] **EVT-02**: Consume side: a duplicate has no second effect; a poison key parks alone and redrives in order with no message lost to the inbox; an event missing a required field is parked on receipt; `outsideTransaction` mode commits the inbox row in its own transaction; a record that kills the process is parked after three deliveries; a forged record on a topic, or one carrying another service's type on its own topic, is dropped by the sender check, which logs its stable event code. (§6 step 7)
- [ ] **EVT-03**: The slot recovery runbook works, run by the chain test outside `scripts/up` with a test-only Compose override that sets a small `max_slot_wal_keep_size`. (§6 step 7)
- [ ] **EVT-04**: The platform init image is built, pushed and pinned; `platform/index.json` and the generators for `kafka/init.sh`, `connect/*.json` and the connector containers exist, with the `cmd` alternative written only when a service declares targets; the platform chain test passes. (§6 step 7)

### Permissions (E08, build step 8)

- [ ] **AUTHZ-01**: S1 complete: a refused check gives 403 plus one audit record per minute; OpenFGA down gives 503; a cross-tenant check is denied. (§6 step 8; S1)
- [ ] **AUTHZ-02**: S2 complete: a failed revoke fails the request; a retried revoke is identical; a revoke with a forged `If-Match` gets 412 and stores nothing. (§6 step 8; S2)
- [ ] **AUTHZ-03**: A lost grant call arrives through the outbox; registering `authz()` in `defineService` adds `permissions` to the exported command targets and `calls`; the generator writes `fga/fga.mod` listing the base module and every service's module; a second `scripts/up` reuses the OpenFGA store. (§6 step 8)
- [ ] **AUTHZ-04**: A write call outside `permissions` fails lint. (§6 step 8)
- [ ] **AUTHZ-05**: The 4.5b gate passes, once R-16 is ruled. Blocked until OUT-5 accepts 4.5b (E08 spec §2, R19). (§6 step 8)

### Release, deploy and conformance (E09, build step 9)

- [ ] **REL-01**: The conformance suite with broken fixtures proves each check (C0008's "a service's own credential cannot write" recorded as known failing under R-8); S5 passes. (§6 step 9; S5)
- [ ] **REL-02**: S7 passes through `scripts/deploy` on a fresh host. (§6 step 9; S7)
- [ ] **REL-03**: Deploying release N-1 after a migration leaves a healthy platform (rollback). (§6 step 9)
- [ ] **REL-04**: S6 passes up to the alert firing in Grafana, from alert rules committed as files; delivery to a person waits for the channel ruling. (§6 step 9; S6; ADR 0029)
- [ ] **REL-05**: Deploy refuses an unsigned image and a changed generated file. (§6 step 9)
- [ ] **REL-06**: Keycloak restored by `pg_restore` keeps every person id (R-15). (§6 step 9)
- [ ] **REL-07**: Chassis 0.2.0, with one package change and one template change, reaches `sample` through Renovate and `copier update` with CI green. (§6 step 9; S6)

## Product-level requirements (PRD, deferred beyond this milestone)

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

| Requirement | Phase | Status |
|-------------|-------|--------|
| HOST-01 to HOST-07 | Phase 1 | Pending |
| WS-01, WS-02, WS-03 | Phase 2 | Pending |
| EDGE-01 to EDGE-04 | Phase 3 | Pending |
| DATA-01 to DATA-04 | Phase 4 | Pending |
| EVT-01 to EVT-04 | Phase 5 | Pending |
| AUTHZ-01 to AUTHZ-05 | Phase 6 | Pending (AUTHZ-05 blocked on OUT-5) |
| REL-01 to REL-07 | Phase 7 | Pending |
| REQ-* (16 PRD items) | none | Deferred beyond this milestone |

**Coverage:**
- v1 requirements: 34 (HOST 7, WS 3, EDGE 4, DATA 4, EVT 4, AUTHZ 5, REL 7), each mapped to exactly one phase
- Unmapped v1: 0
- PRD requirements: 16, all deferred and unmapped by design
