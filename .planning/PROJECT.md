# Setpiece platform

## What This Is

Setpiece is a base platform for a department or small business (sized for about 250 people), owned by Outer-Pale (`docs/designs/setpiece-product-definition.md`, provisional). This repository, `Outer-Pale/set-piece-project`, is the builds repo for the platform's services and their contract packages (ADR 0002, updated 30 Nov 2026). It is also the design repository: decision records, epic folders, process docs and the scripts that check them (see `CLAUDE.md`).

The service chassis and service template are built in `Outer-Pale/chassis`, an external dependency. Product applications get their own repositories later and are out of scope.

## Core Value

A platform whose services run on one host from a clean checkout, with identity, data, events and permissions proven end to end, so that product applications can be built on it. The walking skeleton is the proof.

## Current Milestone: v1.0 Walking skeleton

**Goal:** the walking skeleton runs on the target host `harry-msi-server` and passes the skeleton's checkpoint scenarios S1, S2, S5, S6 and S7 (`epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md`; S3 and S4 come after the skeleton).

**Phases:** derived by GSD from the v1.0 requirements (1 Dec 2026), not copied from the epic structure. See ROADMAP.md. The design checkpoint's §6 build plan and the epic specs are reference for ordering, risks and exit checks. E01 (design) and E02 (product design) are prior work.

## Requirements

### Validated

(None yet; nothing in the skeleton is built.)

### Active

The v1.0 requirements in REQUIREMENTS.md, written as capabilities from the skeleton scenarios and the master ADRs.

### Out of Scope

- Nothing beyond what the skeleton needs from the chassis. The chassis code lives in `Outer-Pale/chassis`, but the chassis work the skeleton needs is in scope and planned inside the phases.
- Product applications and the 16 PRD-derived product-level requirements: deferred beyond this milestone; mostly lack acceptance criteria (REQUIREMENTS.md).
- Work after the skeleton: jobs (S3), onward tokens (S4), audit service, front end, views, first saga, GrowthBook, identity domain service.
- Run-time install of third-party applications, multi-host, an availability target (ADR 0003, 0015).

## Context

- Runtime: Node.js 26 and Fastify services on Docker Compose, on the single host `harry-msi-server` (stacks folder `/opt/stacks`); CI on GitHub Actions (ADRs 0003, 0005). The platform is defined as code and checked in ephemeral Docker environments (GitHub Actions, or a Claude cloud session); the host is for capacity and real deploys (Harry, 7 Dec 2026).
- Authority order (`docs/process/overnight-project-instructions.md`): master ADRs in `docs/adr/` (locked), then `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` (rulings R-0 to R-16, punch list P-1 to P-15, §6 build plan), then `checkpoint-scenarios.md` (S1 to S7), then the chassis records in `docs/chassis/adr/`. Linear project descriptions and epic plans are indexes, never sources.
- Delivery: each GSD phase has one parent Linear issue (team OUT, OUT-194 to OUT-200), and each GSD plan becomes a sub-issue of it. Chassis work is planned inside the phase that needs it. An overnight pipeline takes one epic at a time from spec to merged code and parks at gates G1 to G4.
- Intel from ingest: `.planning/intel/` (SYNTHESIS.md entry point); conflict report `.planning/INGEST-CONFLICTS.md` (0 blockers, 0 warnings).
- Open: OUT-5 (permissions write path, 4.5b) is in Backlog and blocks AUTHZ-05; the alert channel and outside check are open (ADR 0029).

## Constraints

- **Stack**: Node.js 26, Fastify, PostgreSQL, Kafka, Kong, Keycloak, OpenFGA, Docker Compose, GitHub Actions (ADRs 0003 to 0007, 0014, 0022).
- **Host**: one host, no availability target (ADR 0003).
- **Repository layout**: services only in this monorepo; no service imports another's source; each builds, tests and starts alone; CI builds only what changed (ADR 0002).
- **Process**: every requirement or decision cites a file and section; a punch-list item applies only in the build step it names.

## Key Decisions

All 29 master ADRs are Accepted and locked by Harry. The table summarises them; the source file in `docs/adr/` wins.

<decisions status="locked">

