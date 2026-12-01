# Roadmap: Setpiece platform

## Overview

Milestone: the walking skeleton. It is done when the skeleton runs on the target host `harry-msi-server` and passes checkpoint scenarios S1 to S7 (gate G4, end of build step 9).

The phases are the build steps of `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` §6 "Build plan · walking skeleton", one phase per epic, E03 to E09, in §6 order (step 1 is E03; steps 2 to 4 are E04; steps 5 to 9 are E05 to E09). Step 0 (rulings R-0 to R-16, "Superseded by" blocks) is gate G0, already met by `node scripts/adr-check.mjs`. E01 (design) and E02 (product design) are prior work.

Phase source, per Harry: derived from §6, not guessed. Each phase's success criteria are the §6 "Done when" text for its steps, split at the clause boundaries and not reworded. Where a criterion list is longer than five items, the clauses are grouped, not dropped. Scenario text is in `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md`.

Scope rule: this repository (`Outer-Pale/set-piece-project`) holds the platform's services and contract packages (ADR 0002). Where an epic's work splits between repos, the phase still covers both: the `Outer-Pale/chassis` work a phase needs is planned and tracked inside that phase (Harry, 1 Dec 2026), and listed under its external dependencies. The epic plans' old issue lists were retired on 1 Dec 2026; each phase has one parent Linear issue, and each GSD plan becomes a sub-issue of it.

Every phase runs on Docker, which the cloud dev environment lacks. Build and exit checks run on `harry-msi-server` (stacks in `/opt/stacks`); Phase 7's S7 needs a fresh host.

Granularity: no `config.json` exists yet. The seven phases are fixed by the epic chain, which is above the usual "standard" range; this is intended and not compressed.

## Gates (go/no-go stops for Harry)

| Gate | After | What Harry decides |
|------|-------|--------------------|
| G0 | Step 0 | Met: `adr-check` passes and the 14 "Superseded by" blocks exist (checked by command) |
| G1 | Phase 1 (E03) | Go or no-go: can the host carry the stack, and does K-1 hold. Stop rule: if the host cannot carry these containers, or K-1 fails, stop and bring it to Harry |
| G2 | Phase 3 (E05) | Go or no-go on the edge: sign-in through Kong and `edge-auth` |
| G3 | Phase 5 (E07) | Go or no-go on events and the outbox |
| G4 | Phase 7 (E09) | Milestone close: S1 to S7 pass on the target host |

The pipeline parks at each gate (`docs/process/overnight-project-instructions.md`, "Always park"). A "Blocked by" means the blocking phase's exit check passed, not that its Linear project is closed (`docs/process/epic-kickoff-prompt.md`).

## Phases

- [ ] **Phase 1: Prove the host** - Host spike on harry-msi-server; K-1 to K-6; ends at gate G1 (E03, step 1)
- [ ] **Phase 2: Chassis packages and the first service** - Workspace consumes the chassis; `sample` runs, then serves identity-checked routes (E04, steps 2 to 4)
- [ ] **Phase 3: Sign-in through the edge** - Real `edge-auth`, generators, Keycloak token reaches `sample`; ends at gate G2 (E05, step 5)
- [ ] **Phase 4: Data and tenancy** - Database per service, tenancy, versioned changes, idempotency (E06, step 6)
- [ ] **Phase 5: Events and the outbox** - Outbox, Debezium, consumers, parking, schemas; ends at gate G3 (E07, step 7)
- [ ] **Phase 6: Permissions** - OpenFGA, `permissions` service, outbound client, S1 and S2 complete (E08, step 8)
- [ ] **Phase 7: Release, deploy and conformance** - Conformance suite, alerts, signed release and deploy, upgrade test; ends at gate G4 (E09, step 9)

## Phase Details

