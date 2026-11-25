# ADR 0027 · Release and versioning

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry, on my recommendation. It carries through the parts of chassis ADRs 0004 and 0019 that survive the move to Docker Compose.
- **Reversal cost:** Medium. Version numbers and release habits are easy to state and slow to change once services and callers depend on them.

## Context

Three things are versioned and released: the chassis, which every service depends on; each service; and the platform as a whole, which is a set of services that are known to work together. Without a rule for each, an upgrade is guesswork and a bad release cannot be undone cleanly.

## Decision

- **Semantic versions** for the chassis and for each service. A breaking change, or a changed default, is a new major.
- **The chassis is released as versioned packages** from its own repository (ADR 0002), to GitHub Packages. A service upgrades by raising the version it depends on.
- **The chassis supports its current major and the one before.** Every major comes with an upgrade note and an automated code change where one is possible.
- **Chassis upgrades arrive as pull requests** opened automatically, one per repository.
- **A platform release names the exact version and image of every service in it,** so a known-good set can be restored.
- **Images are tagged by their content, never `latest`.** A Compose file names the exact image.
- **Images are signed** when they are built.
- **Change notes are generated** from the changes merged.
- **GitHub Actions builds, tests and releases** (ADR 0003), with one shared workflow that every service uses.

## Consequences

- **Positive:**
  - Any release can be reproduced, and rolled back by returning to the previous set.
  - A chassis fix reaches every service by a version bump, not by copying code.
  - A service that falls behind is visible.
- **Negative:**
  - Releasing the chassis and then upgrading each service is two steps where a single repository would need one.
  - Supporting two chassis majors means carrying fixes back to the older one.
  - A platform release is only as trustworthy as the tests that ran on that exact set.
- **Against the chassis records:** no deviation in what is versioned and how. The move to Docker Compose removes three things from chassis ADR 0019, which is already flagged:

| Chassis ADR 0019 has | Now |
|---|---|
| Helm charts and a GitOps tool to deliver the platform | Compose files and a release step |
| A policy engine that refuses unsigned images when they start | Nothing enforces signatures at start. Images are still signed, and the release step can check them before deploying |
| A signed list of each service's version and image | Kept. This is the platform release |

- **Fastify:** no plugin applies. Release is build tooling, not part of a service.

### Still open

- How a release reaches the host: the exact release step for Docker Compose.
- How a database migration is ordered against a deploy, and how it is undone.
- Whether the release step refuses an unsigned image.

### Revisit when

- Coordinating chassis releases with service upgrades costs more than the separation is worth. Moving the chassis into the monorepo was left possible by ADR 0002.
