# Microservice chassis · pattern map

19 Nov 2026, second run. A working note, not authoritative and not maintained: the records in `docs/chassis/adr/` are the source. It is grouped by purpose, the same way as the component diagram shown in the conversation on 19 Nov.

States: **Drafted** means accepted in drafting and still open to change. **Part ruled** means some parts are ruled and the rest proposed. **Proposed** means no ruling. **Missing** means no record.

## Why the design has this shape

Each service is bounded by one domain and owns its own data. That gives independent change and release. It removes the transaction across all the data and the join across all the data. Most patterns below put those back, or make many services behave as one system.

## Layers

| Layer | What it is | Mandatory? |
|---|---|---|
| 1. Architecture choice | Services by domain, each owning its data | Yes |
| 2. Pattern standards | Rules that name no tools. The collaboration standard is a Draft and not binding | Once accepted |
| 3. Chassis | The mechanisms every service needs, as versioned packages | Yes |
| 4. Template | Generates a service on the chassis; its switches turn optional parts on | The way in |
| 5. Platform services | Identity, permissions, registry, edge, broker, audit, tracker | Yes; designed a level up |

## Request path

| Pattern | Problem it answers | Record | State | Still open |
|---|---|---|---|---|
| Remote procedure invocation | A caller that needs the answer now | 0005, 0009 | Drafted | Idempotency storage cannot be built as written (X4). No convention for a request that finishes later (S13) |
| Access token | Passing a verified identity from the edge to each service | 0006 | Drafted | How the edge verifies a floor (M4); the floor is now business logic, so the token's `floor` claim needs the same treatment |
| Access token, onward hops | A token for the next service | 0022 | Proposed | All of it |
| Tenancy (silo, pool, bridge) | Keeping one customer's data from another's | 0007 | Drafted | Chassis tables under row-level security (X13) |
| Circuit breaker, retries, deadlines, bulkheads | One slow service taking others down | 0016 | Drafted | Deadline and retry disagree on 503 (X14) |

## Permissions

| Pattern | Problem it answers | Record | State | Still open |
|---|---|---|---|---|
| Decision point and enforcement point | Decide in one place, enforce in each service | 0008 | Part ruled | Four of the six write rules are proposed. Under interrogation in OUT-5 |
| Relationship-based access (Zanzibar) | Permissions that follow relationships | 0008 | Drafted | OpenFGA cannot make a client read-only by itself |

## Data

| Pattern | Problem it answers | Record | State | Still open |
|---|---|---|---|---|
| Database per service | Services coupled through shared tables | 0010 | Drafted | First-install ordering |
| Aggregate | What changes together, and its version | 0023 | Drafted | No named check for most rules |

## Events

| Pattern | Problem it answers | Record | State | Still open |
|---|---|---|---|---|
| Domain event | Telling others that something changed | 0012, 0023 | Drafted | `scope` is reserved by ruling but not yet written into 0012 |
| Transactional outbox, polling publisher | Publishing exactly when the change commits | 0012 | Drafted | Producer-side set-aside of refused events (S16) |
| Messaging | A channel that does not need both sides up | 0011 | Drafted | A retrying message holds its partition (S2). Commands have no subject they may be published on (X3) |
| Idempotent consumer | The same message twice | 0012 | Drafted | Should park an event with a missing required field (ruled, not applied) |
| API composition | A query across services by asking each owner | 0023 | Drafted | |
| CQRS view | A copy shaped for a query, built from events | 0023 | Drafted | Waiting for your own write is deferred. Broker behaviour when a consumer falls behind is untested |
| Event sourcing | History as the source of truth | none | Optional by ruling | No mechanism until a service opts in |

## Long-running work

| Pattern | Problem it answers | Record | State | Still open |
|---|---|---|---|---|
| Saga | One operation that changes several services | 0013 | Drafted | Isolation measures, semantic locks, a record in each participant (S12) |
| Identity for work with no request | Whose authority a handler or job acts under | 0021 | Part ruled | The actor is ruled. The context, permission checks and system access are proposed |

## Running in production

| Pattern | Problem it answers | Record | State | Still open |
|---|---|---|---|---|
| Microservice chassis, service template | Doing it the same way everywhere | 0004 | Drafted | No check that a template-owned file was edited (S21) |
| Externalized configuration | One build for every environment | 0014 | Drafted | Reload against checksum |
| Service deployment platform | Where services run | 0001 | Drafted | "Portable APIs only" needs restating |
| Health check API | Whether an instance can take work | 0016 | Drafted | Readiness on the broker (X9); a 30 s request against a 20 s drain (X10); relay and consumer liveness (S15) |
| Log aggregation, tracing, metrics | Following one request across services | 0015 | Drafted | The header that carries the correlation id. An alerting path |
| Exception tracking | Grouping and following failures | 0024 | Drafted | The tracker is a platform choice |
| Audit logging | Who did what | 0025 | Drafted | The audit service is a platform choice |
| Service registry, self registration | Which services exist and what they declare | 0020 | Part ruled | What the registry holds, when declarations register, starting when it is down |

## Proof

| Pattern | Problem it answers | Record | State | Still open |
|---|---|---|---|---|
| Service component test, conformance suite | Proving a service follows the rules | 0018 | Drafted | 137 of 284 requirements name no check |
| Consumer-driven contract test | Publisher and consumers agree | 0018 | Deferred | |

## Not patterns, but decided here

Language and tools (0002), topology (0003), supply chain and release (0019).

## Still with no pattern or record

- The lifecycle of personal data across services: erasure and retention in events, views, logs and parked messages (S22).
- What may be logged about a person, and how long logs are kept.

## Using a pattern to steer a decision

Ask of any decision: what goes wrong without it, what pulls in different directions, what the pattern does, what it costs and creates, and what it needs or replaces. A decision that cannot name its pattern is business logic, which belongs above the chassis, or a gap in this map.
