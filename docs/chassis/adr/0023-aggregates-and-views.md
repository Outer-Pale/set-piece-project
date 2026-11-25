# ADR 0023 · Aggregates and views

> **Superseded by** master ADRs 0007 and 0015, in part. Recorded 25 Nov 2026, in E01 build step 0.
>
> - **No longer stands:** NATS stream positions, and "registered subscribers".
> - **Replaced by:** master ADR 0007: partition offsets, with log compaction as an option for rebuilding a view. Master ADR 0015: subscribers are declared in the generated files.
> - **Still stands:** `trx.change`, every change published, version numbering, payload kinds and the view helper.
> - **Read with:** the E01 design checkpoint, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, sections 1.2 and 4.2. Where this record and the checkpoint differ, the checkpoint wins.

## Status

- **Status:** Proposed, 19 Nov 2026. Accepted in drafting on 19 Nov 2026: Harry ruled 23.2 (every change to an aggregate is published), then accepted 23.1 and 23.3 to 23.6 as drafted. Not final, because the whole chassis design is work in progress. Written after the review of the collaboration standard (findings S8, S9, S10, S11 and S17).
- **Flagged for rework:** 19 Nov 2026. Master ADR 0007 (`docs/adr/`) chose Apache Kafka over NATS JetStream. Stream positions become partition offsets, and log compaction becomes an option for rebuilding a view. Not yet reworked. Also, master ADR 0015 withdrew the service registry: "registered subscribers" means subscribers declared in the generated files.
- **Amended:** 19 Nov 2026, by Harry's rulings on the independent review: I12, a deleted view row leaves a tombstone; I17, a commit that changed an aggregate and published nothing fails, and data migrations go through a helper; I8, a view checks permission on the owner's types; I9, a rebuild runs once per tenant.
- **Batch:** 5 (cross-cutting, from the 18 Nov review)
- **Chassis package:** `@outer-pale/chassis-db` (the aggregate helper, mandatory), `@outer-pale/chassis-events` (payload kinds, the snapshot query), and a new optional `@outer-pale/chassis-views` (the view helper)
- **Reversal cost:**
  - **High for version numbering and payload kinds**, because events are stored and replayed, and every consumer is written against them.
  - Medium for the view helper. Views can be dropped and rebuilt.

## Context

Each service owns its data (ADR 0010). That removes the join across services. Two questions follow, and no record answers them:

1. **Inside a service:** what is the unit that changes together, and how is each change numbered? ADR 0009 C-1 uses "the aggregate version" for `ETag` and `If-Match`. ADR 0012 O-3 puts the same number on events. Neither says where the number comes from, and no chassis package provides it (finding S9).
2. **Across services:** how does one service show data that another owns? The example is an order history service: it owns no orders, but must list them, filter them and stay available when the orders service is down.

