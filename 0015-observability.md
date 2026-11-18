# ADR 0015 · Observability

- **Status:** Accepted, 17 Nov 2026.
- **Batch:** 4 (operations and assurance)
- **Chassis package:** `@augur-chassis/core` (`telemetry` entry point, loaded with `--import`)
- **Reversal cost:**
  - Low for the backend, because OTLP decouples it.
  - Medium for the signal shapes (span names, attributes, log fields), because dashboards and alerts build on them.

## Context and problem

The research brief's minimum is:

- OpenTelemetry with `tracecontext,baggage` propagation
- OTLP export of all three signals
- `OTEL_SERVICE_NAME`
- the stable HTTP conventions, which name spans `{method} {http.route}`
- W3C Trace Context, which must never carry PII

The chassis owns the bootstrap and app authors add only domain spans. The reference code already loaded OTel with `--import` and pino through instrumentation, which is worth keeping. Its flaw was trusting a client's `x-request-id`.

## Facts that shape the choice (checked 17 Nov 2026)

- **OTel JS SDK 3.x is the stable line.**
  - 3.0.0 was released 20 Oct 2026, and 3.1.1 is current.
  - It replaces `sdk-trace-node` and `sdk-trace-base` with `@opentelemetry/sdk-trace`.
  - It has `exports` maps, so deep imports fail.
  - It supports Node 22, 24 and **26**.
  - Logs API and SDK are "Stable" ([opentelemetry-js](https://github.com/open-telemetry/opentelemetry-js)).
  - `@opentelemetry/sdk-node` is 0.301.
- **ESM needs `--import` of the SDK bootstrap**, plus `--experimental-loader=@opentelemetry/instrumentation/hook.mjs`, "the only currently supported loader hook" ([ESM support](https://github.com/open-telemetry/opentelemetry-js/blob/main/doc/esm-support.md)).
- **The OTel Operator's Node injection uses `--require` (CommonJS).** It doesn't fit an ESM chassis, so the bootstrap goes in the image instead.
- **JS HTTP instrumentation emits only the stable conventions** since 0.221 (Jul 2026), so `OTEL_SEMCONV_STABILITY_OPT_IN` no longer matters for HTTP ([changelog](https://github.com/open-telemetry/opentelemetry-js/blob/main/experimental/CHANGELOG.md)).
- **pino 10.4** is tested on Node 26. `@opentelemetry/instrumentation-pino` 0.71 does both log correlation (`trace_id`, `span_id`) and log sending to the Logs SDK ([instrumentation-pino](https://github.com/open-telemetry/opentelemetry-js-contrib/tree/main/packages/instrumentation-pino)).

## Decision drivers

1. Every service emits traces, metrics and logs, correlated, with no code from the author
2. The vendor-neutral protocol is OTLP, so the backend is the operator's choice
3. The default backend is self-hostable, light and permissively licensed
4. No PII in trace context or baggage. Tenant and caller attributes are set deliberately
5. Starts with a few SLOs, as the SRE Workbook advises

## 15.1 In the service (instrumentation)

| Item | Decision |
|---|---|
| SDK | OTel JS SDK 3.x, through `@opentelemetry/sdk-node`. The chassis pins and wraps it, so a 3.x to 4.x move is a chassis major (ADR 4) |
| Bootstrap | The chassis image's entrypoint runs `node --import @augur-chassis/core/telemetry --experimental-loader=@opentelemetry/instrumentation/hook.mjs src/main.ts`. The template's Dockerfile sets this, and services never configure OTel |
| Instrumentations | `http`, `undici`, `fastify`, `pg`, `pino` and NATS (the community instrumentation if it is maintained; otherwise the chassis creates spans around publish and consume itself). Nothing else is auto-loaded |
| Propagation | `tracecontext` only. **Baggage is off.** Tenant and caller never travel as baggage (ADR 7) |
| Resource | `service.name`, `service.version`, `service.namespace=augur`, `deployment.environment.name`, `k8s.*` from the downward API |
| Attributes the chassis adds | `augur.tenant.id` on every server span. `enduser.id` only where the service's declarations allow it. `messaging.*` on publish and consume, with the CloudEvents `id` and `type` |
| Async links | The relay restores the `traceparent` stored in the outbox row (ADR 12), so a consumer's span links to the producing request |
| Sampling | Parent-based. Head sampling at 100% by default (one host, small volume). Tail sampling in the Collector when volume needs it |
| Export | OTLP over HTTP to `OTEL_EXPORTER_OTLP_ENDPOINT`. With no endpoint set, logs go to stdout only and traces and metrics are dropped, with a single startup warning |

### Logs

- pino writes JSON to **stdout** in every environment (ADR 1's runtime contract). Correlation adds `trace_id` and `span_id`.
- Fields: `time`, `level`, `msg`, `service`, `tenant`, `trace_id`, `span_id`, `event` (a stable code for anything that alerts).
- `redact` covers `req.headers.authorization`, `req.headers.cookie`, every declared secret path (ADR 14) and any field marked `pii` in the schema. Redacted values are removed, not masked ([pino redaction](https://github.com/pinojs/pino/blob/main/docs/redaction.md)).
- Log sending to OTLP through the Logs SDK is **off by default**. The Collector reads container stdout instead, so a crash still leaves a log.

### Metrics

- RED metrics come from the stable HTTP server and client conventions (`http.server.request.duration`, etc.).
- The chassis adds:
  - outbox depth and fence age
  - inbox parked count per subscriber
  - relay lag
  - `can()` latency
  - pool usage
  - event-loop delay

  Labels exclude ids and tenants unless cardinality is bounded.

## 15.2 Collecting and storing (platform)

| Option | Licence | Benefits | Drawbacks |
|---|---|---|---|
| **A. OTel Collector, then VictoriaMetrics (metrics), VictoriaLogs (logs) and Jaeger v2 (traces), with Grafana for dashboards** | Apache-2.0 throughout (Grafana is AGPL, but runs unmodified as a UI) | Light on resources. OTLP in everywhere. Jaeger is CNCF Graduated and built on the Collector | Three stores to run. VictoriaTraces is pre-1.0 ("work in progress"), so Jaeger is used for traces instead |
| B. Grafana LGTM (Loki, Grafana, Tempo, Mimir) | AGPL-3.0 | One vendor's integrated stack | AGPL. Heavier. `grafana/otel-lgtm` is explicitly for "development, demo, and testing" only |
| C. SigNoz | MIT core, `ee/` separately licensed | One product for all three signals, OTLP native | Open-core edges. Runs on ClickHouse |
| D. Prometheus 3 for metrics | Apache-2.0 | The standard. Takes OTLP behind `--web.enable-otlp-receiver` ([Prometheus](https://prometheus.io/docs/guides/opentelemetry/)) | Logs and traces still need other stores |

**Proposed: A as the default platform stack, installed by the platform chart.** Operators may point the Collector at any OTLP backend instead.

- **Local and CI:** `grafana/otel-lgtm` in one container, as its own docs intend.
- **Collector:** deployed with the OTel Operator's Collector CRD. The operator's auto-instrumentation injection is **not** used.

## 15.3 SLOs

Following the SRE Workbook ("start simple", "pick an aspect of your system that's relevant but easy to measure", "your current performance can be a good place to start"; [Implementing SLOs](https://sre.google/workbook/implementing-slos/)):

- **To start:** two SLIs per platform service:
  - availability: the share of non-5xx responses at the edge
  - p95 latency per route group
- **Window:** a 4-week rolling window.
- **Targets:** set from measured performance, rounded down, never 100%.
- **Saved as code:** SLOs are defined in the platform chart as Prometheus-compatible rules, which VictoriaMetrics evaluates.
- **Later:** an error-budget policy waits for real users (the research brief's "can wait" list).

## Consequences

- **Positive:**
  - Zero-config telemetry for every service.
  - Traces cross async hops.
  - Stable HTTP conventions.
  - A permissive, light default stack.
  - The backend is swappable through OTLP.
- **Negative:**
  - The SDK 3.x and ESM loader hook have to be tracked, because the loader hook is still `--experimental-loader`.
  - Three stores in the default stack.
  - Head sampling at 100% won't scale forever.

## Confirm in the walking skeleton

- An incoming `traceparent` produces a server span with the same trace id.
- A consumer span links to the producer's request through the outbox.
- `pg` and `undici` spans appear under ESM with type stripping.
- No `authorization` header or secret appears in any log.
- Killing the Collector doesn't block requests.

## Revisit when

- OTel JS moves ESM support to `module.register()`. Drop the experimental loader.
- VictoriaTraces reaches 1.0.
- Trace volume needs tail sampling.
