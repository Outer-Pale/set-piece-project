# ADR 0025 · Audit logging

## Status

- **Status:** Proposed, 19 Nov 2026. Accepted in drafting on 19 Nov 2026: Harry ruled 25.1 (the trail is built from events) and that every event carries an actor, then accepted 25.2 to 25.4 as drafted. Rule N-1 was corrected on acceptance and N-5 added, for the reason given under 25.3. Not final, because the whole chassis design is work in progress.
- **Flagged for rework:** 19 Nov 2026. Master ADR 0007 (`docs/adr/`) chose Apache Kafka over NATS JetStream. The audit streams become audit topics. Not yet reworked.
- **Amended:** 19 Nov 2026, by Harry's rulings on the second design review: R3, audit records are a kind of their own with their own subjects and envelope rule; R7, refusal records are bounded.
- **Amended:** 19 Nov 2026, by Harry's rulings on the independent review: I4, the actor is carried in the CloudEvents auth context attributes; I14, permission changes enter the trail as events from the permissions service.
- **Batch:** 5 (cross-cutting, from the 18 Nov review)
- **Chassis package:** `@outer-pale/chassis-events` (the actor on events, the audit call)
- **Reversal cost:**
  - **High for the actor on events**, because it is an envelope attribute and the envelope is permanent (ADR 0012).
  - Low for the audit call. It is one function in the chassis.

## Context

Operational logs (ADR 0015) are for finding faults. They can be dropped, they are kept for a short time, and they are not tied to a change committing. They cannot answer "who changed this, and when" with any authority. No record covers that.

