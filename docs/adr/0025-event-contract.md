# ADR 0025 · The event contract

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry, who asked for the chassis design to be carried through. That includes keeping JSON and having no schema registry.
- **Reversal cost:** **High.** Events are stored and replayed, and every publisher and consumer is written against the contract. A mistake in the envelope cannot be edited out of history.

## Context

An event contract is the promise a publisher makes to everyone who reads its events. It has four parts: what every event carries (the envelope), how its data is described (the schema), how it may change, and whether it carries ids only or the full state.

Harry ruled on each part over 18 and 19 Nov, in chassis ADRs 0012, 0021, 0023 and 0025. This record brings those rulings up to the platform level in one place and decides nothing new. The transport changed afterwards, to Kafka with Debezium (ADRs 0007 and 0010); what that changes is listed below.

## Decision

### The envelope

**Every event is a CloudEvents event.** Besides the standard attributes (an id, the publishing service, the event type, the thing it is about, the time, and a link to its schema), every event carries:

| Attribute | What it is | Set by |
|---|---|---|
| Tenant | The organisation the event belongs to | The chassis, from the transaction |
| Actor | Who caused it: a person as an opaque id, or a service. Carried in the CloudEvents auth context attributes | The chassis, from the verified context |
| Aggregate version | The version of the thing after this change | The chassis, from the row |
| Correlation id and causation id | The business operation it belongs to, and the message that caused it | The chassis, from the context |
| Partition key | The id of the thing, so its events stay in order | The chassis |
| Trace context | The link back to the request that caused it | The chassis |
| Scope | Optional and reserved. Its meaning belongs to the platform layer above the chassis | Not the chassis |

A service sets none of these. There are three kinds of message: an **event**, a **command** and an **audit record**. An event carries every attribute. A command and an audit record are not about a change to a thing, so they carry no aggregate version.

### The schema

- **Each event type and version has a schema,** generated from the service's code and published as JSON Schema.
- **The data is JSON.**
- **There is no schema registry service.** The schemas live in each service's contract package and at the address each event links to.
- **An event is checked against its schema before the change commits,** so an invalid event fails the change. A consumer checks again on receipt, ignores fields it does not know, and sets aside an event with a missing or wrongly typed required field.

### How an event type may change

- **Within a version, only additions.** A new optional field is allowed. Removing, renaming or retyping a field is not.
- **Anything else is a new version,** published beside the old one until no consumer reads the old one.
- **CI checks each schema against every earlier schema of its version** and fails the build on a breaking change.

### Version numbers and the kind of event

- **Every change to a thing is published, numbered by its version, with no gaps.** The database refuses two writers at the same number.
- **Each event type declares its kind:** a notification, carrying ids and a little context, or state, carrying everything a consumer may see. Anything a read model is built from publishes state. A delete is a state event with a deleted marker.

## Consequences

- **Positive:**
  - A consumer can tell a repeat, an old event and a missing event apart, from the version alone.
  - Every event says whose it is and who caused it, which is what audit and tenancy depend on.
  - A breaking change cannot ship by accident.
  - JSON can be read by eye and by any tool, and there is one less service to run.
- **Negative:**
  - The envelope is permanent. It now has eight platform attributes on every event.
  - Publishing every change puts more on the broker than publishing only what others need.
  - With no registry, nothing outside the publisher stops a bad event from code that bypasses the chassis. Consumers are the second check.
  - Old versions of an event type must be kept alive until their last reader has moved.
- **Against the chassis records:** no deviation, by design. It is chassis ADR 0012 (the envelope and schemas), chassis ADR 0023 (version numbers and kinds), and the actor from chassis ADRs 0021 and 0025.

### What Kafka and Debezium change

| Detail | Chassis records say | Now |
|---|---|---|
| How the envelope travels | CloudEvents over NATS, attributes as message headers | CloudEvents over Kafka, attributes as Kafka headers. The message key is the partition key |
| What publishes it | The chassis's own relay | Debezium, reading the outbox (ADR 0010). **To confirm:** that Debezium's outbox router can write every envelope attribute as a header from the outbox row |
| Rebuilding a read model | The owner's snapshot route | The snapshot route, or a compacted Kafka topic, which keeps the latest state event per key |

### Options not taken

- **A schema registry.** Kafka's usual pairing: a service that checks every event when it is published. It would be one more container, and the chassis already checks before commit. Revisit if code outside the chassis ever publishes.
- **Avro or Protobuf.** Smaller and faster than JSON, and common with Kafka. They need a registry to be practical and cannot be read by eye.

### Fastify

No plugin applies. Events are published through the outbox inside a database transaction and consumed by the chassis's own consumer, neither of which is part of the HTTP server.

### Still open in the chassis

- Whether ordinary consumers, which keep no version, need any gap detection.
- How an event the broker refuses is set aside on the publisher's side (review finding S16).

### Revisit when

- An application written by someone else publishes events. Add a registry then.
- Publishing every change floods the broker. The fallback is in chassis ADR 0023.
