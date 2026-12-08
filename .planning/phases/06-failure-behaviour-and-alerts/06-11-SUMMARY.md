---
phase: 06-failure-behaviour-and-alerts
plan: 11
status: complete
completed: 2026-12-08
linear: OUT-339
---

# 06-11 summary

The S5 tests, one file per drill step, in `platform/e2e/drill/` (vitest project `drill`). `scripts/failure-drill` runs each step's file in the phases `before`, `down` and `up`. All six passed in the `resilience` job, run 48173422258 (head 2175227).

- **kafka, connect**: with the dependency stopped, three creates through Kong answer 201. Once it is back, every outbox event for them reaches sample's inbox (`sample.example`) within 180 s, and none is parked (SC-1, first half).
- **postgres**: while Postgres is down, Kong answers 503 and every service with a database reports `/readyz` 503. When it returns, all are ready again in the same container: same id, restart count and start time (SC-2; 06-04's pool fix).
- **openfga**: reads answer 503 with `retryable: true` (SC-3).
- **edge-auth**: Kong answers 503 (SC-3).
- **keycloak**: a token issued before Keycloak stopped still reads 200 (SC-3).

Deviations:

- The tests are in `drill/`, not `resilience/`, so that the drill's vitest project selects them by step. The trace and alert tests (06-12, 06-13) are in `resilience/`.
- The plan's Postgres limit was 10 s. Kong's 503 and the services' not-ready are each allowed 20 s (Kong's active check is 5 s with 2 failures).
- **Finding:** a request that reaches sample in the gap after Postgres stops and before `/readyz` fails gets **500 internal-error with `retryable: false`**, not 503. Kong answers 503 within about 3 s, once its active check has taken the targets out. S5 holds, but the chassis maps a lost database connection to 500. A follow-up could map it to 503 with `retryable: true`.
- After Postgres returns, Keycloak, whose database is on the same Postgres, answers token requests with 500 for a while. The `up` phase therefore retries the test login.
- **Gap (agent review):** SC-1's "consumers resume from their offsets" is not proven. The inbox keeps one row per event id, so a consumer that re-read the topic from the start would also pass. A proof needs a count of deliveries: the chassis logs no duplicate code, so it would have to read the group's committed offsets from Kafka. This is left for 06-15's host run or a follow-up.
