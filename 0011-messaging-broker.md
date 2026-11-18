# ADR 0011 · Messaging broker

- **Status:** Accepted, 17 Nov 2026.
- **Batch:** 3 (data and events)
- **Chassis package:** `@augur-chassis/events`
- **Reversal cost:**
  - **High for the delivery semantics** (ordering, parking, retention), because every consumer is written against them.
  - Medium for the broker product, provided only `@augur-chassis/events` talks to it.

## Context and problem

Each service has its own database (ADR 10), so events between services need a shared channel. The reference code had no broker. It used a Postgres-backed events service over HTTP polling, with a global publish lock.

The collaboration standard sets what the channel must do:

| Requirement | Standard |
|---|---|
| At-least-once delivery | §6 rule 2 |
| Commit order per aggregate. The channel key is the aggregate id | §4.5 rule 1 |
| A failing message parks **only its own key**, never the whole partition. Later messages of the same key are held behind it. The park raises an alert. Operators can replay it | §6 rule 5 |
| Bounded retries, then set aside with redrive | §6 rule 5 |
| Retention is stated. A consumer that falls behind is told, never skipped. Replay from a position | §4.7 |
| The broker takes the producer from the authenticated caller, and refuses names outside its namespace | §4.1 rule 4 |

It also has to suit one builder running one Kubernetes cluster that operators self-host.

## Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. NATS JetStream** | CNCF **Graduated** (2 Nov 2026), Apache-2.0, nats-server 2.15 ([CNCF](https://www.cncf.io/projects/nats/)). One small Go binary. Streams with stated retention (age, bytes, messages) and replay by sequence or time ([streams](https://docs.nats.io/nats-concepts/jetstream/streams)). Per-subject ordering. Subject transforms with `partition(N, token)` hash keys into partitions. **Subject permissions per user** enforce the producer's namespace. Message-id dedupe, 2 min by default. `@nats-io/jetstream` 3.5 (Apache-2.0, `node >=22`). CloudEvents has a NATS binding ([binding](https://github.com/cloudevents/spec/blob/main/cloudevents/bindings/nats-protocol-binding.md)) | **No dead-letter queue.** After `MaxDeliver` it only emits an advisory, which "is lost if nothing subscribes" ([advisory](https://docs.nats.io/reference/jetstream/advisory/max-deliver)). Per-key parking within a partition isn't native. A pinned consumer can be switched while the old client still believes it holds the pin ([priority groups](https://docs.nats.io/learn/jetstream/priority-groups)), so handlers must be idempotent anyway |
| B. Postgres queue (pg-boss 12) in a shared "bus" database | **The only option with per-key FIFO and per-key parking out of the box**: under `key_strict_fifo`, a failed job "only holds back successors with the same key; other keys remain fetchable". Dead-letter queues with redrive, and backoff ([pg-boss](https://github.com/timgit/pg-boss)). MIT. No new infrastructure | A job queue, not a log. There is no retained stream to replay from a position, and a new subscriber sees only what arrives after it subscribes. Every service has to connect to one shared database, which couples their availability and breaks ADR 10's isolation spirit. Producer namespaces aren't enforced by the queue |
| C. Kafka 4.x on Strimzi | The industry reference for event logs. KRaft only since 4.0 ([Kafka](https://kafka.apache.org/blog/2025/03/18/apache-kafka-4.0.0-release-announcement/)). Strimzi is CNCF Incubating | Heavy (JVM brokers) for one host. One offset per partition, so **a stuck message blocks every key on its partition**. Share groups (production-ready in 4.2) give up per-key ordering. The Node clients are weak: KafkaJS is unmaintained, and the Confluent client is a native addon |
| D. RabbitMQ 4 (streams and quorum queues) | MPL 2.0. Streams with offsets, replay and retention. Quorum queues dead-letter after 20 deliveries by default ([quorum queues](https://www.rabbitmq.com/docs/quorum-queues)) | Per-key ordering with parallelism needs the consistent-hash exchange, which can re-route keys after a restart ([plugin](https://github.com/rabbitmq/rabbitmq-server/tree/main/deps/rabbitmq_consistent_hash_exchange)). Streams park per partition. Two different models, queues and streams, to understand |
| E. Redpanda | Kafka API, a single binary | BSL-licensed Community Edition ([Redpanda](https://docs.redpanda.com/streaming/current/get-started/licensing/overview/)), and the same per-partition blocking as Kafka |

### What no broker gives: per-key parking

None of the log brokers (A, C, D, E) parks per key. The standard's rule can still be met **on the consumer side**, regardless of broker:

- The consumer's inbox (ADR 12) records a key as *parked* when its message runs out of retries, then acks the message.
- Every later message for a parked key is acked into the parked set, in order, behind it.
- Other keys flow on.
- Redrive replays a key's parked messages in order.

**[AUGUR]** This design is AUGUR's own, with no single published source. It runs inside the consumer's own database transaction, so parking and dedupe commit together with the effect.

## Decision (proposed): A, NATS JetStream

**Option A, with consumer-side parking in the chassis.**

- NATS supplies the log, ordering, retention, replay and producer-namespace enforcement.
- The chassis supplies per-key parking, the dead-letter view and redrive, which together fill NATS's DLQ gap.

**Why not B, even though it parks per key natively:** it is a queue with no retained log. The standard's replay and bootstrap rules (§4.7) would then rest on each owner's snapshot alone, and every service would share one database. That is the coupling ADR 10 removed.

**Why not C:** Kafka's strengths (huge throughput, its ecosystem) don't apply to one host. Its costs do: the JVM, Strimzi, and weak Node clients.

### Configuration

| Item | Setting |
|---|---|
| Deployment | The official NATS Helm chart. 3 replicas with JetStream file storage once there is more than one node; 1 replica on a single node, stated as a known limit |
| Streams | One per producing service: `EV_<SVC>`, subjects `ev.<svc>.>` |
| Subjects | `ev.<svc>.<aggregate>.<verb>.<aggregateId>`. The aggregate id is the last token, so `partition(N, 5)` can key on it |
| Retention | Limits policy. **`max_age` 30 days** by default, set per stream in the service's `defineService` declarations. Stated, as §4.7 requires. Owners offer the snapshot query for bootstrap beyond it |
| Dedupe | `Nats-Msg-Id` = CloudEvents `source/id`. The 2-minute window covers relay retries only. Consumers dedupe for life through the inbox (ADR 12, standard §6 rule 7) |
| Consumers | Durable pull consumers, one per subscribing service and stream. Partitioned by a subject transform into N partitions, with one pinned worker per partition (priority group `pinned_client`). `MaxAckPending` 1 per partition keeps order |
| Redelivery | `MaxDeliver` 5, with backoff `[1s, 5s, 30s, 2m]` and jitter, then the chassis parks (above). A max-delivery advisory is also captured, to an `ADVISORY` stream, for alerting |
| Security | A NATS account for AUGUR, with one user per service (nkey or JWT, mounted as a secret file). Each service may **publish only on `ev.<own-svc>.>`** and subscribe only to the streams its `defineService` declarations name. The NATS permissions are generated from those declarations by the chart. This enforces the producer namespace at the broker (§4.1 rule 4) |
| Commands | Use the same mechanism on `cmd.<target-svc>.<command>` subjects, so every message has the same retry, park and redrive behaviour (standard §4.3 rule 7) |

Only `@augur-chassis/events` imports the NATS client. Services see `publish()` (always through the outbox) and `subscribe(type, handler)`.

## Consequences

- **Positive:**
  - A real log with replay and stated retention.
  - Producer namespaces are enforced by the broker.
  - A light, CNCF-graduated component.
  - Per-key parking is exact, because it lives in the consumer's own transaction.
- **Negative:**
  - The chassis builds parking, the DLQ view and redrive. That is the main piece of messaging code AUGUR owns.
  - Partition count is fixed per consumer. Changing it means a careful re-partition.
  - A single-node NATS is a single point of failure until there are three nodes.
  - Pinned-consumer handover can briefly double-deliver, which the inbox absorbs.

## Confirm in the walking skeleton

- One aggregate's poison message parks that aggregate only, while others on the same partition flow.
- Its later events queue behind it, and redrive delivers all of them in order.
- A service publishing on another service's subject is refused by NATS.
- A consumer replays from a stream sequence after a wipe of its view.
- Killing the pinned worker hands over without loss.

## Revisit when

- Throughput passes what one NATS cluster on modest nodes serves.
- Stream processing (joins, windows) becomes a need. Consider Kafka then.
- NATS adds a native per-key dead-letter feature. Retire the chassis's parking.
