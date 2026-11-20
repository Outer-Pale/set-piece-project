# ADR 0007 · Apache Kafka for asynchronous events between services

## Status

- **Status:** Accepted, 19 Nov 2026. That clients sign in (R-07.4) rests on ADR 0029, accepted on 20 Nov 2026. R-07.5 follows S-7 as the owner confirmed it that day.
- **Level:** Architecture
- **Serves:** S-6, S-7, S-8, S-12, S-15 · **Within:** C-3, C-4
- **Reversal cost:** High. Topic names, partitioning and delivery behaviour are what every publisher and consumer is written against. Only the chassis's events package talks to the broker, which limits the code to change, not the design.
- **Chassis records affected:** 0011 (reversed: NATS JetStream). 0012, 0020, 0023 and 0025 restate subjects and streams as topics, partitions and consumer groups.

## Context

Services own their data (ADR 0004), so changes travel between them as messages on a shared channel ([messaging](https://microservices.io/patterns/communication-style/messaging.html)). The channel must keep messages in order for each thing, hold them long enough for a consumer to replay, and stop one service publishing under another's name.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| **Apache Kafka** | The reference event log: partitions keyed by the thing, retention, replay from a position, access rules by topic. Log compaction keeps the latest event per key, which gives a second way to rebuild a read model. The widest ecosystem and the standard pairing with Debezium (ADR 0010) | A JVM process on a host that carries much else. More to configure. One position per partition, so a stuck message holds every key behind it unless the consumer parks it. Its durability is designed around replicas, which one node does not have |
| NATS JetStream | One small binary. Per-message acknowledgement | A smaller ecosystem. No log compaction in the same sense. Debezium would need a process per service database |
| A queue in Postgres | Nothing new to run | A queue, not a retained log: no replay from a position |

## Decision

**Apache Kafka carries asynchronous messages between services.** It runs as a single node on the Compose host, in KRaft mode, with the broker and controller combined.

### Rules

| ID | Rule |
|---|---|
| R-07.1 | Only the chassis's events package talks to Kafka. A service publishes through the outbox (ADR 0010) and consumes through the chassis consumer |
| R-07.2 | The record key is the id of the thing the message is about, the saga's id for a command or reply, or the relationship for a permission write, so related messages stay in order (ADR 0025) |
| R-07.3 | Topics are created by the release from the declarations (ADR 0028), with their partitions and retention. No event topic is compacted in the first release (ADR 0011, R-11.4). Automatic topic creation is off |
| R-07.4 | A topic has exactly one publishing service. Clients must sign in. Only Kafka Connect may write message topics, and which topic each connector writes is fixed by its generated configuration. A service may read only the topics it declares, and may use only its own consumer groups (ADR 0029, R-29.5 and R-29.6) |
| R-07.5 | A consumer never blocks a partition on one message. An event that fails because of what is in it is parked, and every other event keeps flowing, later ones for the same thing included (S-7): a newer event makes the parked one harmless when it is redriven (ADR 0025, R-25.8), and a sequential consumer holds at the gap, as it does for any missing version (ADR 0025, R-25.9). A failure that is not the message's fault, such as a database, OpenFGA or a called service being away, parks nothing: the consumer stops reading, waits longer each time, and commits no offset, so a reboot does not leave work waiting for a person (S-12). The chassis tells the two apart, not the handler. It records each attempt before it handles the message, and how the attempt ended. An attempt counts when it ended in a failure of the message's own, or has no ending recorded because the process went down. It does not count when it ended because something else is away: what ADR 0020, R-20.1 counts against a target, which is a network error, a time-out, or a 502, 503 or 504, and an open breaker. A message is parked when its count reaches a stated number, and a command that reaches it is refused. While a dependency is away the consumer waits, however long, and parks nothing, so an outage ends without a person (S-12). A message that keeps bringing its own callee down is not told apart from an outage: it shows as a consumer that has stopped reading, which is an alert (ADR 0018, R-18.4). The operator redrives a parked message, or discards it, with a chassis command (ADR 0003, R-03.12). The command only marks the parked row; the service's own consumer does the work, so two processes never apply one thing. On a discard a sequential consumer moves on past the discarded version (ADR 0025, R-25.9), and the consumer fetches the thing, or for a permission write the relationship, from its owner's snapshot route (ADR 0011, R-11.4), so it still reaches its latest state (S-6). If what the route returns cannot be applied either, that is parked in its turn. A consumer of history fetches nothing on a discard: it records the gap (ADR 0017, R-17.8). Redrives and discards are audit records (ADR 0017), and the command shows ids and errors, never a payload. A command is never parked: one that cannot be handled is answered with a refusal (ADR 0009, R-09.10) |
| R-07.6 | A consumer commits its offset only after its database transaction has committed, and is idempotent (ADR 0010) |
| R-07.7 | Every topic states its retention, and a topic that is not compacted keeps at least fourteen days, as the outbox does (ADR 0010, R-10.4). A consumer group's offsets are kept at least as long as the longest retention of a topic that is not compacted, and a group with no stored offset starts from the earliest record only the first time it runs. A consumer that keeps the current state of things, as a read model and the users service do, does not even then: its first run is a rebuild, in which it fills from the snapshot route and reads the topic from the end it noted (ADR 0011, R-11.4), because a topic kept fourteen days does not hold a thing that last changed before that. A consumer records in its own database, topic by topic, that it has read it, so a topic newly declared to it is a first run for that topic alone. If it then finds no offset, or one that the topic no longer holds, a consumer of current state rebuilds from the snapshot route. A consumer of history, which is the audit store and every reader of commands, replies, notification events and audit records, has no snapshot to turn to: it reads again from the earliest record the topic holds, which what it has kept makes safe (ADR 0009, R-09.5 and ADR 0010, R-10.6), and raises an alert, because records may have been missed (ADR 0018, R-18.4). Neither starts again in silence. The same split holds wherever another rule sends a consumer to the snapshot route, for a type it starts to handle or a new topic (ADR 0025, R-25.4 and R-25.5), and after a restore, when Kafka starts empty (ADR 0028, R-28.11): a consumer of current state rebuilds, and a consumer of history reads the new topic from its earliest record, with what it has kept to drop repeats |
| R-07.8 | The Kafka version is one the chosen Node.js client states it supports |
| R-07.9 | Kafka's data is on a named volume (ADR 0003). With one node there is no replica, so a lost disk loses the log; the outbox tables and the owning databases remain the source |
| R-07.10 | **The broker flushes every record to disk before acknowledging it.** With no replica, an acknowledged record that exists only in memory is lost by a power cut, after Debezium has already moved on. |

## Consequences

- **Positive:**
  - Ordering per thing, retention and replay come from the broker's core design.
  - Stream processing is available later without changing broker.
  - Tested: a single node with a 512 MB heap used 496 MiB in the kept run. `@platformatic/kafka` 2.17.0, a client with no native add-on, produced and consumed on Node.js 26.13.1. With automatic creation off and topics created ahead, eight connectors ran. On a separate node, sign-in with access rules refused a write to another service's topic and a read of an undeclared one; that test used a list of users in the broker's configuration, the simplest mechanism that R-29.5 allows (`evidence/capacity-spike/results.md`).
- **Negative:**
  - A single combined node is what Kafka's own documentation says to avoid in critical deployments ([KRaft](https://kafka.apache.org/44/operations/kraft/)). It is accepted because no availability is promised (C-4).
  - R-07.10 goes against Kafka's advice to rely on replicas, not flushes, for durability ([broker configuration](https://kafka.apache.org/42/configuration/broker-configs/)). It is what one node needs, and at under 100 events a second it costs little. It is modelled, not tested: a power cut cannot be staged in the spike.
  - R-07.8 pins the broker behind the latest release. The client states support for Kafka 3.5 to 4.2 ([client readme](https://github.com/platformatic/kafka)), and Kafka is at 4.4.
  - Parking one message without stopping the rest (R-07.5) is the chassis's own work, and the part of the design that most needs testing.
  - `kafkajs` has had no release since February 2023, and the Confluent client is a native add-on with no prebuilt binary listed for Node.js 26. The choice of client is narrow.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-07.1 | R-07.1: no import of a Kafka client outside the chassis | Lint rule shipped by the chassis | Block |
| FF-07.2 | S-7, R-07.5: with one poison message on a shared partition, every other message is consumed, later ones for the same thing included; a redrive of the parked one then changes nothing; and a discard brings the thing up to date from its owner | `python docs/adr/evidence/models/outbox_model.py` for the design. Runnable now. Then a chassis integration test against real Kafka | Block |
| FF-07.3 | R-07.3, R-07.4, R-07.7, R-07.10: the broker's topics, access rules, retention and offset retention equal those generated; automatic creation is off; the flush interval is one record | Script against the running Compose stack, on every release | Block the release |
| FF-07.4 | R-07.2, R-07.4: a service writing to another service's topic, or reading an undeclared one, is refused; every record's key is the thing's id, the saga's id or the relationship | Conformance test against the generated access rules | Block |
| FF-07.5 | R-07.8: the pinned Kafka image is inside the client's stated range, recorded beside the client version | Script over the Compose files and the chassis manifest | Block |
| FF-07.6 | R-07.6: a consumer killed between its database commit and its offset commit applies the message once | Chassis integration test | Block |
| FF-07.7 | R-07.9: Kafka's data directory is a named volume | `scripts/compose-policy.mjs` (FF-03.1) | Block |
| FF-07.8 | S-7, R-07.5: with one event parked, later events for the same thing are applied; a redriven older event then changes nothing; a discard fetches the thing from its owner; the operator's command lists, redrives and discards, each leaving an audit record, and its output holds no payload | Chassis integration test, on every chassis pull request | Block |

### Open questions

- A consumer's first run on a topic whose publisher is away. It fills from that publisher's snapshot route (R-07.7); waiting there should hold up only that publisher's topics, not the whole consumer.
- Partition counts. One partition per topic is enough at the stated scale and keeps total order; more can be added only by re-keying consumers.
- Retention periods, and whether audit topics are kept forever.
- Which sign-in mechanism Kafka uses, and how the release creates principals (ADR 0029).

### Revisit when

- The host cannot carry Kafka with everything else.
- No maintained client supports the platform's Node.js version and a current Kafka.
