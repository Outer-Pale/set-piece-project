# ADR 0011 · CQRS with read models for queries across services

## Status

- **Status:** Accepted, 19 Nov 2026
- **Level:** Architecture
- **Serves:** S-1, S-2, S-5 · **Within:** C-3
- **Reversal cost:** Medium. A read model can be dropped and rebuilt, but the events that feed it must carry enough to build it, and that is fixed when the events are designed.
- **Chassis records affected:** 0023 (the read model becomes the default answer; API composition becomes the exception).

## Context

Each service has its own database (ADR 0004), so no query can join two services' data. A screen that lists one service's records filtered or sorted by another's needs a different answer.

### Options considered

| Option | How it works | Strength | Weakness |
|---|---|---|---|
| [API composition](https://microservices.io/patterns/data/api-composition.html) | Ask each owning service through its API and join the answers in memory | Nothing to store or keep current | Slow or impossible when filtering or sorting on another service's data. Fails when an owner is down |
| **[CQRS](https://microservices.io/patterns/data/cqrs.html)** | Keep a read model: a copy shaped for the query, kept current from the owners' events | Any query shape. Works while an owner is down | A second copy that can be stale. It needs a feed, a rebuild path and its own permission checks |

## Decision

- **A query that needs data from more than one service is answered from a read model,** kept current from the owning services' events.
- **A lookup of one record from one other service, by its id, may be a direct call to the owner.** A read model is used once the query filters, sorts or joins, or must work while the owner is down.

### Rules

| ID | Rule |
|---|---|
| R-11.1 | A read model is tables in the reading service's own database, filled by a consumer of the owner's state events (ADR 0025) |
| R-11.2 | The consumer applies an event only if its version is higher than the one held for that thing (ADR 0025, R-25.8) |
| R-11.3 | Every read model states how stale it may be, and reports its age as a metric (ADR 0018) |
| R-11.4 | **Every service that publishes state events serves a snapshot route for them, which the chassis provides:** the current state of its things with their versions, including every thing that was deleted, whose id and last version the owner keeps for good. It answers in every schema version of the state that is still published (ADR 0025, R-25.5), and for one thing by id as well, and for the relationships a service has asked for, each with the number of the last grant or revoke whose own change committed, never that of a revoke which is only noted (ADR 0022, R-22.8). A new reader therefore needs no change to the publisher (S-9). The route is for services acting as themselves, any that declares the call (ADR 0029, R-29.9). The consumer notes the end of the topic before it asks, and reads the topic from there afterwards. Event topics are not compacted in the first release, so the route is the one way to rebuild |
| R-11.5 | A read model can be rebuilt from empty at any time, and says so while it is rebuilding. The consumer's record of what it has seen belongs to the read model and starts empty with it, and so do its parked events |
| R-11.6 | A read model holds another service's data, so every row returned from it has passed a permission check for the caller (ADR 0022), on each owner's thing whose fields the row carries: a file shown with its project's name is checked against both. The reading service never writes permissions for it |
| R-11.7 | A read model carries the tenant and is under row-level security like any other table (ADR 0021) |
| R-11.8 | A delete in the owner removes the row from every read model, through a state event with a deleted marker. The read model keeps the deleted thing's version for good, one small row per thing, so a re-read can never bring it back, however old the row that is sent again (ADR 0010, R-10.4) |

## Consequences

- **Positive:**
  - Any screen can be built, whatever it filters or sorts on.
  - A service keeps answering when the services it depends on are down.
  - A read model can be rebuilt at any time (R-11.5). Whether reads continue from the old copy meanwhile is the service's choice; no availability is promised (C-4).
- **Negative:**
  - A read model is behind its source. Callers must be written for that, and a person may not see their own write at once.
  - More tables, more consumers, more to watch.
  - R-11.4 is an API every publishing service must keep, for consumers it does not know.
  - R-11.6 is where S-2 can fail: a copy that forgets to check permission leaks another service's data.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-11.1 | R-11.2: replaying a read model's events in a shuffled order with duplicates gives the same rows as replaying them in order | Property test in the chassis's test kit, run once in the chassis and once for each read model, on every pull request | Block |
| FF-11.2 | R-11.4, R-11.5, R-11.8: a read model rebuilt from the owner's snapshot route, while new events keep arriving and after an old event for a deleted thing is delivered again, ends with the same rows as one that was never rebuilt; a read model added after the topic has dropped its oldest records holds every thing, including one unchanged since before them | `python docs/adr/evidence/models/snapshot_rebuild.py` for the order of the two steps in R-11.4. Runnable now. Then an integration test per read model, on every pull request | Block |
| FF-11.3 | R-11.6, S-2: on a fixture with two floors, a project and a person outside it, whose work holds strings found nowhere else, that person gets nothing of the project's from any route that reads the read model, and none of those strings in any response, including in a row of something they may see that carries a field of something they may not | Conformance test with real OpenFGA, per service that holds a read model, on every pull request. The routes driven are the running router's, and the test fails if they differ from the service's API document | Block |
| FF-11.4 | R-11.1, R-11.3, R-11.7: every declared read model has a staleness limit and an age metric, lives in the reading service's own database, and passes the tenancy checks in FF-21.1 | Script over the generated declarations (ADR 0015) | Block |
| FF-11.5 | R-11.8: a deleted thing is gone from the read model after its deleted event | Integration test per read model | Block |

### Revisit when

- Read models are being built for lookups a direct call would have served.
- A screen must show the caller's own write at once.
