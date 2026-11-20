# ADR 0025 · The event contract

## Status

- **Status:** Accepted, 20 Nov 2026. That the connector sets the source (R-25.1) rests on ADR 0029, accepted on 20 Nov 2026.
- **Level:** Architecture
- **Serves:** S-6, S-7, S-8, S-10, S-13, S-15 · **Within:** C-1, C-3
- **Reversal cost:** High. Events are stored and replayed, and every publisher and consumer is written against the contract. A mistake in the envelope cannot be edited out of history.
- **Chassis records affected:** 0012 (the envelope travels as Kafka headers; Debezium publishes it), 0023 (how a consumer uses versions; no event topic is compacted in the first release). The rules themselves are those of chassis ADRs 0012, 0021, 0023 and 0025.

## Context

An event contract is the promise a publisher makes to everyone who reads its messages. It has four parts: what every message carries (the envelope), how its data is described (the schema), how it may change, and whether it carries ids only or the full state. Read models (ADR 0011), audit (ADR 0017), sagas (ADR 0009) and tenancy (ADR 0021) all rely on it.

Delivery is at least once, and after a recovery it can be out of order (ADR 0010). The contract has to make that safe.

### Options considered

| Part | Chosen | Not taken |
|---|---|---|
| Envelope | **CloudEvents**, a vendor-neutral standard with a Kafka binding ([Kafka protocol binding](https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/bindings/kafka-protocol-binding.md)) | A home-made envelope: nothing to conform to, and nothing to reuse |
| Data format | **JSON, described by JSON Schema** | Avro or Protobuf: smaller and faster, but they need a registry to be practical and cannot be read by eye |
| Schema checking | **In the publisher before commit, and again in the consumer.** No registry service | A schema registry: one more container, checking what the chassis already checks |
| Order at the consumer | **Newer wins for state events; strict order only for a consumer that declares it** | Strict order for every consumer: it cannot start from a compacted topic, a snapshot, or the middle of a topic |

## Decision

### The envelope

**Every message is a CloudEvents event in binary mode: the attributes travel as Kafka headers and the data is the record value.** Besides the standard attributes (id, source, type, subject, time, data schema), every message carries:

| Attribute | What it is | Set by |
|---|---|---|
| Source | The publishing service | The connector's generated configuration (ADR 0029), never the service |
| Subject | What the message is about: the thing's id for an event or an audit record, the saga's id for a command or a reply, the relationship for a permission write. It is also the Kafka record key, so related messages stay in order | The chassis |
| Tenant | The organisation it belongs to | The chassis, from the transaction |
| Actor | Who caused it: a person as an opaque id, a service, or the operator for a command run on the host (ADR 0003, R-03.12) | The chassis, from the verified context |
| Aggregate version | The version of the thing after this change; for a permission write, the relationship's number from its sequence (ADR 0022, R-22.9) | The chassis, from the row or the sequence |
| Correlation id and causation id | The business operation it belongs to, and the message that caused it | The chassis, from the context |
| Trace context | The link back to the request that caused it | The chassis |
| Scope | Optional and reserved for the layer above the chassis. Not carried until that layer defines it | Not the chassis |

### Kinds of message

| Kind | What it is | Key | Topic belongs to |
|---|---|---|---|
| Event | Something changed in a thing | The thing's id | The service that owns the thing |
| Command | An orchestrator tells a participant to do a step (ADR 0009) | The saga's id | The orchestrating service |
| Reply | A participant answers a command | The saga's id | The participant |
| Audit record | Something accountable: a change a service declares so, a refused check, or an audited read (ADR 0017) | The id of the thing it concerns | The service that wrote it |
| Permission write | A grant, written with the change it belongs to (ADR 0022, R-22.8). It carries a version, is read by the users service only, from every owner's topic, and is parked when it fails, never refused | The relationship | The service that owns the thing |

Every topic has exactly one publishing service. A command, a reply and an audit record are not changes to a thing, so they carry no aggregate version.

### Rules

| ID | Rule |
|---|---|
| R-25.1 | A service sets none of the envelope attributes. The chassis sets them when it writes the outbox row, and the connector sets the source |
| R-25.2 | Each event type and version has a JSON Schema, generated from the service's code and published in its contract package |
| R-25.3 | A message is checked before the change commits, so a bad message fails the change and never reaches the outbox: against its schema, that the topic it will be routed to is one the service declares, and that it is within the broker's size limit |
| R-25.4 | A consumer checks again on receipt, ignores fields it does not know, treats a header with no value as absent, records and skips an event whose type it does not know, parks an event with a missing or wrongly typed required field, and refuses a command addressed to it that has one or whose type it does not know (ADR 0009, R-09.10); a command addressed to another participant it skips (ADR 0009, R-09.2). It takes a type only from the topic of the service that is declared to publish it, and records and skips it from anywhere else, as it does a type it does not know, so one service cannot speak for another's things on its own topic, and cannot hold up a key in another service's consumers by doing so. A consumer that begins to handle a type it used to skip does not receive the earlier ones from the topic: it rebuilds from the snapshot route (ADR 0011, R-11.4) |
| R-25.5 | Within a schema version, only additions: a new optional field. Removing, renaming or retyping a field is a new schema version, published on its own topic beside the old one until no consumer reads the old one. A consumer that starts to read a topic it did not read in the release before first reads the old topic to its end, or rebuilds from the snapshot route (ADR 0011, R-11.4); that holds when a release is applied again after an undo. The old topic is removed only when no outbox row is still routed to it, which apply checks, because a row kept under ADR 0010, R-10.4 can be sent again |
| R-25.6 | Every change to a thing is published, numbered by the thing's version, with no gaps. The database refuses two writers at the same number. A change published in two schema versions is two outbox rows with the same number, one per topic |
| R-25.7 | Each event type declares its kind of content: a notification, carrying ids and a little context, or state, carrying everything a consumer may see. Anything a read model is built from publishes state. A delete is a state event with a deleted marker |
| R-25.8 | **A consumer of state events applies an event only if its version is higher than the one it holds for that thing.** An equal or older one is dropped. A gap is harmless, because each state event carries the whole state. This is the default |
| R-25.9 | A consumer that needs every version in order declares itself sequential. It applies version *n* only after *n − 1*, per topic and thing, holds a later one behind the gap, reads a topic that its publisher declares as kept for good and never compacted, and states the version it starts from. The chassis builds no sequential consumer until a service declares one |
| R-25.10 | A message carries no secret. Personal data in a message is declared as such in its schema |

