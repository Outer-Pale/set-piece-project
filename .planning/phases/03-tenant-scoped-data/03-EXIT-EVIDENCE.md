# Phase 3 exit evidence

Branch `claude/out-196-phase-3` at `026edae`. `edge` workflow run [48040443781](https://github.com/Outer-Pale/set-piece-project/actions/runs/48040443781), job 147388069736: success, 57 PASS lines, no FAIL. The stack comes up with `scripts/up --dev` on an ubuntu-latest runner; every request below goes through Kong with a Keycloak token for the test person.

## Criteria

| # | Criterion (ROADMAP Phase 3) | Check | Result |
|---|-----------------------------|-------|--------|
| 1 | Own database and roles; tenancy conformance | `services` run 47931918256 (sample's conformance suite, 03-20); pg-init-services role fencing (03-10) | pass |
| 2 | Another tenant's row is 404 through Kong | `data-check tenant` | pass |
| 3 | ETag; 412 stale; 428 without If-Match | `data-check etag` | pass |
| 4 | Idempotent replay; 422 changed body (409 twin: chassis tests, 03-15) | `data-check idempotency` | pass |
| 5 | Migrations in their own container first; not ready while behind | `data-check order`, `data-check readiness` | pass |
| K-6 | A migrate container cannot reach Connect | `k6-check run` | pass |

## Output (edge run 48040443781)

```
== data-check tenant
PASS tenant (another tenant's row 404, own row 200)
== data-check etag
PASS etag (ETag "1"; 428, 412, then 200 with ETag "2")
== data-check idempotency
PASS idempotency (replay of status, Location and body; 422 on a changed body; 400 without a key)
== data-check order
PASS order (sample-migrate exit 0 at 2026-12-08T10:33:25.66058326Z, before sample started at 2026-12-08T10:33:26.085549563Z)
== data-check readiness
PASS readiness (503 while 0001_init was missing, 200 after restore, no restart)
== k6-check run
PASS sample-migrate cannot reach Connect 8083 at connect
PASS sample-migrate cannot reach Connect 8083 at 172.20.0.4
PASS sample-migrate control: postgres:5432 connects (the probe can connect)
```

The same run's `edge-check` (S1's identity half and every refusal) and `service-check` (including Q5, Kong takes a restarted sample back) passed.

## Not covered here

- Host capacity with the Phase 3 containers (PLAT-02 belongs to Phase 1's host run, 01-11).
