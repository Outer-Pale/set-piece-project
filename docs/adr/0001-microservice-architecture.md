# ADR 0001 · Microservice architecture

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry.
- **Reversal cost:** **High.** Every other decision here and in the chassis follows from it.

## Context

The platform has to carry several domains (identity, permissions, resources, events and more) and applications that are added later, some written by other people. The alternatives are one deployable (a monolith, or a modular monolith) or many small deployables.

## Decision

**The platform is built as microservices.** Each service is bounded by one domain, owns its data, is deployed by itself, and is reached only through its API and its published events ([microservice architecture](https://microservices.io/patterns/microservices.html)).

## Consequences

- **Positive:**
  - A service can change and release without the others.
  - A fault or a security breach is contained to one service.
  - Applications by other people fit the same shape as the platform's own services.
- **Negative:**
  - No transaction and no join across services. Sagas, events and views put those back, at a cost.
  - More to run, observe and secure than one deployable.
  - Every service needs the same cross-cutting behaviour, which is why the chassis exists.
- **Against the chassis records:** no deviation. This is what chassis ADR 0003 (service topology) already assumes, and the reason for chassis ADR 0004 (the chassis and template).
