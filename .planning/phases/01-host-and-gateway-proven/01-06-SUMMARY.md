---
phase: 01-host-and-gateway-proven
plan: 06
status: complete
completed: 2026-12-07
where_checked: Claude cloud session with dockerd (scripts/cloud-dockerd); the stack workflow repeats it on a runner
---

# 01-06 · K-3: the outbox through Debezium

**Check:** `scripts/spike-check overlay k3`: 13 PASS. Plain-string key; the payload object as the value with no envelope; every `ce_*` column as its header (`ce_time` as an ISO instant, `ce_aggregateversion` as a number); `ce_specversion` 1.0; `content-type` application/json; exactly one `ce_source`, `spike`, even when the row forges one. Rows for `ev.other.example` and `connect-configs` are dropped and the next valid row arrives. With 60 s heartbeats, `cdc_spike`'s `confirmed_flush_lsn` moved within 130 s on a quiet database. After the offsets are deleted the re-snapshot delivers the five rows in `seq` order.

**Findings:** Debezium 3.7 adds four `__debezium.context.*` headers and the router adds `id`; nothing reads them. The run takes about 5 minutes, most of it K-3c's wait for two heartbeats.