The pattern is [Audit logging](https://microservices.io/patterns/observability/audit-logging.html): "Record user activity in a database." The pattern page names its own drawback, that "the auditing code is intertwined with the business logic", and points to event sourcing as "a reliable way to implement auditing".

Two earlier rulings change the picture:

- **Every change to an aggregate is published as an event** (ADR 0023, 23.2), through the outbox, in the same transaction as the change (ADR 0012). So a complete, ordered record of every change already leaves every service, whether or not the service is event-sourced.
- **Events are kept for 30 days** in the broker (ADR 0011). That is not long enough for an audit trail, so something must store them durably.

This record covers the chassis only. The audit service, how long it keeps records, and who may read them are decided a level above.

### Decision drivers

1. No audit code in a service's business logic
2. An audit record exists if and only if the change committed
3. Every record says who caused it
4. Personal data can still be erased
5. One place answers "what did this person do"

## Decision

### 25.1 Where the trail comes from

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. From events: a platform audit service subscribes to every service's events and stores them durably** | Services write nothing for changes. A record exists exactly when the change committed, because both come from one transaction. One place to ask | Each event must say who caused it. Actions that change nothing are not events. The audit service must be allowed to read every stream |
| B. Each service writes audit rows in its own database | Atomic with the change. No dependency on the broker | Audit code in every service, which is the pattern's stated drawback. No single place to ask |
| C. Audit as log lines | Nothing to build | Logs can be dropped and are not tied to the commit. Not an authoritative record |

**Decided (Harry, 19 Nov 2026): A.**

### 25.2 Who is recorded

A trail built from events is only as good as the actor on each event. ADR 0021 (21.1, option B) proposes an `actor` attribute in the envelope, filled by the chassis and never by the caller.

| Rule | Detail |
|---|---|
| U-1 | Every event carries `actor`: the person and the client of the producing request, or the producing service when no person was involved. Ruled by Harry on 19 Nov (ADR 0021, 21.1 option B) It is carried in the CloudEvents auth context attributes `authtype` and `authid` (ADR 0012, 12.1) |
| U-2 | The person is recorded as an opaque id, never a name or an email address. The identity service can resolve the id while the person exists |
| U-3 | A change made by a handler, saga step or job records the actor of the context that started it (ADR 0021, 21.2), and the service that carried it out |
| U-4 | The actor is set from the verified context. A service cannot set it |

### 25.3 Actions that change nothing

Some things worth auditing are not changes to an aggregate, so no event exists for them.

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. One chassis call, `trx.audit(action, subject)`, written through the outbox as an event of its own** | Cannot be lost. Same envelope, same actor, same path as every other audit record. Services call it in a few named places only | A small amount of audit code returns to the service for these cases |
| B. Derive them from operational logs | No code | Lossy, as in 25.1 C |
| C. Do not audit them | Simplest | No record of a refused permission or of who read sensitive data |

**Decided (Harry, 19 Nov 2026): A.**

| Rule | Detail |
|---|---|
| N-1 | The chassis itself records a refused permission check (ADR 0008), with no service code. It writes the audit event in its own short transaction, because the request's transaction rolls back when the check is refused. It writes at most one such record per actor, action and object per minute, carrying a count, so a refused caller cannot flood the outbox (ruled 19 Nov, R7) |
| N-2 | A service calls `trx.audit` for a read of data it declares sensitive. Which data is sensitive is the service's decision |
| N-3 | Sign-in and sign-out are recorded by the identity service, not by the chassis |
| N-4 | An audit record is its own kind in the outbox, not an event about an aggregate (ruled 19 Nov, R3). It is published on `audit.<svc>.<action>.<actor>`, in the service's `AUDIT_<SVC>` stream (ADR 0011). It carries no `aggregateversion` and is keyed by the actor (ADR 0012, 12.1). `trx.audit` does not go through `trx.change`, so a read never changes a version. A service with no database cannot write one; it logs with a stable `event` code instead |
| N-5 | A request rejected for a bad or missing token is **not** an audit event. It has no verified tenant and no verified actor, and an audit record needs both. It is logged with a stable `event` code (ADR 0015) |
| N-6 | Grants and revokes enter the trail as events published by the permissions service (ADR 0008, W-8) (ruled 19 Nov, I14) |

**Corrected on acceptance (19 Nov), and confirmed by Harry the same day:** the draft had the chassis audit rejected tokens too. That cannot work, for the reason in N-5, so it moved to the operational log. The draft also did not say that a refusal's audit event needs its own transaction; N-1 now does.

### 25.4 What an audit record may hold

| Rule | Detail |
|---|---|
| H-1 | An audit record is the event as published: who, what, which aggregate, its version, when, the tenant and the correlation id (ADR 0015). Nothing is added for audit |
| H-2 | Because the actor is an opaque id (U-2), erasing a person removes the link to them without rewriting any audit record |
| H-3 | A `state` event carries the aggregate's full state (ADR 0023, P-2), which may include personal data. Whether the audit service stores the payload or only the envelope is decided with the audit service, a level above |

## Consequences

- **Positive:**
  - Changes are audited with no code in any service.
  - A record exists exactly when the change committed.
  - Audit works the same for event-sourced services and the rest.
  - The correlation id ties an audit record to its logs and traces.
- **Negative:**
  - Audit depends on the envelope carrying the actor, which is one more permanent attribute.
  - The audit service must keep up. If it falls behind the broker's 30 days, records are lost unless it rebuilds from the owners' snapshot routes, which hold current state, not history.
  - Reads and refusals still need a call in the service or the chassis.
  - The trail trusts each producer for the actor. A compromised service could publish a false one.
- **Changes to other records:** made on 19 Nov 2026: ADR 0021 21.1 (option B ruled) and ADR 0012 12.1 (the envelope gains `actor`). ADR 0008 (rule Z-9: the chassis records refused checks).
- **Parked for the level above:** the audit service itself; how long it keeps records; who may read them; whether it stores payloads; whether records must be tamper-evident.

### Confirm in the walking skeleton

- A change made through the API appears as one audit record with the caller's id.
- A change that rolls back leaves no audit record.
- A change made by a saga step records the person who started the saga.
- A refused permission check appears in the trail.
- No audit record contains a name or an email address in the actor.

### Revisit when

- The audit service cannot keep within the broker's retention. Lengthen retention for audit, or give it its own durable stream.
- A regulator requires tamper-evident records. Add signing at the audit service.
- A service needs to audit something this record does not cover.