| ADR | Decision | Status |
|-----|----------|--------|
| 0001 | Microservices: one domain per service, own data, deployed alone, reached only by API and published events | Locked |
| 0002 | One repository (`Outer-Pale/set-piece-project`) for the platform's services and contract packages; chassis and each application in their own repositories; boundaries enforced by tooling | Locked |
| 0003 | GitHub, GitHub Actions, Docker Compose on one host; chassis runtime contract kept (one process, health routes, secrets as files, logs to stdout) | Locked |
| 0004 | PostgreSQL, a database and roles per service, one shared server | Locked |
| 0005 | Node.js 26 and Fastify through the chassis | Locked |
| 0006 | Kong as gateway (3.9.x, DB-less); identity work stays in the platform's `edge-auth` service | Locked |
| 0007 | Apache Kafka for asynchronous events, single node, no ZooKeeper | Locked |
| 0008 | gRPC only as an exception for high-throughput internal calls, behind a measurement test | Locked |
| 0009 | Sagas coordinated by orchestration; no choreography | Locked |
| 0010 | Transactional outbox published by Debezium through Kafka Connect | Locked |
| 0011 | CQRS read models for cross-service queries; each states staleness and a rebuild path | Locked |
| 0012 | Token validation at the gateway with OAuth 2 and OpenID Connect; `edge-auth` issues a short-lived internal token | Locked |
| 0013 | YAML configuration, validated environment overrides, secrets only from files under `/run/secrets/` | Locked |
| 0014 | Keycloak as identity provider; services never talk to it | Locked |
| 0015 | No service registry: discovery by Compose name; declarations are generated files read by the release step | Locked |
| 0016 | OpenTelemetry with an OTLP Collector | Locked |
| 0017 | Structured JSON logs to stdout with fixed fields; audit built from events, not logs | Locked |
| 0018 | Metric monitoring: per-service measures, targets as Prometheus-format rule files, viewed in Grafana | Locked |
| 0019 | GrowthBook (self-hosted) for feature flags, wrapped once by the chassis | Locked |
| 0020 | Circuit breaker on calls to other services, on by default for every target (Harry, 30 Nov 2026); starting thresholds 50% failures over at least 20 calls in 10 s, open 5 s (finding S-1, Harry 1 Dec 2026) | Locked |
| 0021 | Tenancy: tenant from the verified token, tenant id leading keys, row-level security; one organisation per deployment for now | Locked |
| 0022 | OpenFGA decides every permission; checks that cannot be made are refused | Locked |
| 0023 | REST with JSON as the API style, with the listed conventions | Locked |
| 0024 | React and Vite single-page front end | Locked |
| 0025 | CloudEvents-based event contract, JSON Schema in contract packages, additive-only within a version | Locked |
| 0026 | Five-layer testing strategy (unit, integration, contract, conformance, end to end) | Locked |
| 0027 | Semantic versions; chassis released as packages; images tagged by content and signed; one shared workflow | Locked |
| 0028 | Chassis-supplied alive and ready routes; graceful drain on stop | Locked |
| 0029 | Alerts defined and sent by Grafana, rules as files; one check from outside the host | Locked |

</decisions>

Decisions about the roadmap itself:

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| One phase per epic, E03 to E09, from §6 (30 Nov 2026) | Copied the old epic plan | ⚠️ Revisit: replaced 1 Dec 2026 by a roadmap GSD derives from requirements |
| Phases derived from v1.0 requirements; §6 and epic specs are reference (Harry, 1 Dec 2026) | GSD's requirements-first method | Pending |
| Chassis work is planned inside the phase that needs it (Harry, 1 Dec 2026) | The old chassis issue lists were canceled | Pending |
| The platform stack is code that runs on any Docker host; checks run in CI or a cloud session, the host only for capacity and deploys (Harry, 7 Dec 2026) | No hand-installed services; checks need no host availability | Pending |
| Go/no-go stops for Harry where a phase retires a major risk | Carried from the gates G1 to G4 idea | Pending |
| Phase 1 keeps the Kafka, Debezium and Keycloak-token probes K-3 to K-5 as risk spikes (PLAT-06) (Harry, 1 Dec 2026) | Retire those risks before chassis code | Pending |
| AUTHZ-05 stays blocked; Harry rules on 4.5b or waives it when Phase 5 is planned (1 Dec 2026) | OUT-5 is archived | Pending |
| PRD requirements deferred, not mapped | Mostly lack acceptance criteria; product build comes after the skeleton | Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries. After each phase: move validated requirements, record new decisions, check "What This Is" still holds. After each milestone: full review.

---
*Last updated: 2026-12-01 at the start of milestone v1.0*
