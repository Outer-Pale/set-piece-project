# ADR 0018 · Metric monitoring

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry. No product was named, so this record carries through the design in chassis ADR 0015 and marks what later decisions change.
- **Reversal cost:** Low for where metrics are stored. Medium for metric names and labels, because dashboards, alerts and service-level targets are built on them.

## Context

Logs describe single events. Metrics describe how the platform is behaving over time: how many requests, how many fail, how long they take, and how far behind each queue is ([application metrics](https://microservices.io/patterns/observability/application-metrics.html)). Services already produce metrics through OpenTelemetry (ADR 0016). What remains is which metrics, what is measured against a target, and where they are kept.

## Decision

### What every service measures

- **Rate, errors and duration for every request**, in and out, using OpenTelemetry's standard HTTP metric names. The chassis produces these; a service writes nothing.
- **What the chassis adds**, because the standard metrics do not cover the platform's own mechanisms:

| Metric | Why it matters |
|---|---|
| Outbox depth | Events waiting to be published |
| Parked messages, per consumer | Work that failed and is waiting for a person |
| View age, per read model | How stale a read model is, with an alert past its stated limit |
| Permission check duration | Permission checks are on every request |
| Database pool usage | The first sign of a database bottleneck |
| Event-loop delay | The first sign of an overloaded Node process |

- **Labels never include an id or a tenant** unless the number of possible values is small and known. Otherwise the metric store fills up.

### What is measured against a target

- **Two measures per platform service to start:** the share of requests that do not fail, measured at the gateway, and the 95th-percentile response time per group of routes.
- **Over a rolling four weeks.**
- **Targets are set from measured performance**, rounded down, and never 100%.
- **Targets are kept as rule files** in the repository, in the Prometheus rule format.

### Where metrics are stored

**The Collector sends metrics to one metric store, viewed in Grafana.** Chassis ADR 0015 chose VictoriaMetrics as the store. This record does not change that.

## Consequences

- **Positive:**
  - Every service is measured the same way from its first deploy, with no code in the service.
  - The platform's own failure points, the outbox, parked work and stale read models, are visible, not only request counts.
  - Targets start from what the platform actually does, not from a guess.
- **Negative:**
  - Two more containers, the store and Grafana, on a host that already carries a lot.
  - Metric names become a contract once dashboards and alerts exist.
  - **Nothing here sends an alert to a person.** Chassis ADR 0015 leaves the alerting path undecided, and so does this record.
- **Against the chassis records:** no deviation in the design. Three metrics change because of later decisions in this folder:

| Chassis ADR 0015 says | Now |
|---|---|
| Relay lag, and the age of the relay's fence | The relay is gone (ADR 0010). Replaced by **Debezium connector lag** and **replication slot size**. The slot size needs an alert from the first day, because a stopped connector fills the disk |
| Nothing on broker consumers | **Kafka consumer lag** per consumer group (ADR 0007) |
| Targets "in the platform chart", evaluated by the store | Rule files in the repository; there is no chart on Docker Compose (ADR 0003) |

### Fastify

- **Request metrics need no plugin of their own.** They come from the OpenTelemetry instrumentation the chassis already registers, including `@fastify/otel` (ADR 0016).
- **`fastify-metrics` is not needed.** It is a community plugin that exposes Prometheus metrics directly from a Fastify server. Using it would create a second metrics path beside OpenTelemetry, with different names.
- **`@fastify/under-pressure` is already in the chassis** (chassis ADR 0016). It measures event-loop delay and refuses requests when the process is overloaded. The event-loop metric above comes from it.

### A simpler store, not taken

Prometheus is the industry default for metrics, accepts OpenTelemetry's format directly, and is one container. The chassis record chose VictoriaMetrics for using less memory. Either works with everything above, because the rule format is the same. For a personal project Prometheus is the more familiar choice; it is noted here in case you want to switch when chassis ADR 0015 is reworked.

### Still open

- **How an alert reaches a person.**
- **Dashboards:** which ones exist from the start.

### Revisit when

- The first real load shows which metrics are missing or never looked at.
