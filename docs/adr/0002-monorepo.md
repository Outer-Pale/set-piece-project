# ADR 0002 · Monorepo

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry, who ruled the same day that the monorepo holds the platform's services only. On 30 Nov 2026 Harry named `Outer-Pale/set-piece-project` as that repository.
- **Reversal cost:** Medium. Splitting a repo later is mechanical, but build tooling and release habits form around the choice.

## Context

Microservices (ADR 0001) can live in one repository or in one repository each. One repository per service gives the strongest separation and the most overhead: a version to coordinate for every shared change. One repository for everything makes a change across services a single reviewable change, and needs tooling so that it does not behave like one big program.

## Decision

**The platform's services live in one repository,** `Outer-Pale/set-piece-project`, with their contract packages. The chassis has a repository of its own, and each application has a repository of its own.

## Consequences

- **Positive:**
  - A change that touches several services is one change, reviewed and tested together.
  - One set of tooling, one dependency list, one place to look.
- **Negative:**
  - Boundaries between services must be enforced by tooling, because the repository no longer enforces them. Chassis ADR 0003 rule T-7 already requires that: no service imports another's source, and each builds, tests and starts alone.
  - Continuous integration must build and test only what changed.
  - Services can drift into releasing together, which hides coupling. Chassis ADR 0003 rule T-8 guards against it.
- **Against the chassis records:** no deviation. Chassis ADR 0003 puts the platform's services in one repository, each application in its own (T-3, T-5) and the chassis in its own. Chassis ADR 0019 publishes the chassis as versioned packages from that repository. All of that stands.
- **Two options not taken:** putting the chassis in the monorepo, and putting first-party applications in it. Both remain possible later without changing this record's decision for the platform's services.
