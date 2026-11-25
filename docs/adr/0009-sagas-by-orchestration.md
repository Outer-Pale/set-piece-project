# ADR 0009 · Sagas, coordinated by orchestration

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry, who confirmed the same day that orchestration is used for every saga.
- **Reversal cost:** Medium. Each saga is written against the style chosen, and sagas in flight belong to the engine that runs them.

## Context

Each service has its own database (ADR 0004), so one business operation that changes several services cannot be one transaction. The pattern for this is a saga: a sequence of local transactions, each with a way to undo it if a later step fails ([saga](https://microservices.io/patterns/data/saga.html)).

A saga is coordinated in one of two ways:

| Style | How it works | Strength | Weakness |
|---|---|---|---|
| Choreography | Each service reacts to the previous service's event | No extra component | The flow is spread across services. Hard to follow, hard to time out, easy to make circular |
| **Orchestration** | One orchestrator tells each participant what to do and waits for the reply | The whole flow is in one place: its steps, its undo steps, its timeouts | One more component, and something must keep the orchestrator's state |

## Decision

- **An operation that changes data in more than one service is a saga.**
- **Every saga is coordinated by orchestration.** Choreography is not used, however small the saga. One style, one way to write a saga.

## Consequences

- **Positive:**
  - Every saga reads the same way and lives in one place.
  - Timeouts, retries and undo steps are applied to the whole flow, not rebuilt in each participant.
  - No rule is needed for when a saga has outgrown choreography.
- **Negative:**
  - Every saga needs an orchestrator that keeps its state through a crash, even a two-step one.
  - The service that owns the orchestrator knows about every participant.
  - Sagas are not isolated from each other: two running at once can see each other's half-finished work. Each saga still has to say how it guards against that.
- **Against the chassis records:** a small deviation, and it makes things simpler.
  - Chassis ADR 0013 allows choreography for a saga with at most three participants and a straight-line flow, and uses orchestration for the rest. Under this record, orchestration is used for all of them, and the three-participant test goes.
  - Chassis ADR 0013 runs orchestrated sagas on DBOS, added to a service only when it has a saga. That stands. This record does not name an engine.
  - The orchestrator's commands and the participants' replies travel through the outbox to the command channels ruled on 19 Nov, now on Kafka (ADR 0007).
- **Fastify:** no plugin applies. The orchestrator is a library inside the service, not part of the HTTP server.

### Still open in the chassis

The second design review found that the chassis records do not yet give sagas a guard against half-finished work, a record in each participant so a late request is refused, or a way to tell the caller the outcome of a saga that finishes later (findings S12 and S13). Choosing orchestration does not settle those.

### Revisit when

- Two-step sagas are common and the orchestrator's cost outweighs its clarity. Allow choreography for them again.
- The engine in chassis ADR 0013 fails its checks on Node.js 26.
