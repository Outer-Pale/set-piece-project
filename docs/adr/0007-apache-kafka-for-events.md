# ADR 0007 · Apache Kafka for asynchronous events between services

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry, after I advised staying on NATS JetStream.
- **Reversal cost:** **High.** Topic names, partitioning and delivery behaviour are what every publisher and consumer is written against. Only the chassis's events package talks to the broker, which limits the code to change, not the design.

## Context

Services own their data (ADR 0004), so changes travel between them as events on a shared channel ([messaging](https://microservices.io/patterns/communication-style/messaging.html)). The channel must keep events in order for each aggregate, hold them for a stated time so consumers can replay, and stop one service publishing under another's name.

Chassis ADR 0011 chose NATS JetStream and considered Kafka. It set Kafka aside as heavy for one host, with weak Node clients, and with one position per partition so that a stuck message holds every key behind it.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| **Apache Kafka** | The reference event log: partitions keyed by aggregate, retention, replay from a position, access rules by topic. **Log compaction** keeps the latest event per key, which makes rebuilding a view simple. The widest ecosystem, including stream processing | A JVM process, heavy next to everything else on one host. More to configure and tune. A stuck message holds its partition unless the consumer parks it |
| NATS JetStream (chassis ADR 0011) | One small binary. Already designed in detail in the chassis records | A smaller ecosystem. No log compaction in the same sense. No dead-letter queue |
| A Postgres queue | Nothing new to run | A queue, not a retained log: no replay from a position |

## Decision

**Apache Kafka carries asynchronous events between services.** It runs as a single node in Docker Compose (ADR 0003), without ZooKeeper.

## Consequences

- **Positive:**
  - Ordering per aggregate, retention and replay come from the broker's core design.
  - Log compaction offers a second way to rebuild a view, beside the snapshot route in chassis ADR 0023.
  - The skills and tooling are the most widely shared in the industry.
  - Stream processing is available later without changing broker.
- **Negative:**
  - The heaviest container in the platform, on a single host with no replica. A single node means no protection for the log against a lost disk.
  - The client must work on Node.js 26 (ADR 0005). See the check below.
  - Per-key parking stays the chassis's own work. The R8 ruling of 19 Nov, that a failing message parks its key at once so the partition keeps moving, matters more on Kafka, not less.
- **Against the chassis records:** a large deviation. Chassis ADR 0011 is reversed, and four more need rework.

| Chassis record | What happens to it |
|---|---|
| 0011 Broker | **Reversed.** Subjects, streams, permissions and consumer settings are restated as topics, partitions, access rules and consumer groups |
| 0012 Outbox | The envelope's transport changes from the NATS binding to the Kafka binding, and the relay publishes to Kafka. The outbox, inbox and parking tables are unchanged |
| 0020 Registry | Broker users and topics are generated from declarations in Kafka's terms |
| 0023 Views | Stream positions become partition offsets. Log compaction becomes an option for rebuilding |
| 0025 Audit | The audit streams ruled on 19 Nov become audit topics |

The command and audit channels ruled on 19 Nov (R2, R3) carry over as topics. The outbox, the inbox and per-key parking live in each service's own database and work with any broker.

### Checked on 19 Nov 2026, from the npm registry

| Client | Latest | Published | Note |
|---|---|---|---|
| `kafkajs` | 2.2.4 | Feb 2023 | No release in over three years. Not a safe choice |
| `@confluentinc/kafka-javascript` | 1.11.0 | Oct 2026 | Maintained. A native add-on, so it must be confirmed on Node 26 and in the container image |
| `@platformatic/kafka` | 2.17.0 | Nov 2026 | Maintained. No native add-on in its dependencies. Its stated Node range covers 26 |

No client has been tried. Choosing one is a chassis decision.

### To confirm before building on it

- A client that runs on Node.js 26 inside the service image.
- The memory a single-node Kafka needs beside Postgres, Kong and the services on one host.

### Revisit when

- The host cannot carry Kafka with everything else.
- No maintained client works on the platform's Node version.
