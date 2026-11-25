# ADR 0010 · Transactional outbox, published by Debezium

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry.
- **Reversal cost:**
  - **High for the outbox.** Every service publishes through it.
  - Medium for Debezium. What reads the outbox can change without touching a service, as long as the outbox table keeps its shape.

## Context

A service must change its data and publish an event as one act. If it does the two separately, a crash between them loses the event or publishes one for a change that never happened. The pattern is the [transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html): the service writes the event to an outbox table in the same transaction as the change, and something else sends it on.

That "something else" is one of two patterns:

| Way of reading the outbox | How it works | Strength | Weakness |
|---|---|---|---|
| [Polling publisher](https://microservices.io/patterns/data/polling-publisher.html) | Code in the service asks the table for new rows on a timer | Nothing extra to run. Works with any database | The platform owns the code. Polling adds delay. Getting order and "no row skipped" right is subtle |
| **[Transaction log tailing](https://microservices.io/patterns/data/transaction-log-tailing.html)** | A separate tool reads the database's own change log | Events leave in exact commit order. No polling, low delay. No relay code to own | One more system to run. Tied to the database's replication features |

Chassis ADR 0012 chose the polling publisher, written in the chassis, and considered Debezium. It set Debezium aside mainly because the broker then was NATS: Debezium would have needed one process per service database and could not carry commands.

## Decision

- **Every service publishes through a transactional outbox.**
- **Debezium reads the outbox from Postgres's change log and publishes to Kafka,** using its outbox event router.

## Consequences

- **Positive:**
  - Events are published in the order the database committed them, which is the hardest part of a hand-written relay.
  - The chassis no longer owns a relay, its lock, or the check that no late row is skipped.
  - With Kafka as the broker (ADR 0007), the earlier objections fall away: one Kafka Connect process runs a connector for every service database, and the router can send commands and audit records to their own topics as well as events.
  - It is the standard pairing with Kafka, with wide documentation.
- **Negative:**
  - **Another heavy container.** Kafka Connect runs on the JVM, beside Kafka itself, on one host.
  - **Replication slots need watching.** Each service database gets a slot. If a connector stops, Postgres keeps its change log for that slot and the disk fills. This needs an alert from day one.
  - Postgres must run with logical replication switched on, and each database needs a role allowed to replicate, which chassis ADR 0010's two-role model does not have.
  - Debezium can send an event twice after a restart. Consumers already handle that through the inbox.
  - A new service is not publishing until its connector is registered. That is one more step at deploy time.
- **Against the chassis records:** a moderate deviation, and a consistent one now that the broker is Kafka.

| Chassis record | What happens to it |
|---|---|
| 0012 Outbox | The outbox, the inbox and parking **stand**. Part 12.3, the polling relay, is **reversed**: its lock, its fence against skipped rows and its pruning rule go. The outbox table's columns must match what Debezium's router expects |
| 0010 Data | Logical replication on, and a replication role per database |
| 0015 Observability | "Relay lag" becomes connector lag and replication slot size |
| 0016 Health | The relay no longer has a lease to release when a service drains |
| 0020 Registry | Registering a service's connector joins the things generated from its declarations |

The chassis record itself named this as the moment to reconsider Debezium: "Latency or throughput needs log tailing".

- **Fastify:** no plugin applies. Debezium runs outside the services entirely, which is the point of it.

### Simpler alternative, not taken

The polling relay in chassis ADR 0012 would also work with Kafka, and it needs no extra container. For a personal project on one host that is the lighter choice to run. Debezium is the better choice for ordering and for not owning relay code. I have recorded your decision; this is noted so the trade is visible.

### To confirm before building on it

- That one Kafka Connect process with a connector per service database fits on the host with Kafka, Postgres and Kong.
- How a connector is registered when a new service is deployed.

### Revisit when

- The host cannot carry Kafka Connect as well as Kafka.
- Watching replication slots costs more than owning a relay would.