### Phase 1: Prove the host
**Goal**: Harry knows the target host can carry the platform's containers and that the riskiest edge, Kafka and identity assumptions hold, before any chassis code is built.
**Depends on**: Nothing (first phase). G0 met.
**Requirements**: HOST-01, HOST-02, HOST-03, HOST-04, HOST-05, HOST-06, HOST-07
**Source**: §6 step 1 "Done when"; epic `epics/E03-prove-the-host/` (Linear: https://linear.app/outer-pale/project/e03-prove-the-host-1a099a261987); spec `epics/E03-prove-the-host/notes/spec.md`; plan `epics/E03-prove-the-host/notes/plan.md`; kickoff fields in `docs/process/epic-kickoff-prompt.md`. Runs on `harry-msi-server`.
**Success Criteria** (what must be TRUE; §6 step 1 "Done when"):
  1. Every container is healthy after `scripts/up` from a clean checkout, and again after a second `scripts/up` (nothing duplicated), with memory recorded by `docker stats`.
  2. K-1: Kong 3.9's `pre-function` strips headers and puts the token in `kong.ctx.shared`; `rate-limiting` then runs and limits by the real client address; `post-function` then calls the stub through `resty.http` under the sandbox and forwards the header the stub returns. K-2: Kong takes an unhealthy upstream out of service.
  3. K-3: a hand-made outbox table, publication and connector deliver a row whose headers match every `ce_*` column, including `ce_authclaims`, with a plain-string key, a plain JSON body, every header and the stamped `ce_source`; a row naming another service's topic, or `connect-configs`, is dropped; the heartbeat moves the slot on a quiet database; a re-snapshot comes out in `seq` order.
  4. K-4: a Keycloak token carries `typ: at+jwt`, the edge client in `aud`, `client_id`, and the organisation's `tenant_id` attribute, set by the hand-written realm. K-5: `@platformatic/kafka` on Node 26 reads it, headers included, as a read-only principal that cannot produce; a container on `services` cannot reach port 9093; a container started while the Collector is stopped still starts and its lines arrive later; secret files have no trailing newline.
  5. K-6: no container on `services` or `ops`, including a stand-in, and Keycloak on `idp` and `edge`, can reach Connect's REST API on port 8083; no Collector can reach a Docker socket, container log files or `./secrets`, and none holds an added capability; base images are pinned by digest; off-the-shelf products read their secrets from files and a non-root container can read its mounted secret files.
**Gate**: **G1 (go or no-go for Harry).** Stop rule applies.
**External dependencies**: none on `Outer-Pale/chassis`; the stub `edge-auth` is plain Node in this repository.
**Linear**: [OUT-194](https://linear.app/outer-pale/issue/OUT-194) (phase parent issue; each GSD plan becomes a sub-issue of it)
**Plans**: TBD

### Phase 2: Chassis packages and the first service
**Goal**: The Setpiece workspace installs the chassis packages from GitHub Packages and the first service, `sample`, runs on the host and serves routes that refuse bad identity.
**Depends on**: Phase 1 (G1 go)
**Requirements**: WS-01, WS-02, WS-03
**Source**: §6 steps 2, 3, 4 "Done when"; epic `epics/E04-chassis-packages-and-the-first-service/` (Linear: https://linear.app/outer-pale/project/e04-chassis-packages-and-the-first-service-9c4651177d6f); spec `epics/E04-chassis-packages-and-the-first-service/notes/spec.md`; plan `epics/E04-chassis-packages-and-the-first-service/notes/plan.md`; reviews in `notes/reviews/`.
**Success Criteria** (what must be TRUE; §6 steps 2 to 4 "Done when"):
  1. Each chassis package grants the Setpiece repository Actions read access, and Setpiece CI installs `@outer-pale/chassis-core@0.1.0` with `GITHUB_TOKEN`. (Step 2)
  2. `sample` runs from `.ts` on Node 26 in the distroless image, with telemetry. A bad config lists every error and stops. `config describe` hides secrets. (Step 3)
  3. Logs carry the fixed fields and reach the store through Docker's `fluentd` log driver and the Collector's `fluentforward` receiver, with the JSON fields intact. SIGTERM drains within 20 s. A thrown error produces one report. The exec-form health check works. `/readyz` checks only the process and draining until step 6. (Step 3)
  4. Conformance identity checks pass: forged header ignored, ID token refused, wrong `aud` refused, HS256 refused. Problem shape. 504 on a spent budget. (Step 4)
**External dependencies** (`Outer-Pale/chassis`, the bulk of this epic): the chassis packages, base image, reusable workflow, shared configs and template v1 and v2. Platform work in this repo: the workspace that installs the chassis, `sample` on the host, and `sample` on template v2 and chassis 0.1.2. Phase 2 waits on the chassis releases 0.1.0, 0.1.1 and 0.1.2. Open spec questions Q-1 to Q-8 (E04 spec) gate some of the work.
**Linear**: [OUT-195](https://linear.app/outer-pale/issue/OUT-195) (phase parent issue; each GSD plan becomes a sub-issue of it)
**Plans**: TBD

### Phase 3: Sign-in through the edge
**Goal**: A person holding a Keycloak token can call `sample` through the gateway, and bad tokens and forged headers do not get through.
**Depends on**: Phase 2
**Requirements**: EDGE-01, EDGE-02, EDGE-03, EDGE-04
**Source**: §6 step 5 "Done when"; scenario S1 (identity half); epic `epics/E05-sign-in-through-the-edge/` (Linear: https://linear.app/outer-pale/project/e05-sign-in-through-the-edge-c63597d73807). No `spec.md` or `plan.md` exists yet: the first work in this phase is the spec stage, from §6 step 5 and ADRs 0006, 0012, 0014, 0015.
**Success Criteria** (what must be TRUE; §6 step 5 "Done when"):
  1. S1's identity half on Compose: a Keycloak token reaches `sample` as an internal token.
  2. Bad tokens and forged headers are refused at the edge.
  3. Generated files match in CI (`kong.yaml`, `compose.services.yaml`, the route part of `edge-auth/clients.json`, `keycloak/realm.json`).
**Gate**: **G2 (go or no-go for Harry).**
**External dependencies**: the conformance suite and `chassis-http`/`chassis-testing` from Phase 2 (the conformance suite checks the real `edge-auth`). No new chassis issues are known until the E05 spec exists.
**Linear**: [OUT-196](https://linear.app/outer-pale/issue/OUT-196) (phase parent issue; each GSD plan becomes a sub-issue of it)
**Plans**: TBD

### Phase 4: Data and tenancy
**Goal**: A service has its own database, every request is confined to its tenant, and changes are versioned and safe to retry.
**Depends on**: Phase 2 (E04). Per the epic spec, in substance Phase 3 as well: its generator and platform on Compose are extended here (E06 spec header).
**Requirements**: DATA-01, DATA-02, DATA-03, DATA-04
**Source**: §6 step 6 "Done when"; epic `epics/E06-data-and-tenancy/` (Linear: https://linear.app/outer-pale/project/e06-data-and-tenancy-e65cb5cff244); spec `epics/E06-data-and-tenancy/notes/spec.md`; plan `epics/E06-data-and-tenancy/notes/plan.md`; reviews in `notes/reviews/`.
**Success Criteria** (what must be TRUE; §6 step 6 "Done when"):
  1. Tenancy conformance passes. K-6 is repeated from a real migrate container.
  2. A concurrent change at the same version gets 412 from `trx.change`. `If-Match` gives 412 and 428.
  3. Idempotency replays with headers, returns 422, 409 and 400, and scopes keys per caller.
  4. Readiness fails when either migration track is behind. A hyphenated service name maps to valid identifiers.
**External dependencies**: `Outer-Pale/chassis` issues in the E06 plan: `chassis-db`, the no-raw-db lint, `chassis migrate`, `/readyz`, `trx.change`, `chassis-http` ETag and If-Match, idempotency, route declaration check, `conformance()` tenancy checks, template v3 and its CI gates. Platform work in this repo: the Compose generator for migrate containers and `pg-init-services`, the generated Postgres init SQL and `pg_hba` allowlist, hash labels, and `sample` on template v3 with the K-6 check.
**Linear**: [OUT-197](https://linear.app/outer-pale/issue/OUT-197) (phase parent issue; each GSD plan becomes a sub-issue of it)
**Plans**: TBD

### Phase 5: Events and the outbox
**Goal**: A service publishes events only when its transaction commits, consumers handle duplicates and poison messages without loss, and schema and sender rules are enforced.
**Depends on**: Phase 4
**Requirements**: EVT-01, EVT-02, EVT-03, EVT-04
**Source**: §6 step 7 "Done when"; scenario S2 (event half); epic `epics/E07-events-and-the-outbox/` (Linear: https://linear.app/outer-pale/project/e07-events-and-the-outbox-700e907bd9ab); spec `epics/E07-events-and-the-outbox/notes/spec.md`; plan `epics/E07-events-and-the-outbox/notes/plan.md`; reviews `notes/reviews/spec-r1..r3.md`, `plan-r1..r3.md`. Spec open questions OQ-1 to OQ-3 (decision log D-005 to D-007) must be answered first.
**Success Criteria** (what must be TRUE; §6 step 7 "Done when", S2's event half on Compose):
  1. A rollback publishes nothing; a commit always arrives with every header; a duplicate has no second effect.
  2. A poison key parks alone and redrives in order, with no message lost to the inbox; an event missing a required field is parked on receipt; `outsideTransaction` mode commits the inbox row in its own transaction; a record that kills the process is parked after three deliveries.
  3. An undeclared event type is refused at write; a record carrying another service's type on its own topic is dropped by the sender check; an outbox row naming another service's topic is dropped by the connector filter; a forged record on a topic is dropped by the consumer's sender check, which logs its stable event code; two outbox writers at one version, one refused by the unique index.
  4. An edited committed schema revision fails CI.
  5. The slot recovery runbook works, with a test-only Compose override, run by the chain test outside `scripts/up`, that sets a small `max_slot_wal_keep_size` so a slot can be invalidated on purpose; the generator writes the `cmd` alternative only when a service declares targets.
**Gate**: **G3 (go or no-go for Harry).**
**External dependencies**: `Outer-Pale/chassis` work (`chassis-events`, declarations event fields, schema revisions and AsyncAPI export, template v4), and a chassis release before `sample` moves to template v4. Platform work in this repo: the platform init image, `platform/index.json`, generators for `kafka/init.sh` and `connect/*.json`, Pages publish job and the chain test.
**Linear**: [OUT-198](https://linear.app/outer-pale/issue/OUT-198) (phase parent issue; each GSD plan becomes a sub-issue of it)
**Plans**: TBD

### Phase 6: Permissions
**Goal**: Every permission check goes through OpenFGA, refusals fail closed and are audited, and grants and revokes stay correct across failures. S1 and S2 are complete.
**Depends on**: Phase 3 (E05), Phase 4 (E06), Phase 5 (E07), and OUT-5 for the 4.5b write path (AUTHZ-05 only)
**Requirements**: AUTHZ-01, AUTHZ-02, AUTHZ-03, AUTHZ-04, AUTHZ-05
**Source**: §6 step 8 "Done when"; scenarios S1 and S2; epic `epics/E08-permissions/` (Linear: https://linear.app/outer-pale/project/e08-permissions-50a8ff8e1928); spec `epics/E08-permissions/notes/spec.md`; plan `epics/E08-permissions/notes/plan.md`; reviews in `notes/reviews/`.
**Success Criteria** (what must be TRUE; §6 step 8 "Done when", S1 and S2 complete):
  1. 403 plus one audit record per minute; OpenFGA down gives 503; a cross-tenant check is denied.
  2. A failed revoke fails the request; a retried revoke is identical; a revoke with a forged `If-Match` gets 412 and stores nothing.
  3. A lost grant call arrives through the outbox; registering `authz()` in `defineService` adds `permissions` to the exported command targets and `calls`; the generator writes `fga/fga.mod`, an OpenFGA modular model listing the base module and every service's module; a second `scripts/up` reuses the OpenFGA store.
  4. A write call outside `permissions` fails lint.
  5. The 4.5b gate passes, once R-16 is ruled (needs OUT-5 to accept 4.5b, or Harry to waive it per decision log D-003).
**External dependencies**: `Outer-Pale/chassis` work (outbound client, service-context tokens, `chassis-authz`, `onBehalfOf`, lint rules, template v5). Platform work in this repo: `edge-auth` service tokens, the base model and `fga-init`, the `permissions` service and its 4.5b write path, `sample` on template v5, and the step 8 exit check. OUT-5 (Linear, Backlog on 25 Nov 2026) blocks the 4.5b write path and its gate.
**Linear**: [OUT-199](https://linear.app/outer-pale/issue/OUT-199) (phase parent issue; each GSD plan becomes a sub-issue of it)
**Plans**: TBD

### Phase 7: Release, deploy and conformance
**Goal**: The platform can be released signed, deployed to a fresh host, rolled back, and upgraded when the chassis changes, and its conformance suite is shown to catch the faults it claims to catch. S1 to S7 pass.
**Depends on**: Phase 6
**Requirements**: REL-01, REL-02, REL-03, REL-04, REL-05, REL-06, REL-07
**Source**: §6 step 9 "Done when"; scenarios S5, S6, S7; epic `epics/E09-release-deploy-and-conformance/` (Linear: https://linear.app/outer-pale/project/e09-release-deploy-and-conformance-99337f639931); spec `epics/E09-release-deploy-and-conformance/notes/spec.md`; reviews `notes/reviews/spec-r1.md`, `spec-r2.md`. No `plan.md` yet: the plan stage comes first. Open question Q-5 (the 144 requirements with no named check) is in the spec.
**Success Criteria** (what must be TRUE; §6 step 9 "Done when"):
  1. S5 passes: a dependency fails while services run, and each failure behaves as the scenario states.
  2. S7 passes through `scripts/deploy` on a fresh host.
  3. Deploying release N-1 after a migration leaves a healthy platform (rollback).
  4. S6 passes up to the alert firing in Grafana; delivering it to a person waits for the channel ruling.
  5. Deploy refuses an unsigned image and a changed generated file. Keycloak restored by `pg_restore` keeps every person id (R-15). Chassis 0.2.0, with one package change and one template change, reaches `sample` through Renovate and `copier update` with CI green.
**Gate**: **G4 (milestone close; go or no-go for Harry).** Needs a fresh host for S7.
**External dependencies**: `Outer-Pale/chassis`: the conformance suite and broken fixtures in `chassis-testing` (C0008's "a service's own credential cannot write" recorded as known failing under R-8), and the chassis 0.2.0 release with one package change and one template change. Platform work in this repo: alert rules as files, release and deploy script, upgrade test, the Renovate setup.
**Linear**: [OUT-200](https://linear.app/outer-pale/issue/OUT-200) (phase parent issue; each GSD plan becomes a sub-issue of it)
**Plans**: TBD

## Progress

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Prove the host | 0/TBD | Not started | - |
| 2. Chassis packages and the first service | 0/TBD | Not started | - |
| 3. Sign-in through the edge | 0/TBD | Not started | - |
| 4. Data and tenancy | 0/TBD | Not started | - |
| 5. Events and the outbox | 0/TBD | Not started | - |
| 6. Permissions | 0/TBD | Not started | - |
| 7. Release, deploy and conformance | 0/TBD | Not started | - |

## After the skeleton (not in this milestone)

From §6, in order: jobs, pruning and `actsFor` (S3); onward tokens and `sample-peer` (S4); the audit service; the front end, once the session decision is made; views; the first saga with DBOS; GrowthBook; the identity domain service; the first product application.
