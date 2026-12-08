# Phase 6: exit evidence

Harry's list: [HARRY-ACTIONS.md](HARRY-ACTIONS.md).

Plan 06-15 was re-planned on 8 Dec 2026. The drill ran in GitHub Actions on Phase 1's stack, not on `harry-msi-server`, the same way 04-29 and 05-31 did. This follows Harry's 7 Dec 2026 rule: checks run in ephemeral environments, and the host is used for capacity and real deploys. None of Phase 6's success criteria names the host. Everything below comes from `resilience` run 48178254964 (commit c0f2a81, PR #71, 8 Dec 2026). Its `resilience-evidence` artifact holds the full output, the compose logs, each service's Loki lines and the drill output.

## The run

The `resilience` job ran `scripts/up --dev`, then `scripts/failure-drill`, then the trace test and the alert tests. Drill output:

```
STEP kafka      PASS kafka
STEP connect    PASS connect
STEP postgres   PASS postgres
STEP openfga    PASS openfga
STEP edge-auth  PASS edge-auth
STEP keycloak   PASS keycloak
```

Tests:

- `trace-kong-to-consumer` passed (6.5 s).
- `alert-breaker-and-consumer-lag` passed (171 s).
- `alert-slot-lag` passed (327 s).

## Success criteria

| # | ROADMAP Phase 6 criterion | Proof |
|---|---------------------------|-------|
| SC-1 | With Kafka or Debezium stopped, writes still commit. When it returns, every event arrives and consumers resume from their offsets | Drill steps `kafka` and `connect` (`drill/events.ts`): with the dependency stopped, three creates through Kong answer 201. Once it is back, every outbox event reaches sample's inbox and none is parked. **Gap:** "resume from their offsets" is not proven. The inbox deduplicates, so a consumer that re-read the whole topic would also pass (06-11 SUMMARY). |
| SC-2 | With Postgres stopped, every service reports not ready and Kong answers 503. When Postgres returns, services recover without a restart | Drill step `postgres`: Kong answered 503 within about 3 s, and permissions, sample and sample-sink answered `/readyz` 503. Afterwards all three were ready in the same container, with the same id, restart count and start time. **Finding:** before `/readyz` flips, a request that reaches sample gets 500 `internal-error` with `retryable: false` (seen in every run). |
| SC-3 | With OpenFGA stopped, checks fail closed with 503. With edge-auth stopped, Kong answers 503. With Keycloak stopped, tokens already issued still verify | Drill steps `openfga` (6 reads, each 503 with `retryable: true`; 200 again after), `edge-auth` (Kong 503, then 200) and `keycloak` (a token issued before the stop reads 200) |
| SC-4 | One trace follows a request from Kong through sample and across Kafka to its consumer, and per-service metrics show in Grafana | `trace-kong-to-consumer`: in Tempo, Kong's span, sample's handler and sample's `sample.example` consumer share the caller's trace id. Prometheus, which Grafana reads, has sample's `http_server_request_duration_seconds_count{service_name="sample"}`. The per-service dashboard (`grafana/dashboards/services.json`, 06-09) is provisioned, but no test opens it. |
| SC-5 | Alert rules are committed files, and Grafana fires for consumer lag, slot lag and an open breaker during the drill | The rules are in `grafana/alerting/setpiece.yaml` (06-09). `alert-breaker-and-consumer-lag`: with permissions stopped, "Breaker open" and "Consumer lag" fire and then clear. `alert-slot-lag`: with Connect stopped and about 30 MB written (64 MB slot cap), "Replication slot lag" fires and then clears. Each test first waits until its rules are quiet. |

## Breaker review (CONTEXT D-04)

The S-1 values are 50% failures over at least 20 calls in 10 s, then open for 5 s. In `alert-breaker-and-consumer-lag`, permissions was stopped and sample made 120 creates. sample logged `chassis.outbound.breaker_open` (target `permissions`) once, at 22:43:21.773Z, and no second time during the burst. Every create still answered 201, because the grant falls back to the outbox. After permissions was back, a create succeeded within the test's 60 s window, the breaker closed, and the "Breaker open" alert cleared.

The drill did not measure the exact number of calls refused or the time to close. **Recommendation: keep the S-1 values.** The breaker opened on the first burst, reported once, and closed without help, and nothing in the run argues for a change. Harry accepts or changes this in HARRY-ACTIONS.
