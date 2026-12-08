---
phase: 06-failure-behaviour-and-alerts
plan: 10
status: complete
completed: 2026-12-08
linear: OUT-338
---

# 06-10 summary

`scripts/failure-drill` stops each S5 dependency in turn: kafka, connect, postgres, openfga, edge-auth and keycloak. It runs the step's check while the dependency is down, starts it again with `up -d --no-deps --no-recreate --wait`, and checks again. An EXIT trap restarts a dependency the run left stopped.

- Checks have three phases, `before`, `down` and `up`, passed to 06-11's `platform/e2e/drill/<step>.test.ts` in `DRILL_PHASE`, with a state folder in `DRILL_STATE`. The `before` phase exists because the keycloak step needs a token issued before Keycloak stops. This is a deviation from the plan, which named only a check and a restore.
- `DRILL_CHECK` replaces the vitest call. The tests use it with a fake Compose (`scripts/test/failure-drill.test.mjs`, 6 tests): `--list`, `--dry-run`, step order, restore after a failing check, every step still runs after one fails, and an unknown step is refused.
- `failure-drill-lint.yml` runs shellcheck, `--list` and `--dry-run`.
- Gotcha for 06-11 (from the stack-chain runs): after a Collector stop or start, its health sidecar needs a `docker restart`. A dependency stop here does not touch the Collector.
