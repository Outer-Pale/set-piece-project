---
phase: 01-host-and-gateway-proven
plan: 05
status: complete
completed: 2026-12-07
where_checked: Claude cloud session with dockerd (scripts/cloud-dockerd); the stack workflow repeats it on a runner
---

# 01-05 · Kafka, kafka-init and the Connect worker

**Check:** `scripts/spike-check kafka`: D-1 to D-4 PASS. The broker is healthy with no password in inspect and the controller only on 127.0.0.1:9093; the five SCRAM users exist; the normalised ACL list equals `spike/expected-acls.txt` (25 bindings); Connect is on `data` only with the Debezium Postgres plugin loaded. The whole base is healthy in under a minute.
