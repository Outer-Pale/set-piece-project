---
phase: 06-failure-behaviour-and-alerts
plan: 14
status: complete
completed: 2026-12-08
linear: OUT-342
---

# 06-14 summary

`.github/workflows/resilience.yml` is built on `authz-stack.yml`. It builds the services with `GITHUB_TOKEN` and runs `scripts/up --dev`. Next it runs `scripts/failure-drill` (every step), then the trace test and the alert tests as separate vitest runs. It uploads `resilience-evidence`: the drill and test output, `compose logs`, and each service's Loki lines. Then it runs `scripts/down`. A path filter limits it to the stack files, the generator, `grafana/`, `otel/` and `platform/`.

- The first green run is run 48173422258 (head 2175227): 6 drill steps PASS, the trace test, and 3 alerts fired and cleared. The job takes about 30 min.
- Fixes from the first two runs (48167237463, 48170182748):
  - the Postgres `down` phase now waits for Kong's 503;
  - the slot test's clear wait no longer exceeds the test timeout;
  - the `afterAll` that restores the stack has 180 s;
  - the Postgres `up` phase retries the login while Keycloak recovers.
