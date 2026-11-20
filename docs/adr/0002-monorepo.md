# ADR 0002 · Monorepo

## Status

- **Status:** Accepted, 19 Nov 2026
- **Level:** Architecture
- **Serves:** S-9, S-10 · **Within:** C-1, C-2
- **Reversal cost:** Medium. Splitting a repository later is mechanical, but build tooling and release habits form around the choice.
- **Chassis records affected:** none. Chassis ADR 0003 (T-3, T-5, T-7, T-8) and chassis ADR 0019 already assume it.

## Context

Services (ADR 0001) can live in one repository or in one each. One builder changes several platform services together most of the time, so a change that crosses services should be one reviewable change. A shared repository removes the wall between services, so tooling has to put it back.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| A repository per service | The repository enforces the boundary | Every shared change is several coordinated changes and versions |
| **One repository for the platform's services** | A change across services is one change, tested together. One set of tooling | Boundaries must be enforced by tooling. CI must build only what changed |
| One repository for everything, applications included | Simplest to navigate | Removes the physical separation that the application security boundary relies on |
| The chassis as packages inside the platform repository, published from there for applications | A change to the chassis and to a platform service is one change, which is most changes while both are being designed | The chassis stops having a release of its own. Platform services can reach unpublished chassis code that applications cannot |

## Decision

**The platform's services live in one repository, with their contract packages.** The chassis has a repository of its own, so that platform services and applications take it the same way: as published, versioned packages. Each application has a repository of its own.

### Rules

| ID | Rule |
|---|---|
| R-02.1 | The platform repository holds platform services, their contract packages, the shell (ADR 0024) and its package for screens, the release set and the tools that generate and apply it (ADR 0028), and documents. It holds no application and no chassis source |
| R-02.2 | A service MUST NOT depend on another service's package. It may depend on another service's contract package |
| R-02.3 | Each service has its own version, its own image and its own entry in the generated Compose files (ADR 0028) |
| R-02.4 | CI builds and tests only what a change affects |
| R-02.5 | Platform services MAY release together but MUST each stay deployable alone. A change that forces two services to deploy at the same moment breaks ADR 0001, with one stated exception: the release that moves to a new chassis major moves every service in it (ADR 0028, R-28.19) |
| R-02.6 | Three things pass between an application's repository and the platform's, and nothing else. Down: the packages the platform publishes for an application to build against, which are the services' contract packages and the shell's package for screens (ADR 0024, R-24.4). Down: the apply command, with the generator inside it, and the release set, which an application's CI fetches to generate and start its own services alone (ADR 0028, R-28.13). Up: the application's versioned bundle, which the platform repository pins (ADR 0028, R-28.14) |

## Consequences

- **Positive:**
  - One change, one review, one test run for work that crosses services.
  - One dependency list and one place to look.
- **Negative:**
  - The boundary is only as strong as FF-01.1 and FF-02.1.
  - Services can drift into releasing together, which hides coupling.
  - While the chassis and the first services are designed together, a change that touches both crosses two repositories and a published version. That is the cost this record rejects for services, taken on for the chassis.
  - Applications live elsewhere, so a release collects their declarations and their screens from their own repositories (ADRs 0015, 0024 and 0028). While every application is first-party (C-6), that is work for a boundary FF-01.1 would enforce inside one repository.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-02.1 | R-02.2: no service's `package.json` lists another service; only contract packages | Script over the workspace manifests, on every pull request | Block |
| FF-02.2 | R-02.1, R-02.3, R-02.6: every service folder has its own version and Dockerfile; the top level holds only what R-02.1 lists; every application in the manifest is pinned by digest; an application's packages depend on nothing of the platform's but its published packages | Script, on every pull request | Block |
| FF-02.3 | R-02.5: a release that changes one service can be deployed with every other service left at its previous version. The release that moves to a new chassis major is exempt (ADR 0028, R-28.19) | Release test: deploy the changed image alone, then run the smoke tests | Block the release |

### Rules with no check

- R-02.4 is about build time. Breaking it costs minutes, not correctness, and what a build takes is seen on every pull request without a check of its own.

### Open questions

- Whether first-party applications, such as the library, live in the platform repository until someone else builds an application. Not taken for now: an application in its own repository proves the boundary early.

### Revisit when

- CI time or boundary violations become a recurring cost.
- A platform service gets an owner other than the platform's builder.
- Changes that cross the chassis and the platform repository dominate the work. Move the chassis in as published packages.
