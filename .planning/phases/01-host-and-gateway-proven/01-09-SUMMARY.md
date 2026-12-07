---
phase: 01-host-and-gateway-proven
plan: 09
status: complete
completed: 2026-12-07
where_checked: Claude cloud session with dockerd (scripts/cloud-dockerd); the stack workflow repeats it on a runner
---

# 01-09 · Telemetry: Collectors, otel-lgtm and the log driver

**Check:** `scripts/spike-check telemetry`: 13 PASS (I-1 to I-4 and the sidecars). A container started while the Collector was down ran, and its lines reached Loki within 5 s of the Collector's return. A metric pushed before `force-recreate otel-lgtm` was still there after.

**Changes from the plan and findings:**
- Tempo 3.1 takes retention as `-backend-worker.compaction.block-retention=168h`; the plan's compactor flag stops Tempo starting.
- otel-lgtm does not run Grafana's own entrypoint, so `GF_SECURITY_ADMIN_PASSWORD__FILE` is ignored and the admin password stays `admin`. It is now `GF_SECURITY_ADMIN_PASSWORD: $__file{/run/secrets/grafana_admin_password}`, which Grafana expands itself.
- Prometheus reports 35d retention as `5w`; the check accepts both.
- otel-lgtm runs with `cap_drop: [ALL]` and no `cap_add`.
