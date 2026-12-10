---
phase: 06-failure-behaviour-and-alerts
plan: 06
status: complete
completed: 2026-12-08
linear: OUT-334
pr: Outer-Pale/set-piece-project#59
---

# 06-06 summary

The Collector reports replication slot lag and consumer lag: merged as #59 into `main` (ad1044a) and brought into this branch with `main`.

- `otel/collector.yaml`: a `sqlquery` receiver (as `monitor`) for slot lag and `max_slot_wal_keep_size`, and a `kafkametrics` receiver (SCRAM as `svc-collector`) for consumer lag. The Collector mounts only those two secret files; K-6b, I-1 and B-4 allow exactly them.
- Prometheus names: `postgresql_replication_slot_lag_bytes{slot_name,wal_status}`, `postgresql_replication_slot_max_wal_keep_size_bytes`, `kafka_consumer_group_lag_ratio{group,topic,partition}` (only for groups with committed offsets).
- `spike-check` O-1 and O-2 prove both series reach Prometheus in the `stack` workflow.
- Changed in #61: an invalidated slot (`wal_status` lost) now reports the whole limit as its lag, so the alert stays on.
