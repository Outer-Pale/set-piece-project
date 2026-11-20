# Service collaboration standard

- **Status:** Draft, revised after source research (17 Nov 2026); awaiting Harry's acceptance (SD · PER-526)
- **Applies to:** every AUGUR service, platform and app alike
- **Date:** 17 Nov 2026

This standard covers how services work together when each service owns its own data. It is written from the patterns and their sources, not from AUGUR's code, so it holds as the code changes. Where today's services fall short of it, the gap register says so (`epics/SD-service-design/issues/PER-526-sd-service-collaboration-pattern/gap-register.md`). That register is dated and goes stale; this document does not.

**How to read it.** MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119. Each rule cites its source in brackets; the keys are listed under [Sources](#sources). A rule marked **[AUGUR]** is AUGUR's own choice, not the literature's, and gives its reason. The testable criteria are in [Conformance criteria](#9-conformance-criteria), with IDs such as `EV-2`.

---

## 1. The decision and what follows from it

**Decision:** each service keeps its persistent data private and reachable only through its API. A service's transactions involve only its own database. [MS-DBPS] This is already AUGUR's rule [ADR-0005], and the domain is event-driven [PDR-025].

That one decision takes away the shared ACID transaction and the cross-table join, so every other pattern here exists to put back what was lost:

```mermaid
flowchart TD
  DBPS[Database per service] -->|writes across services| SAGA[Saga]
  DBPS -->|reads across services| Q{Query}
  Q -->|owner's API is enough| APIC[API composition]
  Q -->|otherwise| CQRS[CQRS view]
  SAGA -->|choreography / participants report| DE[Domain events]
  CQRS -->|kept current by| DE
  DE -->|emitted by| AGG[Aggregates]
  DE -->|published atomically by one of| PUB{Atomic publish}
  PUB -->|default| OUTBOX[Transactional outbox]
  PUB -->|opt-in, per service| ES[Event sourcing]
  OUTBOX -->|relay| RELAY[Polling publisher / log tailing]
  RELAY -->|delivers at least once| IC[Idempotent consumer]
  ES -->|queries need| CQRS
  CHASSIS[Microservice chassis] -.provides mechanisms.-> OUTBOX & IC & CQRS & SAGA
  TEMPLATE[Service template] -.uses.-> CHASSIS
```

| Pattern | Problem it solves | Needs | Alternatives | Source |
| --- | --- | --- | --- | --- |
| Database per service | Services coupled through shared tables, at development time and at run time | A barrier (its own login and grants) | Shared database (an anti-pattern here) | [MS-DBPS], [MS-SHARED] |
| Saga | A business operation that must change data owned by several services | Atomic publish, idempotent consumers, countermeasures | 2PC (ruled out) | [MS-SAGA], [GMS-87] |
| API composition | A query over several services' data | The owners' query APIs | CQRS | [MS-APIC] |
| CQRS view | A query that composition can't serve well | Domain events, idempotent consumers | API composition | [MS-CQRS] |
| Domain event | Telling others that an aggregate changed | Aggregates, atomic publish | none: it is the mechanism | [MS-DE] |
| Transactional outbox | Publishing exactly when the change commits | A relay, idempotent consumers | Event sourcing | [MS-OUTBOX] |
| Event sourcing | Same as the outbox, plus full history | CQRS for every query except load by id | Transactional outbox | [MS-ES], [AZ-ES] |
| Idempotent consumer | At-least-once delivery brings duplicates | A processed-messages record | none | [MS-IC] |
| Chassis and template | Doing all of the above the same way in every service | n/a | Hand-rolling (ruled out) | [MS-CHASSIS], [MS-TEMPLATE] |

**Event sourcing is not required.** The pattern pages list it as one of two ways to update state and publish atomically, the other being the transactional outbox: "it must use one of the patterns listed below" [MS-SAGA]. The outbox page is plainer: "The Event sourcing is an alternative solution" [MS-OUTBOX]. They also say "Event sourcing is sometimes used to publish domain events" [MS-DE]. Here it is opt-in per service ([§ 5](#5-event-sourcing-opt-in)).

---

## 2. Words used here

- **Service:** a deployable unit that owns a set of aggregates and their data. In AUGUR, an app's service part counts as a service.
- **Aggregate:** a cluster of objects treated as one unit for change: "a graph of objects that can be treated as a unit" [MS-AGG]. It is the unit of consistency, and the thing an event is about.
- **Command:** a request to the owner to change its data. It may be refused.
- **Query:** a request for data, which changes nothing.
- **Domain event:** a fact about an aggregate, named in the past tense, published by the owner. It is immutable. A published domain event here is what Microsoft calls an integration event. Domain events raised and handled inside one service need not be published. [MS-NET-DE]
- **Saga:** "a reliably coordinated sequence of local transactions" [MS-SAGA].
- **View** (or projection, or read model): a copy, shaped for a query, built from events by a service that does not own the data. This is Richardson's cross-service sense of a CQRS view [MS-CQRS]. Fowler's CQRS is a split inside one bounded context [F-CQRS]. His caution about it applies here only as a general warning about the cost of a second model.
- **Correlation id:** one id shared by every request, command, event and log line that belongs to one business operation. When a service handles a message, it copies that message's correlation id as its own [ARK-CORR]. It is not the trace context, which follows technical spans [OTEL-MSG], and not the request–reply "CorrelationId" some frameworks use to pair a reply with its request [NSB-HEADERS].
- **Causation id:** the id of the message that directly caused this one. When a service handles a message, that message's id is its causation id [ARK-CORR].

---

## 3. Database per service, and aggregates

### 3.1 Rules

1. A service's persistent data MUST be private to it: tables, schema or database [MS-DBPS]. **[AUGUR]** The same holds for its object-store prefix, queues and search indexes, because each is a store another service could read behind its API. (DB-1)
2. Each service MUST reach its data with its own credentials, granted on its own data only. "Without some kind of barrier... developers will always be tempted to bypass a service's API." [MS-DBPS] (DB-2) On Postgres this means [PG-PRIV], [PG-SCHEMAS]:
   - no service login is a superuser or has BYPASSRLS
   - no service role is a member of another service's role
   - PUBLIC's default CONNECT and TEMP on the database, USAGE and CREATE on `public`, and EXECUTE on functions are revoked
   - the login's `search_path` holds only its own schema
3. Any of the three relational variants MAY be used: private tables per service, schema per service, or a database server per service. Private tables and schema per service have "the lowest overhead". A service with high throughput SHOULD get its own server. [MS-DBPS]
   - **[AUGUR]** The default is a schema and a login per service on one shared Postgres [ADR-0005]. A database per service is the next step (P1, PER-456).
4. Database objects MUST NOT join two services. A join across services' data goes through API composition or a CQRS view instead [MS-DBPS]. (DB-3) **[AUGUR]** The objects are listed here because each couples two services' schemas the way a shared table does, and Postgres scopes channels and locks to the database, not the schema [PG-NOTIFY], [PG-LOCK]:
   - no cross-service foreign key, view, materialized view, rule, trigger or join
   - no `SECURITY DEFINER` or other cross-schema function, foreign table, publication or subscription
   - no shared table, sequence or type
   - a database-level channel (LISTEN/NOTIFY, an advisory lock namespace, a shared sequence) MUST NOT carry messages between services. Use the messaging mechanism instead.
   - NOTIFY channels and advisory-lock keys share one namespace across a database, so each service MUST prefix its own with its name, even for internal use.
5. A service's schema and migrations MUST be its own: "Changes to one service's database does not impact any other services" [MS-DBPS]. No other service's release may depend on them [MS-SHARED]. The migration lock MUST be the service's own, with no advisory-lock key shared across services (rule 4). (DB-4)
6. Data a service keeps about another service's things MUST be either an identifier ([V-IDDD] ch. 10, "Rule: Reference Other Aggregates by Identity") or a view built from the owner's events [MS-DBPS]. **[AUGUR: PDR-025]** The owner stays the source of truth. (DB-5)

### 3.2 Aggregates

The pattern pages are thin here [MS-AGG]. These rules follow Vernon [V-IDDD], chapter 10.

1. A local transaction SHOULD change only one aggregate. A change that spans aggregates is eventually consistent, through events, even inside one service. An exception SHOULD name which of Vernon's four "Reasons to Break the Rules" it relies on [V-EAD].
2. One aggregate MUST refer to an aggregate in another service by identity only, never by an embedded copy treated as the truth. Within one service it SHOULD do the same [V-EAD]. A reference SHOULD point only at the other aggregate's root (Evans; [R-BOOK] ch. 5).
3. **[AUGUR]** Every aggregate MUST carry one version, on its root, that goes up on every change. It is grounded in IDDD's "Optimistic Concurrency", where the root's version goes up on every state-altering command [V-IDDD] ch. 10. Vernon also allows versions on inner entities [V-EAD]; AUGUR keeps one root version so that one number orders every event about the aggregate. The check and the increment MUST happen in one statement, and a conflict is a retryable error. Events about the aggregate carry its version (EV-3), and consumers use it to detect duplicates, order and gaps.
4. An invariant that must hold at once MUST live inside one aggregate. An invariant that spans services can only be held eventually, by a saga ([§ 7](#7-sagas)).
5. Aggregates SHOULD be small. [V-EAD] "Rule: Design Small Aggregates"

---

## 4. Domain events

### 4.1 What to publish

1. Every change to an aggregate that another service may need MUST be published as a domain event by its owner, when it happens. [MS-DE], [PDR-025] (EV-1) How versions work when only some changes are published is in [§ 4.5](#45-ordering) rule 3.
2. Event names MUST be past-tense facts in the owner's namespace: `<owner>.<aggregate>.<verb-past>`. A publisher MUST publish only on its own names. [AUGUR, domain-events contract] The name MAY take a reverse-DNS prefix, such as `io.augur.`, as CloudEvents suggests for `type` [CE].
3. An event MUST NOT be published for a change that rolled back, and MUST be published for every change that committed ([§ 4.3](#43-publishing-atomically)).
4. Only the owner publishes its events. The broker MUST take the producer (`source`) from the authenticated caller, never from the request body, and MUST refuse a name outside that caller's namespace. A third service MUST NOT publish events on an owner's behalf, for example by deriving them from the owner's audit entries: the owner's event names would then be a contract the owner doesn't hold. **[AUGUR: gap register, events EV-1]** CloudEvents gives `source` no trust of its own: "Protocol level security SHOULD be employed" [CE], and the authcontext extension "is purely informational" [CE-AUTH].

### 4.2 The envelope

Every event MUST be a CloudEvents 1.0 event with the following attributes [CE]. CloudEvents requires attribute names of lowercase letters and digits, so AUGUR's own fields are extensions with lowercase names. (EV-3)

| Attribute | Why |
| --- | --- |
| `specversion` | `1.0`. Required by CloudEvents. [CE] |
| `id` | Unique per `source`. Consumers dedupe on (`source`, `id`), or the producer mints UUIDs. [MS-IC], [CE] |
| `source` | The publishing service. Set from the authenticated caller ([§ 4.1](#41-what-to-publish) rule 4). [CE] |
| `type` | The event name. [CE] |
| `subject` | The aggregate's type and id. Ordering and deduping are per aggregate. [DBZ-OUTBOX], [CE] |
| `time` | When it happened, by the owner's clock. [IDDD-SAMPLES], [CE] |
| `dataschema` | The schema of the type at its version, so a new version is a new URI. [AUGUR: ADR-0104] Vernon's events carry an `eventVersion` [IDDD-SAMPLES], and Azure puts a "version identifier … in the event envelope" [AZ-ES]. |
| `datacontenttype` | The payload's media type, such as `application/json`. [CE] |
| `aggregateversion` | Extension. The aggregate's version after this change, or its published-event number where the owner numbers published events ([§ 4.5](#45-ordering) rule 3). **[AUGUR]** One number lets a consumer detect a duplicate, an out-of-order event or a gap without a processed-ids table, but only if it is contiguous over the events that consumer receives. Young's version is "unique and sequential only within the context of a given aggregate" [Y-CQRS], [MORLING-IK]. It MUST NOT be mapped to the CloudEvents `sequence` extension, which is scoped to the source and ordered as text [CE-SEQ]. |
| `correlationid`, `causationid` | Extensions. Trace a business operation end to end ([§ 8a](#8a-correlation-and-observability)). [ARK-CORR] |
| `scope` | Extension. The tenant or floor it belongs to, for access control. [AUGUR: floors, ADR-0104] |
| `partitionkey` | Extension. The aggregate id, so the channel keeps one aggregate's events in order ([§ 4.5](#45-ordering)). [CE-PART] |
| `traceparent` | Extension. The W3C trace context, injected at outbox write ([§ 8a](#8a-correlation-and-observability)). [CE-TRACE] |

The broker MAY add a delivery position (a global sequence) as well. Consumers MUST NOT treat it as the aggregate's version.

### 4.3 Publishing atomically

The service "must atomically update its database and publish a message/event", without a distributed transaction [MS-SAGA]. (EV-2)

1. A service MUST use either a transactional outbox (the default) or event sourcing ([§ 5](#5-event-sourcing-opt-in)). [MS-OUTBOX], [MS-ES]
2. **Outbox:** the event row MUST be inserted in the same local transaction as the aggregate change: "Messages are guaranteed to be sent if and only if the database transaction commits." [MS-OUTBOX]
3. Publishing, before or after commit, an event that is not in that transaction's outbox is banned (a dual write). [MS-NET-EVENTS], [NSB-OUTBOX], [MT-OUTBOX] This includes:
   - publishing, then committing
   - committing, then publishing an event that was not written to the outbox in that transaction
   - publishing "best effort", with errors swallowed and no outbox row behind it
   - any publish from inside a transaction that can still roll back

   Dispatching straight after commit from the committed outbox row is allowed, with the relay as a sweeper behind it.
4. The relay MAY be a polling publisher (works with any SQL database) or transaction log tailing (accurate, but database-specific). [MS-POLL], [MS-TLT]
   - [MS-POLL] warns only that ordering is "tricky". On Postgres the harder problem is loss: sequence values are assigned before commit [PG-SEQ], so a relay that advances a high-water mark can pass a row that commits later, and never send it [DUD-PGORDER].
   - A relay or feed with a high-water mark MUST NOT pass in-flight transactions. Store the writer's `xid8` on each row, and read only rows below `pg_snapshot_xmin(pg_current_snapshot())` [PG-FUNC], [DUD-PGORDER]. This fence prevents loss. It does not give commit order.
   - Per-aggregate order MUST come from the position or `aggregateversion` assigned under the aggregate's lock, not from xid order [MORLING-IK].
   - Either one relay is active at a time, holding a lease, or relays are partitioned by a hash of the aggregate id. Competing `SKIP LOCKED` relays without partitioning MUST NOT be used, because they break per-aggregate order [MT-OUTBOX].
   - Long-running transactions and the fence's age MUST raise alerts, because one stuck transaction holds the fence back (OB-2).
5. The relay MAY publish an event more than once (for example, when it crashes after sending but before marking the row). Log tailing duplicates too: after a crash, a logical slot can return to an earlier position and send recent changes again [PG-LOGDEC], [MS-TLT]. Consumers MUST tolerate that ([§ 6](#6-messaging-and-idempotent-consumers)). [MS-OUTBOX]
6. An event the broker refuses for what it is (schema, size) MUST be set aside visibly, not retried forever, and MUST NOT block later events of other aggregates. Later events of the same aggregate MUST be held behind it, or published with the gap visible to consumers. Every refusal MUST raise an alert. A refusal that can be temporary (a scope or access check) MUST be retried, not set aside. [AUGUR, domain-events contract], [CF-ERR]
7. A command to another service that must follow a local change goes through the outbox too, in the same transaction. Examples are creating an inbox item, writing an audit entry, or sending a notice. A relay sends it with retries, under an idempotency key. Calling the other service after commit and logging the failure loses the command for good. Transactional messaging covers commands as well as events. [MS-OUTBOX], [R-BOOK] ch. 3, [EVENTUATE], [NSB-OUTBOX]
8. **[AUGUR]** Published outbox rows MUST be pruned on a stated schedule, longer than any replay need, such as the dedupe window ([§ 6](#6-messaging-and-idempotent-consumers) rule 7). An unpruned outbox grows without bound, and one pruned too soon can't serve a resend. [NSB-OUTBOX]

### 4.4 Schemas and versions

1. Every event type MUST have a published schema, and the broker or relay MUST check each event against it when publishing. **[AUGUR: ADR-0104]** This follows the schema-registry model, where each record is checked against its registered schema [CF-COMPAT]. (EV-4)
2. Within a version, a type MAY only gain optional fields. Anything else is a new version, published beside the old one until no consumer reads the old one. [Y-VERS] ch. 4, 5 and 11, [CF-COMPAT]
   - Each schema MUST state its content model: open, or typed-open (typed `additionalProperties` or `patternProperties`). A schema consumers rely on is never closed. [CF-COMPAT], [YOK-JSON]
   - **[AUGUR]** Published types MUST be FULL_TRANSITIVE under lenient rules: checked against every prior schema of the version. Stored events of an event-sourced service MUST be at least BACKWARD_TRANSITIVE, with upcasters allowed ([§ 5.2](#52-rules-when-adopted) rule 2). These targets are AUGUR's inference from Confluent's definitions [CF-COMPAT], because consumers replay from any retained point and stored streams hold every version.
   - Every optional field MUST have a documented default, which consumers use when it is missing [AZ-ES].
   - A field name MUST NOT be reused with a different type.
   - Retiring an old version needs a list of its subscribers, so the owner can tell when none reads it.
3. Consumers MUST ignore fields they don't know (the tolerant reader [F-TR]). They MUST also tolerate enum values and event types they don't know. [AZ-ES]
4. A CI check MUST compare each type's schema with every prior schema of its version, and fail on a breaking change. Tools of this kind are Confluent's `test-compatibility` plugin [CF-MAVEN] and AsyncAPI diff [ASYNCAPI-DIFF].
5. **[AUGUR]** A payload MUST be checked against its schema before the transaction commits, so that an invalid event fails the change. If it is checked only after commit, the change stands with no event. The broker checks again on receipt.
6. A change of meaning without a change of shape, such as new units or a new meaning for a status, MUST be a new version or a new type. No schema diff catches it. [Y-VERS] ch. 7

### 4.5 Ordering

1. Events for one aggregate MUST reach each consumer in commit order. (EV-5) The publish side is [§ 4.3](#43-publishing-atomically) rule 4 [MS-OUTBOX]. The channel and the consumer MUST keep the order too [KAFKA-INTRO], [DBZ-OUTBOX], [CF-ERR]:
   - the channel key is the aggregate id (`partitionkey`)
   - a consumer processes at most one message per aggregate at a time
   - retries keep per-key order; a plain retry topic does not
2. A consumer MUST NOT rely on ordering between aggregates unless the channel documents it. Where it does (a single global sequence), the consumer MAY rely on it, but MUST still check `aggregateversion`, because relay and retry paths can reorder events within an aggregate. [MS-NET-EVENTS], [CF-ERR]
3. `aggregateversion` MUST be contiguous over the events a consumer receives, or the consumer cannot tell a gap from a change it was never sent. [Y-CQRS] The owner MUST do one of these:
   - publish an event for every version, and let consumers advance past the types they ignore
   - number the aggregate's published events contiguously in `aggregateversion`
   - carry `previousversion`, the version of the aggregate's previous published event

   A consumer that sees a version beyond the next one it expects MUST treat it as a gap. It waits a bounded time, then alerts. It MUST NOT apply the event as if nothing were missing. Re-reading that one aggregate heals a single-aggregate gap; a full rebuild is needed only when the stream position itself was pruned ([§ 4.7](#47-retention-and-catching-up)). [DBZ-PG]

### 4.6 Payload

1. A payload MUST be one of these, chosen on purpose for each type (EV-6):
   - **Notification:** ids and a little context. The consumer asks the owner for more.
   - **State transfer:** the fields consumers need to keep their view without asking.

   State transfer gives resilience and lower latency, at the cost of copies and more work in the receiver [F-EDA].
2. A payload MUST NOT carry data some subscribers may not see. [AUGUR: floors, ADR-0104], [AZ-MV]
3. **The rule that binds the two:** if a consumer is not allowed to query the owner, a view can hold only what events carry. So for every type a consumer must read without calling back, the owner MUST either carry the needed fields (state transfer) or offer a query the consumer is allowed to call. A view designed around fields the events don't carry is a defect in the design, not in the view.
   - State-transfer events that feed views MUST carry the aggregate id, its version, and a delete (tombstone) form. Where compaction is the rebuild route ([§ 4.7](#47-retention-and-catching-up) rule 3), each event MUST carry the aggregate's full consumer-visible state. [F-EDA], [KAFKA-DESIGN]
   - A view built by calling back to the owner records the version it read, not the event's.
   - **[AUGUR]** Today's contract favours notifications ("ids and a little context, never content"), and an app may not call another app. So app-to-app views are limited to ids and context until this rule is applied type by type. See the gap register.

### 4.7 Retention and catching up

1. Events MUST be immutable [MS-ES], [Y-CQRS]. **[AUGUR]** Retention MUST be stated, because a consumer can only plan its catching up against a known limit. With a compacted topic, retention also states `delete.retention.ms`: a consumer that lags by more can miss delete markers [KAFKA-DESIGN], [REDIS-RDI]. (EV-7)
2. A consumer that falls behind retention MUST be told (for example, the read answers "gone" with the pruned point), never left to skip silently. [AUGUR: ADR-0104] Automatic offset resets that skip (`earliest` or `latest`) MUST NOT be used [KAFKA-CONSUMER], [REDIS-RDI]. A re-snapshot when the position is gone is the safe answer [DBZ-PG].
3. **Bootstrap.** If retention is finite, a view cannot always be rebuilt from events alone. So every owner whose events feed views MUST offer a snapshot query for consumers allowed to read it: the current state of its aggregates, plus the stream position that state corresponds to. A rebuild then loads the snapshot and replays events after that position. **[AUGUR: PDR-025]**, from "can rebuild it from them" and a finite retention. Change-data-capture tools rebuild the same way [DBZ-PG], [DBLOG].
   - The position MUST be safe. An outbox sequence id read inside the snapshot transaction is not, because ids are assigned before commit [DUD-PGORDER]. Use either a loss fence (the `xid8` fence of [§ 4.3](#43-publishing-atomically) rule 4, or a WAL LSN [DBZ-PG]), or per-row versions: each snapshot row carries its `aggregateversion`, replay starts from a conservative earlier position, and the view applies only what is newer [BREX-CDC].
   - A compacted topic of full-state events MAY replace the snapshot query, if each event carries the aggregate's full consumer-visible state (§ 4.6 rule 3). [KAFKA-DESIGN]
   - The snapshot is a query. A consumer that may not call the owner may not call its snapshot either. So an app-to-app view can meet this rule only through full-state events with compacted or unlimited retention, or through a snapshot the platform provides.

---

## 5. Event sourcing (opt-in)

Under event sourcing, the aggregate's state is stored as its sequence of events. Appending one is "inherently atomic" [MS-ES]. Publishing is reliable by construction only when consumers read the event store itself. A service that forwards events to a separate broker needs a relay that reads the store in sequence order, with the same duties as the outbox relay ([§ 4.3](#43-publishing-atomically) rules 4 to 6) [Y-CQRS]. A broker MUST NOT serve as the event store unless it offers per-stream reads and expected-version appends [AZ-ES].

### 5.1 When to adopt it

A service SHOULD use the transactional outbox and MUST NOT adopt event sourcing unless both tests below hold, and they are written down in its design (ES-4). **[AUGUR]** The two-test form is AUGUR's. The sources warn against adopting event sourcing broadly: it is "a complex pattern that introduces significant trade-offs", and "For most systems and most parts of a system, traditional data management is sufficient" [AZ-ES]. It is "very hard to retrofit" [F-ES], and Young warns against it as a top-level architecture [Y-DDDEU16].

**At least one need:**

- the full history of each change is itself a business or legal requirement, not just a nice-to-have audit
- the business asks temporal questions ("what did this look like on 3 March?")
- the aggregate is a long-lived state machine whose transitions are the domain's own language, and replaying them is the natural model
- one aggregate has high write contention [AZ-ES]
- the domain is a natural event stream, such as a ledger [AZ-ES]

**And all of these costs accepted:**

- every query except load by id goes through CQRS views: the event store is "difficult to query" [MS-ES]
- event schemas must be evolved forever, because old events are never edited in place. A reviewed copy-and-replace is the only exception [Y-VERS] ch. 9.
- snapshots are needed for long streams
- personal data must be designed for up front: an append-only store conflicts with erasure ([§ 5.2](#52-rules-when-adopted) rule 5) [AZ-ES]
- it is hard to retrofit and costly to reverse, so adopting it needs a `MASTER · Decision log` entry [AZ-ES], [F-ES]
- side-effecting gateways must be disabled during replay (§ 5.2 rule 7) [F-ES]
- the team is ready for an "unfamiliar style" with a learning curve [MS-ES]

### 5.2 Rules when adopted

1. State MUST be derived only from the aggregate's events. An append MUST check the expected aggregate version, which is optimistic concurrency [Y-CQRS] pp. 42–43, [AZ-ES]. An append MUST NOT use an "any" expected version, except "no stream" when it creates the stream [KURRENT]. (ES-1)
2. Every stored event version MUST stay readable: by handling it directly, or by upcasting it to the current version when it is read. The stored events stay unchanged [AZ-ES], [Y-VERS]. The service MUST keep a fixture corpus with an example of every historical version. (ES-2)
3. Events stored to rebuild the aggregate are internal by default. The events published to other services MUST be a deliberate contract under [§ 4](#4-domain-events), either the same events marked as public or separate integration events derived from them. (ES-3) This is Young's later position [Y-VERS] ch. 11, shared by [AZ-ES] and [DUD-IE].
4. Snapshots MAY be kept: load the latest snapshot, then the events after it [MS-ES]. A snapshot is a disposable cache with its own schema version. When that schema changes, snapshots are dropped and rebuilt from events [AZ-ES], [Y-CQRS].
5. Personal data MUST be kept out of stored events and referenced by id, or crypto-shredded with a key per subject, so that erasing a subject leaves every stream replayable. [AZ-ES] (ES-5)
6. Wrong history MUST be fixed with compensating events. A copy-and-replace migration MAY be used only after review. [AZ-ES], [Y-VERS] ch. 8–9
7. Side-effecting gateways (email, payments, calls to other services) MUST be disabled or deduplicated during replay and rebuild. [F-ES]

---

## 6. Messaging and idempotent consumers

1. Services SHOULD collaborate asynchronously, through messages. A synchronous call couples caller and callee at run time: "both the client and service must be available for the duration of the request" [MS-MSG].
   - A synchronous call MAY be used for a query (API composition) or a command whose caller needs the answer now.
   - **[AUGUR]** It MUST have a timeout and a defined result when the callee is down, so the callee's outage does not become the caller's.
2. Delivery is at least once, so every consumer MUST be idempotent: "the outcome of processing the same message repeatedly must be the same as processing the message once" [MS-IC]. (IC-1)
3. A consumer MUST record what it has processed in the same transaction as its effect. Any one of these satisfies it:
   - a processed-messages row keyed by (subscriber, message id) [MS-IC], [EVENTUATE]
   - the message id stored on the entity it changes [MS-IC]
   - the `aggregateversion` last applied, stored on the view row. For state-transfer payloads, the update is skipped when the incoming version is not newer. For notification or delta payloads, the consumer applies only `last+1`, skips `≤ last`, and holds or re-reads on `> last+1`. [MORLING-IK], [MS-NET-EVENTS]
   - a cursor (stream position), only when the consumer reads one ordered stream with no publish duplicates (the owner's outbox or log, read directly) and stores the cursor in the same transaction as the effect. Behind a broker fed by a relay, one event can arrive at two positions [MS-OUTBOX], [PG-LOGDEC], so the cursor MUST be paired with an id or version check.
4. Saving a cursor after the effect, in a separate transaction, is not enough on its own. With it, the effect itself MUST be naturally idempotent.
5. A message that keeps failing MUST be retried a bounded number of times, then set aside where an operator can see it and replay it. It MUST NOT block messages of other aggregates, so it is parked per key, not by pausing a partition. Within one aggregate, all later messages MUST be blocked or parked behind it, never skipped, because skipping breaks order. A blocked aggregate MUST raise an alert. [CF-ERR] (IC-2)
6. A command handler MUST be idempotent too, keyed by an idempotency key from the caller. A client library that retries MUST reuse the same key on each attempt. A duplicate command MUST get the original reply again, so a caller that lost the first reply can go on. [H-LIFE], [NSB-OUTBOX], [MS-NET-DE]
7. Any deduplication by message id, at the broker or the consumer, MUST last at least as long as a duplicate can still arrive: the relay's longest retry, plus any replay or restore window. Deduping only while events are kept is not enough when a sender can resend after they're pruned. Version-based dedupe has no window, because the view row keeps the version for life. [NSB-OUTBOX], [MORLING-IK]
8. A consumer that emits messages MUST write them to its own outbox in the same transaction as its effect and its dedupe record (the inbox). [NSB-OUTBOX], [MT-OUTBOX]
9. Effects outside the database, such as email, payments and HTTP calls, are not covered by that transaction. Each MUST carry an idempotency key to its receiver, or go out through the outbox. [NSB-OUTBOX], [MS-NET-EVENTS]

---

## 7. Sagas

### 7.1 When a saga is needed

Any business operation that must change data owned by more than one service MUST be a saga. [MS-SAGA] (CO-2) The idea comes from [GMS-87], which was written for one centralized database.

- Two-phase commit "is not an option" [MS-SAGA].
- **[AUGUR]** A series of independent calls with no plan for a failed step is a defect, not a saga, because a failed step then leaves the services out of step with no way back.
- An operation that touches one service and an external system that keeps its own state (an identity provider, an authorisation store, an object store, a container runtime) is a saga too. It follows the same rules, and the external system is a participant [MKN-15]:
  - **[AUGUR]** Each external system MUST have exactly one owning AUGUR service, so one service holds its intent records and its reconciler.
  - The owner MUST record its intent, make the call, then record the result [BRANDUR-IK].
  - Each call MUST carry an idempotency key, or use a deterministic natural key. A timed-out call is re-sent until its result is known. [BRANDUR-IK], [OXIDE-419]
  - An undo MUST treat "it never happened" as success [TEMPORAL-SAGA].
  - Irreversible effects MUST come at or after the pivot [GMS-87] § 9.
  - The semantic lock lives on the AUGUR side.
  - **[AUGUR]** A reconciler MUST find orphans on either side, because a crash between the call and the recorded result leaves one that only a scan can find.

### 7.2 Its structure

Each saga MUST be written down as its steps, in order [R-BOOK] 1st ed. § 4.3, [GMS-87] (SG-1). Independent steps MAY run in parallel, so the order can be a graph rather than a list [GMS-87]. Each step is:

- **Compensatable:** it can be semantically undone by a compensating transaction. [MS-LEARN-SAGA], [GMS-87]
- **The pivot:** the go/no-go point. If it commits, the saga runs to completion. It is a step that is neither compensatable nor retriable, or the last compensatable step, or the first retriable one [MS-LEARN-SAGA].
- **Retriable:** it comes after the pivot and is guaranteed to succeed in the end.

Compensatable steps come before the pivot and retriable steps after it. Where the pivot is the last compensatable or the first retriable step, it is also that kind of step.

1. Every compensatable step MUST have a compensation that undoes it *semantically* (cancel, refund, release), not by restoring a snapshot. [GMS-87] (SG-2)
2. A compensation MUST be idempotent [H-LIFE], [McC-17], [TEMPORAL-SAGA]. It MUST be retried, with backoff, over a long retry budget [TEMPORAL-SAGA], [McC-17], and MUST NOT be designed so that it can fail for good: "Compensating Requests Cannot Abort" [McC-17]. If it still fails when the budget runs out, the saga MUST move to a parked state, keep its semantic locks and alert a person. It MUST NOT be marked compensated. The origin paper also falls back on manual repair here [GMS-87] § 6. (SG-2)
3. Every retriable step MUST be idempotent and retried until it succeeds [GMS-87], [MS-LEARN-SAGA]. So every business check that can say no MUST run at or before the pivot. A duplicate command MUST get the original reply [H-LIFE]. (SG-3)
4. Each step MUST commit its local change and the message that moves the saga on in one local transaction, through the outbox or event sourcing ([§ 4.3](#43-publishing-atomically)). [MS-SAGA] The orchestrator's state change and the command it sends MUST also commit together. Participants still dedupe on (saga id, step id). [EVENTUATE-SAGA] (SG-4)
5. **[AUGUR]** Each step that waits MUST have a timeout with a defined outcome (compensate, or raise to a person). Nothing may hang forever. Timeouts MUST be timers inside the saga that branch to that outcome, not engine-level cancellation, which cancels without compensating [DBOS-WF], [TEMPORAL-SAGA]. A reply that arrives after its timeout MUST be ignored if harmless, otherwise compensated [NSB-TIMEOUT]. A semantic lock MUST have a bounded lifetime that ends in confirm or cancel [H-LIFE]. (SG-6)
6. A compensation MUST succeed when its forward step never ran, or ran only in part. [TEMPORAL-SAGA], [OXIDE-419] (SG-2)
7. A compensation MUST commute with its request. If a cancel arrives before a timed-out request finally lands, the late request MUST be refused. A per-saga record in the participant does this. [McC-17], [H-LIFE] (SG-2)

### 7.3 Choreography or orchestration

- **Choreography:** "each local transaction publishes domain events that trigger local transactions in other services" [MS-SAGA].
- **Orchestration:** "an orchestrator (object) tells the participants what local transactions to execute" [MS-SAGA].

**The rule [AUGUR, after MS-LEARN-SAGA, AWS-SAGA-CHOREO]:**

- A saga MAY use choreography only if all of these hold:
  - it has at most three participants
  - its flow is linear, with no branches
  - each participant needs to know only the event that triggers its own step
- Otherwise it MUST use orchestration.
- A saga that starts as choreography and grows past this MUST move to orchestration.
- Under orchestration, the orchestrator sends commands and participants reply. No participant depends on the orchestrator's flow. [RUCKER]
- Under choreography, the saga's event graph MUST have no cycles. [MS-LEARN-SAGA], [AWS-SAGA-CHOREO]

No source gives a number. The sources agree only that choreography suits simple flows with few participants.

**Reason:** choreography spreads the saga's logic across services, risks cyclic dependencies and is hard to follow. Timeouts, retries and monitoring are also harder to apply across the whole saga, because each participant implements them alone [AWS-SAGA-CHOREO], [MS-SAGA-BLOG3]. Orchestration keeps it in one place, at the cost of one more component.

An orchestrator MUST persist its state [GMS-87], so a crash resumes where it left off. **[AUGUR]** It SHOULD keep that state as a saga-instance record in the owning service's database [EVENTUATE-SAGA], or as a durable workflow in that service's system database [DBOS-WF], so the state stays the owning service's data. **[AUGUR]** Under choreography, each participant's state MUST make the saga's position derivable, as in Helland's per-partner activities [H-LIFE], because no one component holds it. (SG-6)

### 7.4 The lack of isolation

Sagas lack the I in ACID: concurrent sagas can see each other's partial work (lost updates, dirty reads, fuzzy reads) [GMS-87], [R-BOOK] § 4.3, [MS-SAGA]. Each saga MUST name the countermeasures it uses [R-BOOK] 1st ed. § 4.3, [MS-LEARN-SAGA] (SG-5):

| Countermeasure | Use it when |
| --- | --- |
| **Semantic lock** | A compensatable step marks the record pending (`*_PENDING`). Each record states what readers do with pending: fail, wait, or treat it as "not yet". The lock has a bounded lifetime and ends in confirm or cancel [H-LIFE]. **[AUGUR]** It is the default for any record a saga creates or changes before its pivot, as AWS recommends [AWS-SAGA-ORCH]. |
| **Commutative updates** | Updates can apply in any order, such as a debit and a credit. |
| **Pessimistic view** | Reorder steps so that updates others could read dirty happen in retriable steps, after the pivot. |
| **Reread value** | Before overwriting, check the record hasn't changed (optimistic, using the aggregate version). If it has, stop the step and restart or abort the saga. Never overwrite. |
| **Version file** | Record operations as they arrive, so out-of-order ones can be reordered. |
| **By value** | Choose the mechanism by risk. The source uses sagas for low-risk updates and distributed transactions for high-risk ones [MS-LEARN-SAGA]. **[AUGUR]** 2PC is ruled out here ([§ 7.1](#71-when-a-saga-is-needed)), so AUGUR uses a distributed lock or a human check for high-value requests instead, and a saga for the rest. |

### 7.5 Telling the caller the outcome

The caller MUST learn the outcome in one of three ways [MS-SAGA]:

1. The service answers once the saga completes.
2. The service answers at once with the saga's id, and the caller polls.
3. The service answers at once, and pushes the outcome later (a web socket or a web hook; or, as an AUGUR variant, a domain event the screen hears).

**[AUGUR]** Option 1 SHOULD be used only when every step is fast and local, because the caller waits on the whole saga.

Option 2 follows the Asynchronous Request-Reply pattern [MS-ASYNC-RR]:

- The start request answers `202`, with `Location` and `Retry-After`.
- The status resource has terminal states.
- The start request takes an `Idempotency-Key`. A duplicate returns the existing saga's status resource.
- A finished status redirects to the result with `303`.
- Status resources are kept for a stated retention period.

A bounded-wait hybrid MAY be used: the service waits a short, stated time for the outcome, then answers as in option 2 [DBOS-COMM]. The outcome MUST distinguish *compensated* (the business said no) from *failed, needs attention* (parked, waiting for a person).

**[AUGUR]** Every message in a saga MUST carry the saga's correlation id, so one run can be followed end to end ([§ 8a](#8a-correlation-and-observability)). Every command, reply and compensation MUST also carry the saga id and the step id, which participants use as idempotency keys [BRANDUR-IK], [McC-17]. (SG-7)

---

## 8. Queries across services

### 8.1 API composition or a CQRS view

A query that needs another service's data MUST use API composition or a CQRS view. It MUST NOT join across services' data. [MS-DBPS] (QV-1)

**Use API composition by default** (a composer calls the owners and joins in memory [MS-APIC]). Use a CQRS view only when one of its triggers below holds. A view costs a second copy, a feed and a rebuild path, and the sources warn against that cost where simple data access is enough [AZ-CQRS], [F-CQRS].

Composition fits when all of these hold:

- **[AUGUR]** the caller is allowed to call each owner synchronously (floors, and the ban on app-to-app calls)
- each owner offers a query that returns the needed data efficiently, without large in-memory joins (the source names "inefficient, in-memory joins of large datasets" as the drawback [MS-APIC])
- the caller can accept failing or degrading when an owner is down: composition is "runtime coupled to one or more provider services, which reduces availability and increases latency" [R-BOOK-2E] ch. 13, [R-BOOK] § 7.1, [MS-MSG]
- the result needs no transactional consistency across owners [R-BOOK-2E] ch. 13

**Use a CQRS view** ("a read-only 'replica' that is designed specifically to support that query" [MS-CQRS]) when any of these hold:

- the caller is not allowed to call an owner synchronously
- the query filters or sorts on another service's attributes
- the in-memory join would be large [MS-APIC]
- the query must work while an owner is down [F-EDA]
- the query needs a different store (text search, graph, geo, vectors) [R-BOOK-2E] ch. 13
- the owner is event-sourced: CQRS is "Necessary in an event sourced architecture" [MS-CQRS]

### 8.2 Rules for a CQRS view

1. A view MUST be updated only from the owners' domain events and the owners' published queries (a snapshot, or a callback for a notification). It MUST NOT read the owners' data stores [MS-DBPS]. It is kept current "by subscribing to Domain events" [MS-CQRS]. (QV-2)
2. Each update MUST record what it has applied, in the same transaction, by one of the records in [§ 6](#6-messaging-and-idempotent-consumers) rule 3 [MS-IC]. Wherever out-of-order delivery is possible, it MUST be the per-aggregate version on the row [Y-CQRS]. A duplicate or replayed event then has no second effect. (QV-3)
3. A view MUST be rebuildable: dropped, then rebuilt from a bootstrap snapshot plus events ([§ 4.7](#47-retention-and-catching-up)), coming out the same. **[AUGUR: PDR-025]** (QV-4)
   - A rebuild SHOULD build into a new version and swap after validation, serving the old view meanwhile [AZ-MV], [KLEP-15].
   - A rebuild MUST remove rows for aggregates deleted while the view was behind. Matching row counts is not enough [REDIS-RDI].
   - A reported gap MUST trigger a re-read of that aggregate or a rebuild, automatically or by a visible operator action. A per-aggregate re-read is enough for a single-aggregate gap [DBZ-PG].
4. **[AUGUR]** A view MUST be written only by the service that owns the view, so one service answers for its content and its rebuild. No pattern page says so; the nearest are the "read-only 'replica'" [MS-CQRS] and "Query consumers don't update the view directly" [AZ-MV]. (QV-5)
5. A view's staleness MUST be stated [MS-CQRS] "Replication lag/eventually consistent views", and monitored, with an alert when the view's age passes the stated window [AZ-MV]. A caller that must read its own write needs a way to: the command returns the aggregate's new version as a token, and the query can wait for the view to reach it [BDB-RYW]. (QV-6)
   - The wait MUST be bounded and have a defined result: a stale-flagged answer, a pending response, or an error.
   - A view that joins several owners needs a token per owner, or a position.
6. A view SHOULD be shaped for its query, not as a mirror of the owner's tables.

---

## 8a. Correlation and observability

### 8a.1 Correlation and tracing

1. Every request, command, event and log line that belongs to one business operation MUST carry its correlation id. The service that starts the operation mints it. [ARK-CORR] (OB-1)
2. When handling a message, a service MUST copy the message's correlation id as its own, and set its causation id to the message's id. [ARK-CORR]
3. Where a framework uses "CorrelationId" to pair a reply with its request, the standard's correlation id maps to that framework's conversation id instead [NSB-HEADERS].
4. Each message MUST also carry the W3C trace context (`traceparent`) [W3C-TC], [CE-TRACE]. It MUST be injected when the event is written to the outbox, so the relay's later send links back to the change that caused it. Consumers link their spans to it. [OTEL-MSG] (OB-1)
5. The correlation id MUST be recorded on spans as `messaging.message.conversation_id`, and on every log line [OTEL-MSG]. The OpenTelemetry messaging conventions are still in development, so the chassis MUST pin the semantic-conventions version it uses.
6. The trace follows technical spans and ends with them. The correlation id follows the business operation, including saga steps days apart. Both are needed.

### 8a.2 What operators see

1. These MUST be visible where operators look, with alerts: outbox lag, consumer lag, set-aside messages, blocked aggregates, stuck and parked sagas, long-running transactions and the relay fence's age. (OB-2)
2. The relay and each consumer MUST report their liveness in the service's health check, and exceptions MUST be tracked. [R-BOOK] ch. 11, [DUD-PGORDER] (OB-2)

---

## 9. Conformance criteria

These criteria are testable against any service in any stack. The gap register applies every criterion to every service. Each cell gets one verdict:

- **C:** conforms.
- **X:** change, a contained fix.
- **R:** rewrite: the service's data ownership or collaboration model is wrong at its root.
- **S:** standard missing: the service needs a pattern this standard doesn't cover yet.
- **N/A:** doesn't apply, with the reason.

| ID | Criterion | How to test it |
| --- | --- | --- |
| DB-1 | No service reads or writes another's persistent data. | Static scan of every query for another service's schema or tables. Run the service on its own credentials. Check that its `search_path` holds only its own schema. |
| DB-2 | Credentials grant the service its own data only. | Sign in as the service and try to read and write another service's table: refused. Run a catalog-wide privilege check against every other schema: no grant. No superuser, no BYPASSRLS, no membership in another service's role, no CREATE on `public`. |
| DB-3 | No database object or database-level channel couples two services. | List cross-schema foreign keys, views, materialized views, rules, triggers, functions (`SECURITY DEFINER` included), foreign tables, publications, subscriptions, and shared sequences and types: none. No LISTEN/NOTIFY or advisory-lock contract between services. Every NOTIFY channel and advisory-lock key carries the service's prefix. |
| DB-4 | Schema and migrations are the service's own. | Release one service alone with a migration. No other service's tests or start-up change. The migration lock is the service's own. |
| DB-5 | Others' data is held only as ids or views built from events. | Inventory every copied field. Each traces to an event or is an id. |
| CO-1 | Every interaction is a command, a query (composition or view) or an event, and is written down. | Inventory against the service's contract: nothing undocumented. |
| CO-2 | Cross-service writes are sagas. | Inventory the operations that change more than one service's data. Each has a saga definition. |
| SG-1 | Steps are defined and classed compensatable, pivot or retriable. Parallel steps are allowed. The pivot is identified. | Review the saga definition. |
| SG-2 | Compensations exist, are idempotent and retried, tolerate a step that never ran, commute with their request, and park on permanent failure. | Fail the step after each compensatable step: the compensation runs. Run it twice: same result. Compensate a step that never ran: a no-op success. Deliver the compensation before the request: the request is refused. Fail the compensation transiently N times: it completes. Fail it permanently: the saga parks, keeps its locks and alerts. |
| SG-3 | Steps after the pivot are idempotent and retried, and cannot reject on a business rule. | Fail each retriable step transiently: it completes. Run twice: same result. A duplicate command returns the original reply. The step has no business-rule rejection path. |
| SG-4 | Each step commits its change and its message together. | Kill the process between commit and send: the message still goes. Roll back: none goes. Kill the orchestrator between its state commit and its command send: the command still goes. |
| SG-5 | Countermeasures are named. | Review. Run two concurrent sagas on the same record: the anomalies the saga names as handled do not occur. |
| SG-6 | Progress survives a crash, and waits time out. | Kill at every step: on restart the saga completes or compensates. A participant that never answers ends in the defined outcome. A late reply ends in a defined state. No `*_PENDING` record outlives its lock lifetime. |
| SG-7 | Every saga message carries the correlation id, and every command, reply and compensation the saga id and step id. | Inspect the messages of one run, including the saga id and step id. |
| QV-1 | Queries over others' data use composition or a view, never a join. | Static scan for cross-service joins. Inventory the queries. |
| QV-2 | Views are fed only by events and the owners' published queries. | The view's code reads no other service's store. Its only calls to an owner are published queries (snapshot, callback). |
| QV-3 | View updates record what they applied, atomically. | Deliver each event twice and out of order: the view is the same. |
| QV-4 | Views rebuild, deleted aggregates included, and a gap triggers a rebuild. | Drop and rebuild, then compare checksums. Delete an aggregate while the view is behind, then rebuild: its row is gone (row counts alone are not enough). Simulate a pruned cursor: a rebuild starts or is flagged. |
| QV-5 | One writer per view. | Review the view's writers and grants. |
| QV-6 | Staleness stated and monitored. Read-your-write possible, with a bounded wait. | Write then read with a version wait: the read sees the write. Hold the view back past the wait: the defined result comes back. Hold it past its staleness window: an alert fires. |
| EV-1 | Owners publish every change others may need, past tense, own namespace. | Compare the list of aggregate changes with the declared events. |
| EV-2 | Publishing is atomic with the change. | Kill between commit and relay: published later. Roll back: never published. No dual write in code. Hold a lower-position transaction open while a higher one commits: the relay neither skips nor reorders. |
| EV-3 | The envelope is a complete CloudEvents 1.0 event with AUGUR's extensions. | Schema check on the envelope against [§ 4.2](#42-the-envelope). |
| EV-4 | Schemas are published, with an open or typed-open content model. Within a version, only optional, defaulted additions. An invalid payload is refused. | A FULL_TRANSITIVE (lenient) CI compatibility check against every prior schema of the version. Publishing an invalid payload is refused. |
| EV-5 | Per-aggregate order is kept. Consumers assume no more. | Concurrent updates to one aggregate from two instances: consumers see them in commit order. Repeat under the READ COMMITTED interleaving (a lower-xid transaction waits on the aggregate's lock and commits after a higher one), across a relay restart that resends, and while a consumer retries one key as later events of that key arrive. |
| EV-6 | The payload kind is chosen. Nothing a subscriber may not see. | Review each type. Check its fields against the subscribers' access. |
| EV-7 | Events are immutable, retention stated, falling behind reported. | Read with a cursor older than retention: told, not skipped. |
| IC-1 | Consumers record what they processed in the same transaction as the effect. | Deliver the same message twice, and crash between effect and acknowledgement: one effect. Republish it at a new broker offset: one effect. Deliver a duplicate late, after the dedupe window the service states: one effect. The consumer's own outgoing messages are not sent twice. |
| IC-2 | Poison messages: bounded retries, then set aside visibly. Others not blocked. | Inject a message that always fails: it is set aside, it shows, it can be replayed, and other aggregates flow. Later events of the same aggregate are held, then flow in order after the replay. |
| ES-1 | (Event-sourced only) State comes only from events. Appends check the version. | Two concurrent appends at the same version: one is refused. |
| ES-2 | (Event-sourced only) Old versions stay readable. | Replay a stream holding every historical version. |
| ES-3 | (Event-sourced only) Stored and published events are deliberately related. | Review. |
| ES-4 | (Event-sourced only) The adoption criteria are met and written down: the need met, and the mitigation for each cost, personal data included. | Review against [§ 5.1](#51-when-to-adopt-it). |
| ES-5 | (Event-sourced only) Personal data is kept out of stored events, or crypto-shredded. | Erase a subject: every stream still replays. |
| CH-1 | The chassis provides every required mechanism. | Check against the table in [§ 10.2](#102-what-goes-where). |
| CH-2 | Services use the chassis's mechanisms, not their own. | Static scan for hand-rolled outboxes, relays, followers and dedupe. |
| CH-3 | The template uses each mechanism and carries the conformance tests. | A service freshly copied from the template passes this table. |
| CH-4 | The service records its template version. CI fails on tampered template-owned files and reports when the service is behind. An update path exists. | Edit a template-owned file: CI fails. Release a newer template: CI reports the service behind. Run the update path: the service takes the new version. |
| CH-5 | (Optional) The chassis version is within a stated window of the latest. | Compare the service's chassis version with the latest release. |
| OB-1 | (a) The W3C trace context travels in the envelope, with span links across the relay. (b) The business correlation id is on every message and log line, and outlives the trace. | (a) One request, traced: the consumer's spans link back through the relay to the change. (b) One business operation, a saga step days later included: every request, command, event and log line carries the correlation id. |
| OB-2 | Outbox lag, consumer lag, set-aside messages, blocked aggregates and stuck or parked sagas are visible. Relay and consumer liveness is in the health check. | Inject each condition, and a long-running transaction that holds the relay fence: it shows where operators look, and alerts. Stop the relay or a consumer: the health check fails. Throw in a handler: the exception is tracked. |

---

## 10. The chassis and the template

### 10.1 How they relate

- A **microservice chassis** is a framework "that can be foundation for developing your microservices". It implements reusable build logic and the mechanisms for cross-cutting concerns. [MS-CHASSIS]
- A **service template** is "a source code template that a developer can copy" to start a new service quickly: a runnable sample with the build and the cross-cutting concerns wired in. [MS-TEMPLATE]
- The source allows two ways to combine them: the template "is either an alternative to the Microservice Chassis pattern; or it uses a Microservice Chassis" [MS-CHASSIS]. AUGUR chooses the second, where "the service template uses a Microservice Chassis and simply contains the code and configuration that doesn't belong in the chassis." [MS-TEMPLATE]
- The template's weakness is copy and paste: changes must be made in every service, and services copied at different times "will diverge". The source's mitigation is "forking the service template repository". [MS-TEMPLATE]
- The chassis fixes that for what it holds: a new chassis release, then each service upgrades. [MS-CHASSIS]

**The rule [AUGUR]:**

- Every mechanism in this standard that can be written once MUST live in the chassis.
- The template holds only wiring, one sample of each mechanism it uses (the Template column of [§ 10.2](#102-what-goes-where)) and the conformance tests.
- A service holds only its own domain: aggregates, event types and schemas, saga definitions, views and countermeasures.

This keeps what diverges between copies small and what upgrades centrally large. Richardson's chassis list is infrastructure only [MS-CHASSIS], [R-BOOK] ch. 11. He ships the outbox, consumers and sagas as a separate library, Eventuate Tram [EVENTUATE], and frameworks such as NServiceBus and MassTransit bundle the same mechanisms [NSB-OUTBOX], [MT-OUTBOX]. That is the precedent for putting them in the chassis.

**[AUGUR]** The chassis is `@augur/service-kit`. The service template is `augur-app-template`. One chassis and one template per language is the source's own caveat [MS-CHASSIS], [MS-TEMPLATE]. AUGUR has one language for services, TypeScript, so it has one of each.

### 10.2 What goes where

| Mechanism | Chassis | Template | Service |
| --- | --- | --- | --- |
| Own credentials, own schema, migration runner, refuses another's schema | Provides | Wires its own schema | Its migrations |
| Aggregate version column and optimistic update helper | Provides | Sample aggregate uses it | Its aggregates |
| Outbox table, `addToOutbox` in the caller's transaction, relay with the `xid8` loss fence, a single-relay lease or relays partitioned by aggregate, set-aside. It may reuse DBOS transactional enqueue or pg-boss for retries and dead letters [DUD-PGORDER], [DBOS-OUTBOX], [PGBOSS] | Provides | Sample command publishes through it | Calls it on every change |
| Envelope builder: the CloudEvents 1.0 attributes and AUGUR's extensions ([§ 4.2](#42-the-envelope)), `traceparent` included [CE], [CE-TRACE] | Provides | — | — |
| Schema check on publish, and the transitive CI compatibility check | Provides | Wired into CI | Its schemas |
| Consumer runtime: pull follower and push receiver, processed-messages store or version check in the handler's transaction, an inbox (the handler's outgoing messages go to its own outbox in the same transaction), bounded retry, per-key parking, set-aside [NSB-OUTBOX], [CF-ERR] | Provides | Sample idempotent handler | Its handlers |
| View helper: apply-if-newer, rebuild from bootstrap plus events, gap handling | Provides | Sample view with a rebuild command | Its views |
| Bootstrap (snapshot) query helper | Provides | Sample snapshot endpoint | Its snapshots |
| Saga runtime, built on DBOS workflows plus a saga layer: step table, compensations run in reverse, a retry policy per step class that overrides DBOS's defaults, parked state and alert, saga-start idempotency by saga id, outbound keys from saga id and step id, a semantic-lock helper with expiry, timers inside the saga [DBOS-WF], [DBOS-STEP], [TEMPORAL-SAGA], [EVENTUATE-SAGA] | Provides (once a saga needs it) | Sample two-step saga with compensation | Its saga definitions |
| Correlation and causation propagation ([§ 8a](#8a-correlation-and-observability)): HTTP in and out, messages, logs, traces | Provides | — | — |
| Lag, set-aside and stuck-saga metrics | Provides | Exposed | — |
| Conformance test suite ([§ 9](#9-conformance-criteria)) | Provides the harness | Runs it in CI | Adds its own cases |
| Template version record and drift check ([§ 10.3](#103-keeping-copies-from-diverging)) [CRUFT] | Provides the check | Wires it into CI | Records the template version it was made from |
| Event store, for event-sourced services only: Emmett, pinned, because it is pre-1.0 [EMMETT] | Provides (if a service opts in) | — | Its event-sourced aggregates |
| Build, health check, externalized configuration, security, logging, metrics and distributed tracing (the source's cross-cutting list [MS-CHASSIS]); exception tracking, log aggregation and audit logging [R-BOOK] ch. 11 | Provides | Wires | — |

### 10.3 Keeping copies from diverging

1. The template's own files SHOULD be few, and marked as template-owned.
2. Each service MUST record the template version it was made from. A CI check in each service MUST run two checks against that version [CRUFT], [PROJEN] (CH-4):
   - **Tampered:** a template-owned file differs from the template at the recorded version. CI fails.
   - **Behind:** the template has a newer version. CI reports it.

   The template MUST offer an update path, not only a report: a three-way regenerate, as `copier update` does [COPIER].
3. A change to how collaboration works MUST be made in the chassis first, then released, then taken up by bumping the version in each service. It is never made by editing copies by hand.
4. A service SHOULD keep its chassis version within a stated window of the latest release. [MS-CHASSIS] (CH-5)

---

## 11. Bootstrap: starting a new service

1. Copy the template. Rename it. Record the template version it was made from, and enable the drift check (CH-4). Give it its own schema and credentials, revoke PUBLIC's defaults, and prefix its NOTIFY channels and advisory-lock keys (DB-1, DB-2, DB-3).
2. Find the true invariants first. Name its aggregates, keep them small, and add a version to each (§ 3.2). Ask domain experts what delay they tolerate between aggregates. [V-EAD]
3. List what it publishes: each event type with its schema, version and payload kind (EV-1, EV-4, EV-6). Declare them in its contract.
4. List what it consumes, and for each consumed type the handler and what it records (IC-1).
5. List every query that needs another service's data. Choose composition or a view by § 8.1 (QV-1). For each view: its rebuild path and its bootstrap source (QV-4).
6. List every operation that changes another service's data. Write each as a saga by § 7: its steps and their classes, compensations, pivot, coordination, countermeasures, timeouts and how the caller learns the outcome (SG-1 to SG-7).
7. Decide whether it is event-sourced. The default is no. If yes, write down the § 5.1 case and the personal-data design (ES-4, ES-5).
8. Make every change publish through the outbox, in the same transaction (EV-2).
9. Run the conformance suite in CI. It must pass before the first release (CH-3).

---

## 12. Bringing an existing service into line

1. Take the service's row in the gap register.
2. Fix the **R** cells first, because they change the shape. Fix the **X** cells next.
3. Apply the strangler order [R-BOOK] ch. 13: add the event the owner was missing (EV-1) before any consumer stops reading the owner's data (DB-1). Run the view beside the old read until they match (QV-4), then cut over.
4. **[AUGUR]** A service whose **R** cells outnumber its **C** cells SHOULD be rebuilt from the template, not patched, because past that point a patch changes more than a rebuild does.
5. Each **S** cell waits for the missing standard to be written ([§ 13](#13-standards-not-yet-written)).

---

## 13. Standards not yet written

These patterns sit next to this standard and are needed, but are out of its scope. Each is a candidate follow-up issue.

| Missing standard | Why it is needed |
| --- | --- |
| Commands and the API contract | Idempotency keys, timeouts, retries, error shapes, versioning of synchronous APIs (rule 6.1 assumes them) |
| Resilience for synchronous calls | Circuit breaker, bulkhead, deadlines, used by API composition and command calls. [MS-CHASSIS] names Circuit Breaker as a related pattern |
| External systems as saga participants | Identity provider, authorisation store, object store, container runtime: their own idempotency and compensation |
| Data lifecycle across services | Erasure and retention of personal data held in views and events |
| Multi-tenancy and scoping | How scope (floor) is carried, checked and isolated in events, views and sagas |
| Operations components | Provisioners, backups, network sidecars and status pages need some reach across services' data or state. Define what they may touch, with which credentials, and how they expose state (an endpoint, not shared files) |
| Request-scoped snapshots | A copy of another service's data taken during a request, for an authorisation check. Allowed as an exception, or replaced by a view built from events ([ADR-0079] says the latter) |
| Testing collaboration | Consumer-driven contract tests between publisher and consumer, and the fault-injection harness behind [§ 9](#9-conformance-criteria) |
| Observability | Health check API, log aggregation, exception tracking and audit logging, beyond the correlation and lag rules of [§ 8a](#8a-correlation-and-observability) [R-BOOK] ch. 11 |
| Service security | How services authenticate to each other and to the broker, and how their secrets are held [R-BOOK] ch. 11 |
| Chassis and template releases | How chassis and template versions are released, how long old ones are supported, and how services take them up |

---

## Sources

| Key | Source |
| --- | --- |
| MS-DBPS | Richardson, "Pattern: Database per service", microservices.io/patterns/data/database-per-service.html |
| MS-SHARED | Richardson, "Pattern: Shared database", microservices.io/patterns/data/shared-database.html |
| MS-SAGA | Richardson, "Pattern: Saga", microservices.io/patterns/data/saga.html |
| MS-CQRS | Richardson, "Pattern: CQRS", microservices.io/patterns/data/cqrs.html |
| MS-ES | Richardson, "Pattern: Event sourcing", microservices.io/patterns/data/event-sourcing.html |
| MS-DE | Richardson, "Pattern: Domain event", microservices.io/patterns/data/domain-event.html |
| MS-AGG | Richardson, "Pattern: Aggregate", microservices.io/patterns/data/aggregate.html |
| MS-OUTBOX | Richardson, "Pattern: Transactional outbox", microservices.io/patterns/data/transactional-outbox.html |
| MS-POLL | Richardson, "Pattern: Polling publisher", microservices.io/patterns/data/polling-publisher.html |
| MS-TLT | Richardson, "Pattern: Transaction log tailing", microservices.io/patterns/data/transaction-log-tailing.html |
| MS-IC | Richardson, "Pattern: Idempotent Consumer", microservices.io/patterns/communication-style/idempotent-consumer.html |
| MS-APIC | Richardson, "Pattern: API Composition", microservices.io/patterns/data/api-composition.html |
| MS-MSG | Richardson, "Pattern: Messaging", microservices.io/patterns/communication-style/messaging.html |
| MS-TEMPLATE | Richardson, "Pattern: Service template", microservices.io/patterns/service-template.html |
| MS-CHASSIS | Richardson, "Pattern: Microservice chassis", microservices.io/patterns/microservice-chassis.html |
| MS-SAGA-BLOG3 | Richardson, "Developing sagas, part 3" (15 Aug 2019), microservices.io/post/sagas/2019/08/15/developing-sagas-part-3.html |
| R-BOOK | Richardson, *Microservices Patterns*, 1st ed. (Manning, 2018). Chapters verified by title: ch. 3 interprocess communication (including transactional messaging); ch. 4 sagas (4.1–4.4, with 4.3 "Handling the lack of isolation"); ch. 5 "Designing business logic in a microservice architecture" (its coverage of domain events is believed, not verified); ch. 6 event sourcing (6.1–6.3); ch. 7 queries (7.1 composition, 7.2 CQRS, 7.3 designing views, 7.4 DynamoDB); ch. 11 production-ready services (§ 11.4 chassis); ch. 13 refactoring to microservices. Subsection numbers below these are unverified. |
| R-BOOK-2E | Richardson, *Microservices Patterns*, 2nd ed., MEAP (began June 2025; est. Spring 2027): ch. 9–10 sagas, ch. 12–13 queries, manning.com/books/microservices-patterns-second-edition |
| GMS-87 | H. Garcia-Molina and K. Salem, "Sagas", *Proc. ACM SIGMOD 1987*, pp. 249–259, cs.cornell.edu/andru/cs711/2002fa/reading/sagas.pdf. Supports semantic compensation, the T/C guarantee, no isolation, the persisted log and resume, and backward and forward recovery. It does not support idempotence or a cross-service setting. |
| H-LIFE | Helland, "Life beyond Distributed Transactions: an Apostate's Opinion", CIDR 2007, ics.uci.edu/~cs223/papers/cidr07p15.pdf. Supports at-least-once delivery, idempotence, per-partner activities, and tentative operations that confirm or cancel. It never mentions sagas, compensation or retry-until-success. |
| V-IDDD | Vernon, *Implementing Domain-Driven Design* (2013), ch. 8 "Domain Events" and ch. 10 "Aggregates". Ch. 10 read from the publisher's sample, ciscopress.com/content/images/9780321834577/samplepages/0321834577.pdf |
| V-EAD | Vernon, "Effective Aggregate Design", Parts I–III (2011), dddcommunity.org/wp-content/uploads/files/pdf_articles/Vernon_2011_1.pdf and Vernon_2011_2.pdf |
| IDDD-SAMPLES | Vernon, IDDD_Samples `DomainEvent.java`, github.com/VaughnVernon/IDDD_Samples/blob/master/iddd_common/src/main/java/com/saasovation/common/domain/model/DomainEvent.java |
| Y-CQRS | Young, "CQRS Documents" (2010), cqrs.files.wordpress.com/2010/11/cqrs_documents.pdf |
| Y-VERS | Young, *Versioning in an Event Sourced System* (Leanpub, last updated 9 Apr 2017, "90% complete"), leanpub.com/esversioning. Cited by chapter. |
| Y-DDDEU16 | Young at DDD Europe 2016, as reported by InfoQ (secondary), infoq.com/news/2016/04/event-sourcing-anti-pattern |
| MS-LEARN-SAGA | Microsoft Azure Architecture Center, "Saga design pattern", learn.microsoft.com/en-us/azure/architecture/patterns/saga |
| MS-ASYNC-RR | Microsoft Azure Architecture Center, "Asynchronous Request-Reply pattern", learn.microsoft.com/en-us/azure/architecture/patterns/async-request-reply |
| AZ-ES | Microsoft Azure Architecture Center, "Event Sourcing pattern", learn.microsoft.com/en-us/azure/architecture/patterns/event-sourcing |
| AZ-CQRS | Microsoft Azure Architecture Center, "CQRS pattern", learn.microsoft.com/en-us/azure/architecture/patterns/cqrs |
| AZ-MV | Microsoft Azure Architecture Center, "Materialized View pattern", learn.microsoft.com/en-us/azure/architecture/patterns/materialized-view |
| MS-NET-EVENTS | Microsoft .NET microservices guide, "Subscribing to events", learn.microsoft.com/en-us/dotnet/architecture/microservices/multi-container-microservice-net-applications/subscribe-events |
| MS-NET-DE | Microsoft .NET microservices guide, "Domain events: design and implementation", learn.microsoft.com/en-us/dotnet/architecture/microservices/microservice-ddd-cqrs-patterns/domain-events-design-implementation |
| AWS-SAGA-CHOREO | AWS Prescriptive Guidance, "Saga choreography pattern", docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-choreography.html |
| AWS-SAGA-ORCH | AWS Prescriptive Guidance, "Saga orchestration pattern", docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/saga-orchestration.html |
| TEMPORAL-SAGA | Temporal docs, "Saga pattern", docs.temporal.io/design-patterns/saga-pattern.md |
| McC-17 | McCaffrey, "Distributed Sagas: A Protocol for Coordinating Microservices", J On The Beach 2017, speakerdeck.com/caitiem20/distributed-sagas-a-protocol-for-coordinating-microservices |
| MKN-15 | McCaffrey, Kingsbury and Narula, "Distributed Sagas" (informal draft, 2015), raw.githubusercontent.com/aphyr/dist-sagas/master/sagas.pdf |
| OXIDE-419 | Oxide RFD 419, "Only YOU can prevent unwinding sagas", rfd.shared.oxide.computer/rfd/0419 |
| BRANDUR-IK | Leach, "Implementing Stripe-like Idempotency Keys in Postgres" (2017), brandur.org/idempotency-keys |
| RUCKER | Rücker, "How to tame event-driven microservices" (2019), dev.to/berndruecker/how-to-tame-event-driven-microservices-2chh |
| EVENTUATE | Eventuate Tram docs, eventuate.io/docs/manual/eventuate-tram/latest/getting-started-eventuate-tram.html |
| EVENTUATE-SAGA | Eventuate Tram Sagas, Postgres schema, raw.githubusercontent.com/eventuate-tram/eventuate-tram-sagas/master/eventuate-tram-sagas-spring-flyway/src/main/resources/flyway/postgresql/V1000__tram-saga-schema.sql |
| DBOS-WF | DBOS docs, workflows, docs.dbos.dev/typescript/tutorials/workflow-tutorial |
| DBOS-STEP | DBOS docs, steps, docs.dbos.dev/typescript/tutorials/step-tutorial |
| DBOS-COMM | DBOS docs, workflow communication, docs.dbos.dev/typescript/tutorials/workflow-communication |
| DBOS-OUTBOX | DBOS docs, outbox (Python example), docs.dbos.dev/python/examples/outbox |
| NSB-OUTBOX | Particular, NServiceBus outbox, docs.particular.net/nservicebus/outbox/ |
| NSB-HEADERS | Particular, NServiceBus message headers, docs.particular.net/nservicebus/messaging/headers |
| NSB-TIMEOUT | Particular, NServiceBus saga timeouts, docs.particular.net/nservicebus/sagas/timeouts |
| MT-OUTBOX | MassTransit, outbox, masstransit.massient.com/documentation/configuration/middleware/outbox |
| CE | CloudEvents 1.0 specification, github.com/cloudevents/spec/blob/main/cloudevents/spec.md |
| CE-SEQ | CloudEvents, sequence extension, github.com/cloudevents/spec/blob/main/cloudevents/extensions/sequence.md |
| CE-PART | CloudEvents, partitioning extension, github.com/cloudevents/spec/blob/main/cloudevents/extensions/partitioning.md |
| CE-TRACE | CloudEvents, distributed tracing extension, github.com/cloudevents/spec/blob/main/cloudevents/extensions/distributed-tracing.md |
| CE-AUTH | CloudEvents, authcontext extension, github.com/cloudevents/spec/blob/main/cloudevents/extensions/authcontext.md |
| ARK-CORR | Arkency, "Correlation id and causation id in evented systems", blog.arkency.com/correlation-id-and-causation-id-in-evented-systems/ |
| W3C-TC | W3C, "Trace Context", Recommendation (2021), w3.org/TR/trace-context/ |
| OTEL-MSG | OpenTelemetry semantic conventions, messaging spans (status: Development), opentelemetry.io/docs/specs/semconv/messaging/messaging-spans/ |
| MORLING-IK | Morling, "On Idempotency Keys", morling.dev/blog/on-idempotency-keys/ |
| DUD-PGORDER | Dudycz, "How Postgres sequences issues can impact your messaging guarantees" (2022), event-driven.io/en/ordering_in_postgres_outbox/ |
| DUD-IE | Dudycz, "Internal and external events" (2023), event-driven.io/en/internal_external_events/ |
| PG-FUNC | PostgreSQL docs, system information functions, postgresql.org/docs/current/functions-info.html |
| PG-SEQ | PostgreSQL docs, sequence functions, postgresql.org/docs/current/functions-sequence.html |
| PG-LOGDEC | PostgreSQL docs, logical decoding concepts, postgresql.org/docs/current/logicaldecoding-explanation.html |
| PG-SCHEMAS | PostgreSQL docs, schemas, postgresql.org/docs/current/ddl-schemas.html |
| PG-PRIV | PostgreSQL docs, privileges, postgresql.org/docs/current/ddl-priv.html |
| PG-NOTIFY | PostgreSQL docs, NOTIFY, postgresql.org/docs/current/sql-notify.html |
| PG-LOCK | PostgreSQL docs, explicit locking, postgresql.org/docs/current/explicit-locking.html |
| KAFKA-INTRO | Apache Kafka, introduction, kafka.apache.org/intro |
| KAFKA-DESIGN | Apache Kafka, design and log compaction, kafka.apache.org/41/design/design/ |
| KAFKA-CONSUMER | Apache Kafka, consumer configs, kafka.apache.org/41/configuration/consumer-configs/ |
| DBZ-PG | Debezium, PostgreSQL connector, debezium.io/documentation/reference/stable/connectors/postgresql.html |
| DBZ-OUTBOX | Debezium, outbox event router, debezium.io/documentation/reference/stable/transformations/outbox-event-router.html |
| DBLOG | Andreadis and Ma, "DBLog: A Watermark Based Change-Data-Capture Framework" (2020), arxiv.org/abs/2010.12597 |
| CF-ERR | Confluent, "Error handling patterns in Kafka", confluent.io/blog/error-handling-patterns-in-kafka/ |
| CF-COMPAT | Confluent Schema Registry, schema evolution and compatibility, docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html |
| CF-MAVEN | Confluent Schema Registry, Maven plugin, docs.confluent.io/platform/current/schema-registry/develop/maven-plugin.html |
| YOK-JSON | Yokota, "Understanding JSON Schema Compatibility" (2021), yokota.blog/2021/03/29/understanding-json-schema-compatibility/ |
| ASYNCAPI-DIFF | `@asyncapi/diff`, github.com/asyncapi/diff |
| F-ES | Fowler, "Event Sourcing" (2005), martinfowler.com/eaaDev/EventSourcing.html |
| F-EDA | Fowler, "What do you mean by 'Event-Driven'?" (2017), martinfowler.com/articles/201701-event-driven.html |
| F-CQRS | Fowler, "CQRS", martinfowler.com/bliki/CQRS.html |
| F-TR | Fowler, "Tolerant Reader", martinfowler.com/bliki/TolerantReader.html |
| KURRENT | KurrentDB client docs, appending events, docs.kurrent.io/clients/java/v1.2/appending-events |
| KLEP-15 | Kleppmann, "Turning the database inside out" (2015), martin.kleppmann.com/2015/03/04/turning-the-database-inside-out.html |
| REDIS-RDI | Redis Data Integration, "CDC offsets and source retention", redis.io/docs/latest/integrate/redis-data-integration/cdc-offsets-and-retention/ |
| BREX-CDC | Brex, "Making CDC snapshot merges correct", part 2, brex.com/journal/making-cdc-snapshot-merges-correct/part-2 |
| BDB-RYW | Oracle Berkeley DB, read-your-writes consistency, docs.oracle.com/cd/E17276_01/html/programmer_reference/rep_ryw.html |
| CRUFT | cruft, cruft.github.io/cruft/ |
| COPIER | Copier, updating a project, copier.readthedocs.io/en/stable/updating/ |
| PROJEN | projen, pypi.org/project/projen/0.79.3 |
| PGBOSS | pg-boss, pgboss.io |
| EMMETT | Emmett, event-driven-io.github.io/emmett/getting-started.html |
| ADR-0005 | AUGUR ADR 0005: services own a Postgres schema each; no service reads another's tables |
| ADR-0079 | AUGUR ADR 0079, cited in § 13 for building on domain events (not verified) |
| ADR-0104 | AUGUR ADR 0104: events read by floor and declared topic, 410 on a pruned cursor, versioned event types |
| PDR-025 | AUGUR PDR-025: the domain is event-driven |

**What was read.** The research for this revision read these directly on 17 Nov 2026: the microservices.io pattern pages; GMS-87, H-LIFE and Y-CQRS in full; V-IDDD ch. 10 in the publisher's sample; V-EAD; and the pages of the other keys above that give a URL (vendor documentation, specifications, articles and talks), except as noted below. Y-DDDEU16 is a secondary report, not Young's own words. ADR-0104 and PDR-025 were read directly from AUGUR's handbook. They are AUGUR decisions, not literature, so they support only rules marked [AUGUR].

**Still unverified.** R-BOOK's body text and its subsection numbers: only chapter and section titles were read, so check any section number before relying on it. R-BOOK-2E beyond its chapter openings. Y-VERS beyond its table of contents: the rules that cite its chapters rest on their titles. V-IDDD ch. 8. Kleppmann's *Designing Data-Intensive Applications* ch. 11, which was not readable and is not cited. ADR-0005 and ADR-0079 were not re-read for this revision.