## Consequences

- **Positive:**
  - A repeat, an old event and an out-of-order event are all safe for a consumer of state events, with no bookkeeping beyond one version per thing.
  - A read model is built from the owner's snapshot route, and a new consumer can join at any point (ADR 0011).
  - Every message says whose it is and who caused it, and its sender cannot be forged by another service.
  - A breaking change cannot ship by accident.
- **Negative:**
  - The envelope is permanent, with six platform attributes on every message, beside the standard ones.
  - Publishing every change puts more on the broker than publishing only what others need.
  - A sequential consumer (R-25.9) is the costly case: it cannot be rebuilt from a compacted topic, and one missing version stops that thing until a person acts. It should be rare.
  - With no registry, nothing outside the publisher stops a bad message from code that bypasses the chassis. Consumers are the second check.
  - Messages are kept and replayed, so personal data in them outlives a deletion in the owning service. See the open questions.
- **Measured.** Debezium's outbox router wrote the envelope's attributes as `ce_` headers from outbox columns and from the connector's configuration, an empty column arriving as a header with no value, with the thing's id as the record key, from an outbox under forced row-level security (`evidence/capacity-spike/results.md`).
- **Modelled.** `evidence/models/outbox_model.py` explores every interleaving of the faults in ADR 0010. Newer-wins ends at the latest version in every case. On a compacted topic it does so only because the outbox is re-read in commit order (ADR 0010, R-10.4): Kafka compacts by position, not by version. A sequential consumer holds on a kept topic and fails on a compacted one, which is why R-25.9 forbids it.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-25.1 | S-10, R-25.5: each schema differs from every earlier schema of its version only by added optional fields | A script in the chassis that compares the committed schemas with those at the last release, on every pull request | Block |
| FF-25.2 | R-25.2: regenerating the schemas from code gives the committed contract package | Generator with `--check`, on every pull request | Block |
| FF-25.3 | R-25.1, R-25.3, R-25.10: every outbox row written in the smoke test has every envelope attribute and none of the declared secrets, and a change rolls back when its message is invalid, is routed to an undeclared topic, or is over the size limit | Conformance test, per service | Block |
| FF-25.4 | R-25.8, R-25.9: the consumer drops repeats and older versions, and a sequential consumer holds a gap. R-25.4: it tolerates an unknown field and a header with no value, skips an unknown event type, parks a malformed event and refuses a malformed or unknown command | `python docs/adr/evidence/models/outbox_model.py` for R-25.8 and R-25.9. Runnable now. The model has no fields or headers, so R-25.4 is checked by the chassis's consumer conformance test, on every chassis pull request | Block |
| FF-25.5 | R-25.6: two concurrent writers at the same version leave one change, with one outbox row for each schema version it is published in | Conformance test against real Postgres, per service | Block |
| FF-25.6 | R-25.1: the envelope reaches Kafka intact: each attribute the chassis sets is a `ce_` header, the key is the subject, and the source is the connector's | `evidence/capacity-spike/run-tests.sh` now, which checks that each header is there and not yet what it holds; the same with values on the walking skeleton, on every release and every Debezium upgrade | Block the release |
| FF-25.7 | R-25.7, R-25.9, R-25.10: every declared event type names its kind of content; every declared consumer names its kind, and a sequential one reads no compacted topic, and only a topic declared as kept for good; every schema field holding personal data is marked | Script over the generated declarations (ADR 0015) | Block |

### Open questions

- **Personal data in messages:** how an erasure reaches topics, read models, parked messages and logs. Part of the personal-data question in the README.
- **Fields an admin adds to the standard object model** (product definition). Schemas here are generated from code, so a field added at run time has no place yet. Deferred on purpose; see "Revisit when".
- What happens to a row the broker still refuses after R-25.3. It would stop that service's connector, and the supervisor would restart it against the same row (ADR 0010, R-10.12).

### Revisit when

- An application written by someone else publishes events. Add a schema registry then.
- Admin-defined fields are scheduled. Decide then whether a schema reserves one open object for them, checked against definitions held at run time.
- Publishing every change floods the broker.
