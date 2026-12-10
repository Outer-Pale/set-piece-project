---
phase: 06-failure-behaviour-and-alerts
plan: 12
status: complete
completed: 2026-12-08
linear: OUT-340
---

# 06-12 summary

`platform/e2e/resilience/trace.test.ts` (vitest project `resilience`) sends a create through Kong with a sampled `traceparent`. It then polls Tempo (`/api/traces/<id>` on otel-lgtm) until the trace holds spans from Kong, from sample's handler and from sample's `sample.example` consumer processing the event. It also checks that Prometheus has `http_server_request_duration_seconds_count{service_name="sample"}` (SC-4). It passed in run 48173422258 (head 2175227), in about 2.4 s.

- This confirms 06-07's Kong settings: with `KONG_TRACING_SAMPLING_RATE=1.0` and `KONG_TRACING_INSTRUMENTATIONS=all`, Kong forwards a sampled flag and its own spans join the trace.
- Deviation: the consumer is sample's own subscriber (`sample.example`, 04-24), which handles sample's events. sample-sink handles only the fixture command.
