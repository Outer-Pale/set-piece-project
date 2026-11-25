# ADR 0016 · OpenTelemetry for observability

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry.
- **Reversal cost:** Low to medium. Only the chassis produces telemetry, so the library can change in one place. The names of spans, metrics and log fields are what dashboards and alerts are built on, and those are costlier to change.

## Context

With many services, one request crosses several of them, and a fault shows up far from its cause. Operators need three things that line up with each other: logs, metrics and traces ([distributed tracing](https://microservices.io/patterns/observability/distributed-tracing.html), [log aggregation](https://microservices.io/patterns/observability/application-logging.html), [application metrics](https://microservices.io/patterns/observability/application-metrics.html)). The choice is between a vendor's own agent and format, or an open standard that any backend can receive.

## Decision

**Services produce logs, metrics and traces through OpenTelemetry,** and send them in its standard format (OTLP) to an OpenTelemetry Collector.

This record chooses the standard. It does not choose where telemetry is stored or viewed; see "Left to the chassis record".

## Consequences

- **Positive:**
  - No vendor lock-in. Any backend that accepts OTLP can be used or swapped.
  - One trace id ties a request's logs, metrics and spans together across services, the gateway and Kafka.
  - The chassis sets it up once. A service adds only spans for its own domain steps.
- **Negative:**
  - The OpenTelemetry libraries for Node change often, and some conventions are not yet stable. The chassis must pin versions.
  - A Collector is one more container, and the stores behind it are more again.
  - Instrumenting everything adds some cost to every request.
- **Against the chassis records:** no deviation. Chassis ADR 0015 already loads the OpenTelemetry SDK in the chassis and sends OTLP to a Collector. Exception reports (chassis ADR 0024) and the correlation id (chassis ADR 0015) ride on the same pipeline.
  - Chassis ADR 0015 is already flagged, because it deploys the Collector with a Kubernetes operator. On Docker Compose the Collector is one container.

### Fastify: there is an official plugin, and the chassis record names an outdated one

| Package | State on the npm registry, 20 Nov 2026 |
|---|---|
| `@fastify/otel` | Version 1.0.1, published Nov 2026. "Official Fastify OpenTelemetry Instrumentation", maintained by the Fastify authors |
| `@opentelemetry/instrumentation-fastify` | Marked **deprecated** "in favor of @fastify/otel" |

Chassis ADR 0015 lists a `fastify` instrumentation without naming the package. When that record is reworked it should name `@fastify/otel`, registered inside the chassis so that no service adds it. This is a case where the Fastify plugin is the right tool.

### Left to the chassis record

Chassis ADR 0015 (part 15.2) stores telemetry in VictoriaMetrics, VictoriaLogs and Jaeger, viewed in Grafana. That is four more containers on one host, beside Postgres, Kong, Kafka, Kafka Connect and Keycloak. Because services only speak OTLP, the storage can be chosen, slimmed down or changed later without touching a service. For a personal project a single all-in-one backend may be enough to start. Nothing is decided here.

### Revisit when

- The Collector and the stores are too heavy for the host. Slim the stores first; the standard stays.
