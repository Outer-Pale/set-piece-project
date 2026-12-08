# Alerts

The platform's alert rules are in `grafana/alerting/setpiece.yaml` (ADR 0029). Grafana evaluates them every 20 s (its scheduler ticks every 10 s, so the interval must be a multiple of 10 s); nothing is sent to a person yet (OPS-03 is v2), so look at **Alerting → Alert rules** in Grafana.

## Replication slot lag

Fires when a slot holds more than 25% of `max_slot_wal_keep_size` for a minute. The service's connector is stopped or failing, so Postgres keeps WAL for its slot.

1. `scripts/compose ps` and the connector's logs: is `<svc>-connector` running, and is Connect healthy?
2. Bring Connect or the connector back (`scripts/up` mends a failed task).
3. If the slot was invalidated (`wal_status` lost), follow the slot recovery runbook (Phase 4, 04-17).

## Consumer lag

Fires when a consumer group is more than 100 records behind on a topic for two minutes.

1. Is the consuming service running and ready?
2. Its logs: is it parking messages, or failing a handler?
3. If it is only slow, the lag falls once it catches up.

## Breaker open

Fires when a service's breaker to another service has been open (or due to probe) for 30 s. Callers get 503 with `retryable: true`.

1. Is the target service running and ready?
2. The calling service's `chassis.outbound.breaker_open` log line names the target and the failures that opened it.
3. The breaker closes after one successful probe once the target is back.
