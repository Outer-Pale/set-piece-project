# ADR 0018 · Metric monitoring

## Status

- **Status:** Accepted, 20 Nov 2026
- **Level:** Convention. The chassis produces the metrics; this record fixes which ones exist and what they are measured against.
- **Serves:** S-14 · **Within:** C-2, C-3, C-4
- **Reversal cost:** Low for where metrics are stored. Medium for metric names and labels, because dashboards, alerts and targets are built on them.
- **Chassis records affected:** 0015 (relay lag is replaced by connector lag and replication slot size; consumer lag is added; targets are rule files, not a chart).

## Context

Logs describe single events. Metrics describe how the platform behaves over time: how many requests, how many fail, how long they take, and how far behind each queue is ([application metrics](https://microservices.io/patterns/observability/application-metrics.html)). Services already produce metrics through OpenTelemetry (ADR 0016). What remains is which metrics, what is measured against a target, and where they are kept.

The event pipeline has a failure that fills a disk: a stopped Debezium connector makes Postgres keep its change log (ADR 0010). That is the case S-14 exists for.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| Request metrics only, from the standard instrumentation | Nothing to design | The platform's own failure points (a stuck connector, a full slot, parked work, a stale read model) stay invisible until they hurt |
| **Standard request metrics plus a fixed list for the platform's own mechanisms** | The failures this design can actually have are each measured | A list to keep true as the design changes |
| Whatever each service chooses to measure | Freedom | No two services comparable, and nothing to build alerts on |

## Decision

### What every service measures

- **Rate, errors and duration for every request,** in and out, under OpenTelemetry's standard HTTP metric names. The chassis produces these.
- **The platform's own mechanisms:**

| Metric | Why it matters |
|---|---|
| How far each replication slot is behind, and whether it is in use | Events waiting to leave. Published rows are kept, so a count of rows says nothing |
| Debezium connector state and lag, per service | Publishing has stopped or is behind |
| Replication slot retained size, per slot | A stopped connector is filling the database disk |
| Kafka consumer lag, per consumer group | A consumer is behind |
| Parked messages, per consumer | Work that failed and waits for a person |
| Read model age, per read model | How stale a read model is |
| Permission check duration and failures | Permission checks are on every request |
| Database pool usage | The first sign of a database bottleneck |
| Event-loop delay | The first sign of an overloaded Node process |
| Container memory against its limit | The first sign the host budget is wrong (ADR 0003) |
| Circuit breaker state, per called service | A dependency is failing (ADR 0020) |
| Age of the oldest event held behind a version gap | A sequential consumer is stuck (ADR 0025) |
| Sagas that need a person | Work that cannot finish by itself (ADR 0009) |
| Times the supervisor has acted | The pipeline needed mending (ADR 0010) |

### What is measured against a target

- Two measures per platform service to start: the share of requests that do not fail, measured at the gateway, and the 95th-percentile response time per group of routes.
- Over a rolling four weeks. Targets are set from measured performance, rounded down, and never 100%. No availability is promised (C-4); the targets are for noticing change.

### Where metrics are stored

**The Collector sends metrics to one metric store, viewed in Grafana.** The store is any one that reads the Prometheus rule format.

### Rules

| ID | Rule |
|---|---|
| R-18.1 | Every metric in the table above exists from the first deploy, with no code in the service, for each mechanism the service declares: a service with no saga, read model or sequential consumer has no metric for one |
| R-18.2 | A label never holds an id or a tenant, unless the set of values is small and known |
| R-18.3 | Alert conditions and targets are rule files in the repository, in the Prometheus rule format |
| R-18.4 | These alert conditions exist from the first day, each wherever the mechanism it watches is declared: replication slot retained size above a stated size that is below the cap (ADR 0010, R-10.7), a slot not in use for two minutes or not in a healthy state, a slot whose confirmed position has not moved for three minutes although heartbeats are on, a connector task not running, Kafka Connect not answering, the supervisor's metrics absent for two minutes, Postgres or Kafka not answering, the supervisor having had to act, a saga that needs a person, parked messages above zero, a consumer that has read nothing for five minutes while its topic has records for it, a consumer of history that found its offset gone (ADR 0007, R-07.7), an anomaly or a gap that the audit store had to record (ADR 0017, R-17.8), an event held behind a version gap for longer than a stated time, a container within 10% of its memory limit, a container unhealthy for five minutes or not running, a circuit breaker open (ADR 0020, R-20.5), the secret of the platform's registration in the organisation's directory within thirty days of the expiry the host's inputs state (ADR 0028, R-28.15), and the host's disk above 80% full |
| R-18.5 | Every metric names where it comes from, and none needs the Docker socket. Container memory is read by the Collector from the host's cgroup files through a read-only mount, a listed exception (ADR 0003, R-03.5), and is counted without file cache, which a healthy database or broker fills. Whether a container is running and healthy, whether Postgres and Kafka answer, and how full the disk is, are reported every minute by a timer on the host that runs apply's report subcommand, which can ask Docker and sends them to the Collector's intake on the host's loopback address (ADR 0028, R-28.16 and ADR 0003, R-03.8). Connector state and slot state come from the supervisor (ADR 0010, R-10.12), which sends them out to the Collector on the telemetry network; the Collector is not on the admin network (ADR 0029, R-29.1) |

## Consequences

- **Positive:**
  - Every service is measured the same way from its first deploy.
  - The platform's own failure points are visible, not only request counts.
- **Negative:**
  - The telemetry stores are among the heaviest containers on the host (`evidence/capacity-spike/results.md`).
  - Metric names become a contract once dashboards and alerts exist.
  - A rule file that is true is not an alert that reaches a person. See the open question.
- **Implementation note.** Request metrics come from the OpenTelemetry instrumentation the chassis registers. `fastify-metrics` is not used: it would be a second metrics path with different names. `@fastify/under-pressure` supplies event-loop delay.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-18.1 | R-18.1: after the smoke test, the metric store holds every metric in the table for the service, leaving out those of a mechanism it does not declare | Conformance test, per service | Block |
| FF-18.2 | R-18.3, R-18.4, R-18.5: the rule files parse, every first-day alert condition in R-18.4 is present, and every metric they use has a named source | `promtool check rules` plus a script, on every pull request | Block |
| FF-18.3 | S-14: with a connector stopped and writes continuing, with a slot lost and the supervisor stopped, and with a connector running but delivering nothing, an alert condition becomes true within 5 minutes | Nightly test on the walking skeleton | Block the release |
| FF-18.4 | R-18.2: no metric has a label named like an id or a tenant | Script over the metric names exported in the smoke test | Warn |

### Open questions

- **How an alert reaches a person.** Until this is decided, S-14 is met only as far as "the condition is true and visible in Grafana".
- Which component reads the host's cgroup files for container memory. No receiver that ships with the Collector does it without the Docker socket. Until one is chosen, the host's one-minute report (R-18.5) carries container memory too.
- Which metric store: the chassis record proposes VictoriaMetrics; Prometheus is the more familiar single container. Either satisfies R-18.3.
- Which stores hold logs and traces (ADR 0016).
- Which dashboards exist from the start.

### Revisit when

- The first real load shows which metrics are missing or never looked at.
