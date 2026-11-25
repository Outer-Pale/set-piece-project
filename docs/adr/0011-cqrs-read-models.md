# ADR 0011 · CQRS with read models for queries across services

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry, who confirmed the same day that a plain lookup by id may still be a direct call.
- **Reversal cost:** Medium. A read model can be dropped and rebuilt, but the events that feed it must carry enough to build it, and that is fixed when the events are designed.

## Context

Each service has its own database (ADR 0004), so no query can join two services' data. A screen that lists one service's records filtered or sorted by another's needs a different answer. There are two patterns:

| Pattern | How it works | Strength | Weakness |
|---|---|---|---|
| [API composition](https://microservices.io/patterns/data/api-composition.html) | Ask each owning service through its API and join the answers in memory | Nothing to store or keep current | Slow or impossible when filtering or sorting on another service's data. Fails when an owner is down |
| **[CQRS](https://microservices.io/patterns/data/cqrs.html)** | Keep a read model: a copy shaped for the query, kept current from the owners' events | Any query shape. Works while an owner is down. Fast | A second copy that can be stale. It needs a feed, a way to rebuild, and care over who may see what |

## Decision

**A query that needs data from more than one service is answered from a read model,** built and kept current from the owning services' events (ADR 0007, ADR 0010).

**A plain lookup of one record from one other service, by its id, may be a direct call to the owner.** It is not a query across services. A read model is used once the query filters, sorts, joins, or must work while the owner is down.

## Consequences

- **Positive:**
  - Any screen can be built, whatever it filters or sorts on.
  - A service keeps answering when the services it depends on are down.
  - Reads do not load the owning services.
- **Negative:**
  - A read model is behind its source, by a little or a lot. Every one has to say how stale it may be, and callers must be written for that.
  - Each read model needs a rebuild path, because Kafka keeps events for a limited time unless the topic is compacted.
  - A read model holds another service's data, so it must still check permission on it (chassis ADR 0023, rule Q-6).
  - More tables, more consumers, more to watch.
- **Against the chassis records:** a small deviation.
  - Chassis ADR 0023 (part 23.4) already provides the read model, under the name "view": the helper, the rule that an old event never overwrites a newer one, tombstones for deleted rows, and the rebuild from the owner's snapshot route.
  - It makes API composition the default and a view the exception, used on stated conditions. This record turns that round: the read model is the answer for a query across services. With the lookup rule above, the two differ only in emphasis, because the chassis record's conditions for a view are the same cases.
  - With Kafka, a compacted topic is a second way to rebuild a read model, beside the snapshot route.
- **Fastify:** no plugin applies. A read model is tables in the service's own database and a consumer that fills them. The query route that serves it is an ordinary Fastify route.

### Revisit when

- Read models are being built for lookups a direct call would have served. Tighten the test for when one is needed.
- A screen must show the caller's own write at once. Chassis ADR 0023 deferred that.
