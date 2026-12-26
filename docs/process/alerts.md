# Alerts

The platform's alert rules are in `grafana/alerting/setpiece.yaml` (ADR 0029). Grafana evaluates them every 20 s (its scheduler ticks every 10 s, so the interval must be a multiple of 10 s); `grafana/alerting/email.yaml` sends them by email once an account and an address are set ([coolify.md](../coolify.md#alerts-by-email)). **Alerting → Alert rules** in Grafana shows them all. If the server itself is down, only the [outside check](../coolify.md#the-outside-check) reports it.

## Replication slot lag

Fires when a slot holds more than 25% of `max_slot_wal_keep_size` for a minute. The service's connector is stopped or failing, so Postgres keeps WAL for its slot.

1. `scripts/compose ps` and the connector's logs: is `<svc>-connector` running, and is Connect healthy?
2. Bring Connect or the connector back (`scripts/up` mends a failed task).
3. If the slot was invalidated (`wal_status` lost), follow the slot recovery runbook (Phase 4, 04-17).

## Connector stopped

Fires when no connector has read a service's replication slot for 2 minutes (the slot is not `active`). No event, audit record or outbox command leaves that service meanwhile. On a quiet platform the slot holds almost no WAL, so Replication slot lag does not fire for a long time.

1. `scripts/compose ps`: is Connect running and healthy, and did `<svc>-connector` finish?
2. Connect's logs name a failed task. `scripts/up` brings Connect back and mends a failed task.
3. The alert resolves once the connector reads the slot again; the held events then arrive.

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

## Gateway errors

Fires when more than 1% of requests through Kong for one group of routes answered 5xx over 5 minutes, for a minute. The measure is the recording rule `setpiece:gateway_error_ratio:rate5m` in `grafana/prometheus/rules.yaml`; 1% (99% success) is a starting target (plan 07-06), to be reset from four weeks of `setpiece:gateway_error_ratio:rate28d`.

1. Is the service running and ready (`scripts/compose ps`)? A stopped service shows as Kong's own 503 or 502.
2. Its logs: one exception record per failing request names the cause.
3. If it is a dependency (Postgres, OpenFGA), the service answers 503 and that dependency's own alert or health shows why.

## Gateway p95 response time

Fires when one request in twenty through Kong for a group of routes took over 1 s across 5 minutes, for 5 minutes. The measure is `setpiece:gateway_latency_p95_ms:rate5m`; 1 s is a starting target (plan 07-06).

1. Grafana's services dashboard: is it one route group or all of them?
2. A trace of a slow request in Tempo shows where the time goes: Kong, edge-auth, the service, or its database.
3. Host load (`docker stats`): a host short of CPU or memory slows everything.

## Low disk space

Fires when the Docker data disk is over 90% used for 5 minutes. Postgres, Kafka and otel-lgtm write there and stop accepting writes when it fills.

1. `docker system df`: old images and build cache are the usual cause; `docker image prune` and `docker builder prune` free them.
2. Telemetry keeps 35 days of metrics and 7 of logs and traces; Kafka keeps its own retention.
3. If the data itself has grown, the host needs more disk.

## Messages parked

Fires when a service has had at least one parked key for a subscriber for 2 minutes. A handler kept failing, so its message was parked, and later messages for the same key wait behind it.

1. The service's logs name the parked event and the handler's error.
2. Fix the cause (a bug, or a dependency that was down), then redrive the parked messages in order (Phase 4's redrive).
3. The alert resolves when no key is parked.

## Monitoring input missing

Fires when an input the Collector reported in the last hour, the Postgres replication slots or the Kafka consumer lag, has reported nothing for 2 minutes. The rules that read that input cannot fire meanwhile, so Replication slot lag, Connector stopped and Consumer lag read OK however things stand.

1. `scripts/compose ps`: is Postgres or Kafka down, and is `otel-collector` running?
2. The Collector's logs name the receiver that fails (`sqlquery` for Postgres, `kafkametrics` for Kafka).
3. The alert resolves within a minute of the input reporting again.

## Backup failed or missing

Fires when the last nightly backup failed, or when the newest one in the bucket is over 26 hours old, for 2 minutes. A stack with no backup set up doesn't fire it, and neither does a plain Docker host, which has none.

1. The `backup` container's log names the step that failed: a setting that is missing, the copy from Postgres, the encryption or the upload. "The bucket holds the backups of other databases" means this platform is not the one in the bucket: a new server that hasn't been restored, or one that has lost its data. Restore it, or see "Start again with an empty platform" in the runbook.
2. It tries again every 30 minutes, and gives up on an attempt after 2 hours. After a fix, redeploy to try at once, or run `backup.sh now` in the container (`docs/runbooks/backup-restore.md`).
3. The alert resolves after the next good backup.
