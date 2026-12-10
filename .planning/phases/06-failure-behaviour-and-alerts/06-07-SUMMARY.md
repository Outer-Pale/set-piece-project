---
phase: 06-failure-behaviour-and-alerts
plan: 07
status: complete
completed: 2026-12-08
linear: OUT-335
---

# 06-07 summary

Traces start at Kong, metrics export every 15 s, and deliberate 503s pass through Kong.

- Kong's `KONG_TRACING_INSTRUMENTATIONS: all` and `KONG_TRACING_SAMPLING_RATE: "1.0"` landed in `compose.base.yaml` with 06-06 (#59). `scripts/test/kong-tracing.test.mjs` now asserts both.
- Every generated service entry gets `OTEL_METRIC_EXPORT_INTERVAL: "15000"` (`platform/generate/compose.ts`, tested in `compose.test.ts`, golden and `compose.services.yaml` rebuilt).
- Deviation from D-14: Kong's passive `http_statuses` is `[500, 502]`, set by Phase 5 (merged here with #60), not `[502, 504]`. Both meet the aim, that a 503 from a service whose dependency is down does not eject the upstream. Kept Phase 5's value instead of changing it again.
- Deviation: the Tempo query (a `kong` span and a `sample` span in one trace) is not recorded here. 06-12's trace test asserts the same trace end to end through Kafka in the stack workflow, so the proof lives there.
