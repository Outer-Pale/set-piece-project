# Phase 6: Failure behaviour and alerts - Context

**Gathered:** 2026-12-07 (plan in Linear), written to the repository 2026-12-08
**Status:** Wave 1 done (chassis 0.1.12); waves 2 onward ready once Phase 1's stack reaches this branch
**Linear:** [OUT-199](https://linear.app/outer-pale/issue/OUT-199) (parent); plans 06-01 to 06-17 are OUT-329 to OUT-345. The plan document is "Phase 6 plan · Failure behaviour and alerts" on OUT-199.

<domain>
## Phase Boundary

When a dependency fails while services run, the platform behaves as scenario S5 states, and Harry can see it: traces and per-service metrics in Grafana, and alerts firing from committed rule files. Requirements RES-01, RES-02, RES-03, OPS-01, OPS-02 (`.planning/REQUIREMENTS.md`); exit checks are ROADMAP Phase 6 success criteria 1 to 5.

Not in this phase: alert delivery to a person and the outside check (OPS-03, v2; ADR 0029 open); E09 REQ-04's parked-messages, error-rate and disk alerts and REQ-06's recording rules (Phase 7); pruning (after the skeleton).

Sources: scenario S5 and S6 step 5 (`epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md`); E09 spec REQ-03, REQ-04, REQ-05, REQ-19, REQ-20, Q-2, Q-3 (`epics/E09-release-deploy-and-conformance/notes/spec.md`); design-checkpoint §4.10 and §4.14; ADRs 0016, 0018, 0020, 0028, 0029.
</domain>

<decisions>
## Implementation Decisions

### Confirmed by Harry (7 Dec 2026, OUT-344)
- **D-01 (alert set):** three day-one alerts: consumer lag, slot lag, breaker open. E09 REQ-04's other three move to Phase 7.
- **D-02 (consumer lag source):** the Collector reads lag from Kafka as `svc-collector` (§4.10). The chassis has no lag metric.
- **D-03 (thresholds, LOOK decisions for E09 Q-3):** slot lag fires at 25% of `max_slot_wal_keep_size` (10GB in `compose.base.yaml`, so 2.5 GB); consumer lag above 100 records for 2 minutes; breaker open on any target for 30 s.
- **D-04 (breaker review, E09 Q-2):** "tuned" means reviewing the S-1 values against the drill's measurements; with no argument for change they stay, and the review is recorded in 06-15.
- **D-05 (where the drill runs):** an Actions job on Phase 1's stack (06-14), and once on `harry-msi-server` for the exit evidence (06-15).

### Settled in wave 1 (chassis 0.1.12, 8 Dec 2026)
- **D-06 (metrics export):** `chassis-core`'s `NodeSDK` exports metrics over OTLP by default when `OTEL_METRICS_EXPORTER` is unset (sdk-node 0.301.x), so no reader is hard-coded. The default interval is 60 s; the generated Compose file sets `OTEL_METRIC_EXPORT_INTERVAL` (06-07) so alerts and tests don't wait a minute per point.
- **D-07 (request metric):** `http.server.request.duration` in seconds, `http.route` is the Fastify template (`/v1/x/:id`), `/livez` and `/readyz` are not recorded, a client-aborted request is recorded with `error.type: aborted`.
- **D-08 (breaker gauge):** `chassis.outbound.breaker.state{target}` is 0 closed, 1 open, 2 half-open. It reads 2 once `halfOpenAfterMs` has passed, because cockatiel stays Open until the next call. **The alert must test `!= 0`**, not `== 1`, or it clears after 5 s with the breaker still open.
- **D-09 (metric catalogue):** `docs/metrics.md` in the chassis repository lists every chassis instrument with its Prometheus name; a chassis test keeps it in step with the code.
- **D-10 (Postgres restart):** a checked-out client with no `error` listener crashed the process when Postgres restarted (found by 06-04). Fixed in `chassis-db` `pool.ts`; `/readyz` goes 503 and back to 200 with no process restart.
- **D-11 (version):** chassis 0.1.12 carries 06-01 to 06-04 (and Phase 7's 07-01, 07-02 as patches; 0.2.0 stays reserved for 07-13). 06-08 moves every service to 0.1.12 together; the project rule (Phases 2 and 3 track the same version) moves with it.

### For waves 2 onward (Claude's picks, from what Phase 1 shipped)
- **D-12 (Collector):** Phase 1 already made the `monitor` role (`pg_monitor`, connect on `postgres` only, `pg_hba` entry) and the `svc-collector` Kafka principal (Describe and Read on every group, Describe on every topic) with their secrets. 06-06 adds the receivers and mounts those two secrets into `otel-collector`; it creates no new role or ACL. The Collector already sits on `services`, where both Postgres and Kafka listen.
- **D-13 (Kong tracing):** the generated `kong.yaml` already has the `opentelemetry` and `prometheus` plugins. Kong 3.9 only emits spans with `tracing_instrumentations` and a sampling rate set, so 06-07 adds `KONG_TRACING_INSTRUMENTATIONS: all` and `KONG_TRACING_SAMPLING_RATE: "1.0"` to Kong in `compose.base.yaml` (skeleton volume is small; revisit for production in Phase 7).
- **D-14 (Kong passive health):** Kong's default passive `http_statuses` include 503, so on single-target upstreams a deliberate 503 (OpenFGA down, S5) takes the whole upstream out for about 10 s and every route answers "no healthy upstream". 06-07 narrows passive unhealthy statuses to 502 and 504 in the generator, so 503 answers pass through as S5 expects. K-2 (an upstream whose health check fails is taken out) still holds through active checks.
- **D-15 (CI first, host last):** as Phases 3 to 5, everything runs first in Actions on Phase 1's stack (06-14); the host run is the exit evidence (06-15).
</decisions>

<deferred>
## Deferred
- Scraping Kong's `prometheus` plugin (needs a status listener; §4.10 names it) waits until an alert needs Kong metrics.
- E09 REQ-04's other alerts and REQ-06 recording rules: Phase 7 (07-NN plans).
</deferred>
