# ADR 0016 · OpenTelemetry for observability

## Status

- **Status:** Accepted, 20 Nov 2026
- **Level:** Architecture
- **Serves:** S-13, S-14 · **Within:** C-2, C-3
- **Reversal cost:** Low to medium. Only the chassis produces telemetry. The names of spans, metrics and log fields are what dashboards and alerts are built on, and those cost more to change.
- **Chassis records affected:** 0015 (the Collector is one container, not a Kubernetes operator; the Fastify instrumentation is named).

## Context

One request crosses the gateway, several services and Kafka, and a fault shows up far from its cause. The operator needs logs, metrics and traces that line up with each other ([distributed tracing](https://microservices.io/patterns/observability/distributed-tracing.html), [log aggregation](https://microservices.io/patterns/observability/application-logging.html), [application metrics](https://microservices.io/patterns/observability/application-metrics.html)).

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| A vendor's agent and format | One product to install | Tied to that vendor's backend |
| **OpenTelemetry, sent as OTLP to a Collector** | Any backend that accepts OTLP can be used or swapped without touching a service | The Node libraries change often. A Collector is one more container |
| Logs only | Nothing to run | No way to follow a request across services, which fails S-13 |

## Decision

**Services produce logs, metrics and traces through OpenTelemetry and send them as OTLP to one OpenTelemetry Collector.** This record chooses the standard and the Collector. Where metrics are stored is in ADR 0018. Where logs and traces are stored is not yet decided.

### Rules

| ID | Rule |
|---|---|
| R-16.1 | Only the chassis sets up telemetry. A service adds spans for its own domain steps and nothing else |
| R-16.2 | Trace context is carried on every hop: HTTP calls, the outbox row, the Kafka record and the consumer (ADR 0025) |
| R-16.3 | A service sends OTLP to the address in its config, and keeps working when the Collector is down. Telemetry never fails a request |
| R-16.4 | The gateway starts the trace for a request from outside. A trace id or request id sent by a caller is not trusted |
| R-16.5 | The OpenTelemetry packages are pinned in the chassis and upgraded there, never in a service |
| R-16.6 | Logs reach the Collector from every container, third-party ones included, by the Collector reading Docker's log files from a read-only mount, which is a listed exception to the rule against host paths (ADR 0003, R-03.5). It is not given the Docker socket. The Collector is on the platform network and the telemetry network, and not on the admin network (ADR 0029, R-29.1) |
| R-16.7 | What is removed from log lines is removed from span attributes too (ADR 0017, R-17.4) |

## Consequences

- **Positive:**
  - No lock-in to a backend.
  - One trace id ties a request's logs, metrics and spans together across the gateway, services and Kafka.
  - The storage behind the Collector can be slimmed or changed without touching a service.
- **Negative:**
  - A Collector is one more container, and the stores behind it are more again (ADR 0018).
  - Instrumenting everything adds some cost to every request.
  - S-13 is not met until a store for logs and a store for traces are chosen. The spike used an all-in-one image its authors intend for development.
  - **The folder that holds Docker's log files also holds Docker's record of each container, its environment included.** The Collector can therefore read anything a container was given through its environment. That is one more reason for ADR 0013, R-13.3, and it means GrowthBook's two listed environment secrets are readable by the Collector. A logging driver that sends lines to the Collector would avoid the mount. It was set aside because the Docker daemon would need a published port to send to, and a container's start would depend on the Collector unless the driver is set to drop lines. Neither way has been built in a spike.
- **Implementation note.** `@fastify/otel` is the instrumentation maintained by the Fastify authors. `@opentelemetry/instrumentation-fastify` is deprecated in its favour ([npm](https://www.npmjs.com/package/@opentelemetry/instrumentation-fastify)). The chassis registers it; no service adds it.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-16.1 | S-13, R-16.2: one trace id links the gateway span, the first service, the outbox row, the Kafka record and the consuming service's span | End-to-end test on the walking skeleton, on every chassis release | Block |
| FF-16.2 | R-16.3: with the Collector stopped, requests succeed and the service stays healthy | Conformance test, per service | Block |
| FF-16.3 | R-16.1, R-16.5: no `@opentelemetry/*` import or dependency outside the chassis, except the API package for domain spans | Lint rule and manifest check, on every pull request | Block |
| FF-16.4 | R-16.4: a `traceparent` sent from outside does not become the trace id inside | Gateway test | Block |
| FF-16.5 | R-16.6: a line written by a third-party container and a line written by a service both appear in the log store; no container mounts the Docker socket; the Collector's two host mounts are read-only and are the listed ones; the Collector is not on the admin network | Test on the walking skeleton, on every release; `scripts/compose-policy.mjs` | Block the release |

### Rules with no check

- R-16.7 has no check in this record: what it removes is listed in ADR 0017, and FF-17.2 there checks that none of it reaches a span.

### Revisit when

- The Collector and the stores are too heavy for the host. Slim the stores first; the standard stays.
