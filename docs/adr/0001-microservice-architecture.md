# ADR 0001 · Microservice architecture

## Status

- **Status:** Accepted, 19 Nov 2026
- **Level:** Architecture
- **Serves:** S-2, S-9 · **Within:** C-1, C-3, C-6
- **Reversal cost:** High. Data ownership and every other record here follow from it.
- **Chassis records affected:** none. It is what chassis ADRs 0003 and 0004 assume.

## Context

The platform carries several domains (identity, permissions, files and objects, and more) and applications that are added later, some eventually written by other people. It is built by one person working with coding agents (C-1) and runs on one host (C-3).

The forces, using the microservices.io frame of what pulls a system apart and what holds it together ([dark energy and dark matter](https://microservices.io/post/microservices/2021/11/30/dark-matter-dark-energy.html)):

| Force | Present? | Effect |
|---|---|---|
| Security boundary | Strong. Applications are separate from the platform, and the platform holds identity, grants and audit | Applications must be separate deployables |
| Agent working set | Strong. An agent changes a small codebase with one API more safely than a large one | Favours small, bounded codebases |
| Team autonomy | Absent. One builder | No pull to split |
| Different scaling or availability | Weak at 250 people | Rarely justifies a split |
| Operating cost | Strong. One operator, one 16 GB host | Penalises every extra deployable |

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| Modular monolith, applications separate | One process for the platform. Function calls, joins and transactions between modules | Boundaries hold only as long as lint rules do. One fault stops everything. One large codebase for agents |
| **Services bounded by domain** | Process and data isolation where security needs it. Small codebases. The same shape for platform services and applications | A distributed system from day one: no join or transaction across services, more to run and observe |
| A service per capability | Maximum isolation | Distributed-system cost on every interaction, with no force to justify most splits |

## Decision

**The platform is a set of services, each bounded by one domain.** A service owns its data, is deployed by itself, and is reached only through its API and its published events ([microservice architecture](https://microservices.io/patterns/microservices.html)).

### Rules

| ID | Rule |
|---|---|
| R-01.1 | A service is one domain. It MUST name the domain and the terms it owns in its declarations (ADR 0015) |
| R-01.2 | A service MUST own its data. No other service reads or writes it (ADR 0004) |
| R-01.3 | A service is reached only through its versioned API (ADR 0023) and its published events (ADR 0025). No shared tables, files or in-process calls |
| R-01.4 | A service MUST build, test, start and deploy alone. One release is the stated exception: the one that moves the platform to a new chassis major moves every service in it (ADR 0028, R-28.19) |
| R-01.5 | A new service, or a split inside a domain, MUST name the force that justifies it: a security boundary, a different scaling profile, failure isolation, or a separate domain language. "It is a different feature" is not a force |
| R-01.6 | A synchronous call chain SHOULD be at most one hop past the first service. Deeper needs go through events or a read model (ADR 0011) |
| R-01.7 | Services MUST NOT share code other than the chassis and published contract packages. No shared domain library |
| R-01.8 | **An application is one package of screens, with whatever services it needs, built on the chassis from the same template as a platform service.** It may have no service of its own. Every rule for a service applies to the ones it has. It lives in its own repository (ADR 0002) and joins the platform as a pinned bundle (ADR 0028, R-28.14) |

## Consequences

- **Positive:**
  - A service can change and release without the others.
  - A fault is contained to one service. A breach is contained only as far as ADR 0029 states, which is not far while every service shares one OpenFGA key (R-29.10, R-29.11).
  - Applications fit the same shape as the platform's own services.
  - R-01.5 keeps the count low, which is what the host can carry (ADR 0003).
- **Negative:**
  - No transaction and no join across services. Sagas (ADR 0009), events (ADR 0007) and read models (ADR 0011) put those back, at a cost.
  - More to run, observe and secure than one deployable.
  - Every service needs the same cross-cutting behaviour, which is why the chassis exists.
  - For one builder on one host this is the more expensive option. The cost is accepted for the isolation and the small codebases.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-01.1 | R-01.3, R-01.7: no file in one service imports from another service's folder; only contract packages cross | dependency-cruiser `forbidden` rule, on every pull request | Block |
| FF-01.2 | R-01.4: each service starts and passes its smoke test with only its own database and the shared infrastructure running | Per-service CI job | Block |
| FF-01.3 | R-01.1, R-01.5: every service's declarations name a domain and, for a split, a force. The script checks that they are present, not that they are good | Script over the generated declarations (ADR 0015), on every pull request | Block |
| FF-01.4 | R-01.6: the declared call graph has no synchronous path longer than one hop past the first service | Script over the generated declarations, on every pull request | Warn |
| FF-01.5 | R-01.2, R-01.5: a new service owns data nobody else owns, and the force named for it is real | Review checklist, when a service is added | Review |
| FF-01.6 | R-01.8: an application's repository holds services generated from the template and exactly one screens package, and passes every service check in this folder | The template's own CI, in the application's repository | Block |

### Revisit when

- Two services always change and deploy together. Merge them into one domain.
- The host cannot carry the number of services (ADR 0003, R-03.2).