The collaboration standard (Draft, not binding) gives rules for both: aggregates in §3.2, payload kinds in §4.6, catching up in §4.7, and queries across services in §8. It names two patterns for the second question ([API composition](https://microservices.io/patterns/data/api-composition.html) and [CQRS](https://microservices.io/patterns/data/cqrs.html)).

Three facts shape the details:

- **A view needs domain events, not event sourcing.** The outbox (ADR 0012) already publishes events. Event sourcing requires views, but views do not require event sourcing.
- **Events are kept for 30 days** (ADR 0011). A view that is new, or has been dropped, cannot be rebuilt from events alone.
- **A consumer can only detect a missing event if the numbers it receives have no gaps** (finding S8). ADR 0012 N-4 holds a key and alerts on a gap, so a false gap stops a healthy stream.

This record covers the chassis only. Which services exist, such as order history, is decided a level up.

### Decision drivers

1. One number per aggregate serves `ETag`, `If-Match`, `aggregateversion` and view updates
2. A consumer can tell a duplicate, an old event and a missing event apart
3. A view can always be rebuilt, and a rebuild comes out the same
4. Works the same whether the owning service is event-sourced or not
5. A service that needs no views carries no view code

## Decision

### 23.1 The aggregate and its version

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. A chassis helper over the service's own tables** | One implementation of the version check. The table stays plain SQL (ADR 0010). The helper can make the outbox write follow the versioned update, which is what keeps events in order | The chassis owns a small data-access convention |
| B. Each service writes the version check by hand | Nothing to build | Every service repeats the same statement. One that gets it wrong breaks `If-Match` and event order without any error |
| C. A repository layer or an ORM | Familiar to some | ADR 0010 chose plain SQL through Kysely. A second data-access style |

**Decided (Harry, 19 Nov 2026): A.**

| Rule | Detail |
|---|---|
| A-1 | An aggregate is one root table, declared to the chassis with its type name. The root row carries `version bigint not null`, starting at 1 |
| A-2 | Every change goes through `trx.change(aggregate, id, expectedVersion, fn)`. The version check and the increment are one SQL statement. A mismatch is a retryable conflict, which the HTTP layer returns as 412 (ADR 0009 C-2) |
| A-3 | `trx.publish` takes the value `trx.change` returns. An event therefore cannot be written before the versioned update, and is written while that row is locked. This is what gives per-aggregate order (ADR 0012) |
| A-4 | A delete is a change. It takes the next version, so consumers can order it |
| A-5 | A transaction changes one aggregate. Changing two is allowed only with a written reason (standard §3.2 rule 1) |
| A-6 | The chassis fails a commit in which `trx.change` ran and no event was published for it. `trx.change` allows several events for one change, each taking the next version (V-1) (ruled 19 Nov, I17) |
| A-7 | A data migration or backfill that changes aggregate rows goes through a chassis helper, which bumps the version and publishes the event. A plain SQL migration may change structure, not aggregate data (ruled 19 Nov, I17) |

### 23.2 Version numbers on events

Harry's direction (18 Nov) is that numbers have no gaps and the database refuses two writers at the same number.

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. Every change to an aggregate publishes an event, numbered by the row's version** | One number everywhere: the row, the `ETag` and the event. No gaps by construction. Matches Harry's direction | Changes that no other service needs are still published |
| B. Number only the published events | Publishes less | The event number is no longer the row version, so it no longer matches the `ETag` |
| C. Publish some changes, and add a `previousversion` attribute | Publishes less and keeps one number | One more permanent envelope attribute. Consumers check two numbers |

**Decided (Harry, 19 Nov 2026): A.** Every change to an aggregate is published. C is the fallback if publishing every change proves too noisy.

| Rule | Detail |
|---|---|
| V-1 | Each event of an aggregate takes the next version. A change that emits two events takes two versions |
| V-2 | The outbox has a unique index on `(tenant_id, aggregate type, aggregate id, aggregate_version)`. A second writer at the same number is refused by the database |
| V-3 | The counter lives on the aggregate's row, not in the outbox, because outbox rows are pruned after 7 days (ADR 0012) |
| V-4 | A consumer that tracks an aggregate's versions subscribes to every event type of that aggregate and ignores the types it does not handle. Otherwise it sees gaps that are not gaps |
| V-5 | These rules apply to every service that publishes events, event-sourced or not |

### 23.3 Payload kinds

A view can hold only what events carry. So each event type states which kind it is.

| Rule | Detail |
|---|---|
| P-1 | Each event type declares its kind in the service's declarations (ADR 0020, `events`): `notification` (ids and a little context) or `state` (the fields consumers need) |
| P-2 | A `state` event carries the aggregate id, its version, and the aggregate's full consumer-visible state. A delete is a `state` event with a deleted marker |
| P-3 | An aggregate that any view is built from publishes `state` events. The registry can check this, because it holds both the publisher's kinds and the subscribers |

### 23.4 Queries across services

| Option | Use it when |
|---|---|
| **API composition** (the default): ask each owner through its API and join in memory | The caller may call each owner, each owner has a query that returns what is needed, and the caller can fail or degrade when an owner is down |
| **A view**: a copy shaped for the query, built from the owners' events | The query filters or sorts on another service's data, the join would be large, the query must work while an owner is down, or the caller may not call the owner |

**Decided (Harry, 19 Nov 2026): both, chosen per query by these conditions** (standard §8.1). Composition needs no new chassis code: it uses the outbound client with deadlines and retries (ADR 0009, ADR 0016).

The view helper, in `@outer-pale/chassis-views`:

| Rule | Detail |
|---|---|
| Q-1 | `defineView({ from, table, apply })` subscribes to the owner's events and runs `apply` in a transaction |
| Q-2 | Each view row stores the source aggregate's id and the version last applied. An event whose version is not newer is skipped. This replaces the inbox for views (ADR 0012 N-2) |
| Q-3 | A deleted marker turns the row into a tombstone that keeps its version, so a late or repeated earlier event cannot bring the row back. Tombstones are pruned after the stream's retention (ruled 19 Nov, I12) |
| Q-4 | A view is written only by the service that owns it |
| Q-5 | A view never reads another service's database |
| Q-6 | A view's owner checks permission on the copied data against the owning service's types. It may check those relations and never write them (ADR 0008, Z-2) (ruled 19 Nov, I8) |

### 23.5 Rebuilding a view and falling behind

| Option | Benefits | Drawbacks |
|---|---|---|
| A. Keep events for ever | A rebuild is a replay | Storage grows without limit. A long replay for a large history |
| **B. Each owner offers a snapshot query, and the view applies only what is newer** | Bounded storage. Rebuild time follows the number of aggregates, not the length of history | Each owner must offer the query. The consumer must be allowed to call it |
| C. Keep only the latest event per aggregate in the broker | No snapshot query | Needs broker settings per stream. Not confirmed on NATS JetStream |

**Decided (Harry, 19 Nov 2026): B.**

| Rule | Detail |
|---|---|
| R-1 | The chassis gives every aggregate with `state` events a snapshot route: pages of current rows, each with its version. Only services registered as subscribers may call it This is the one call a view's owner may make to the data's owner |
| R-2 | A rebuild notes the stream position, loads the snapshot into a new table, then applies events from the noted position. Q-2 makes the overlap harmless. The new table replaces the old one when it has caught up A rebuild runs once per tenant, through the chassis helper (ADR 0021, 21.4) |
| R-3 | On start, and on a timer, the chassis compares each consumer's position with the oldest message the stream still holds. If the consumer has fallen behind, the view is marked stale, an alert fires and a rebuild starts |
| R-4 | A gap on one aggregate (ADR 0012 N-4) is healed by reading that one aggregate from the owner's snapshot route |

### 23.6 How stale a view may be

| Rule | Detail |
|---|---|
| T-1 | Each view states how stale it may be. The chassis reports each view's age as a metric and alerts when it passes the stated limit (ADR 0015) |
| T-2 | Waiting for a view to catch up with the caller's own write is **not built yet**. The command already returns the new version as an `ETag`, so it can be added later without changing events |

## Consequences

- **Positive:**
  - One number means the same thing in the API, on events and in views.
  - A missing event is detectable, and a healthy stream is never held for a false gap.
  - Any view can be dropped and rebuilt, with bounded storage.
  - Event sourcing stays a choice. Nothing here depends on it.
  - A service with no views carries no view code.
- **Negative:**
  - Every change to an aggregate is published, needed or not.
  - Every owner whose data feeds a view must offer a snapshot route.
  - The chassis gains a data-access convention and one more package.
  - A view is a second copy that can be stale. Callers must be written for that.
- **Changes to other records, made on 19 Nov 2026:** ADR 0004 4.2 (a new optional package); ADR 0009 C-1 and C-2 and ADR 0012 O-3 (the version comes from `trx.change`); ADR 0012 12.2 (the unique index) and N-4 (healing a gap); ADR 0020 20.1 (`events` gains the payload kind); ADR 0015 (view age). The collaboration standard's §4.5 rule 3 would name option A.

### Confirm in the walking skeleton

- Two writers at the same version: one is refused.
- An event cannot be published without going through `trx.change`.
- A view receives each event twice and out of order, and comes out the same.
- A view is dropped and rebuilt from the snapshot route, and matches the original, deleted rows included.
- A consumer left behind the stream's oldest message is reported and rebuilt, not skipped. What JetStream does in this case has not been tested.
- With the owner stopped, the view still answers.

### Revisit when

- Publishing every change floods the broker. Move to 23.2 C.
- A screen must show the caller's own write at once. Build T-2.
- A service opts in to event sourcing. Check that its event store gives the same numbering.
- A view needs a store other than Postgres, such as text search.
