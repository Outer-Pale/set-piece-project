---
phase: 06-failure-behaviour-and-alerts
plan: 09
status: complete
completed: 2026-12-08
linear: OUT-337
pr: Outer-Pale/set-piece-project#61
---

# 06-09 summary

The three alert rules and a services dashboard as Grafana files: merged as #61 into `main` (ba079f5) and brought into this branch with `main`.

- `grafana/alerting/setpiece.yaml`, group `setpiece`: slot lag over 25% of `max_slot_wal_keep_size` (for 1m), consumer lag over 100 per group and topic (for 2m, -1 clamped to 0), breaker state `!= 0` (for 30s).
- Deviation: the group interval is 20 s, not 15 s. Grafana refuses an interval that is not a multiple of its 10 s scheduler and stops at startup.
- `docs/process/alerts.md` is the runbook each rule links to; `grafana/dashboards/` holds the provider and `services.json`.
- `spike-check` O-3 proves the three rules load with health ok. otel-lgtm has a config-hash label over its Grafana files.
- Known: OTLP series carry no staleness markers, so a rule can stay firing up to about 5 minutes after its metric stops.
