---
phase: 03-tenant-scoped-data
plan: 21
subsystem: platform
tags: [exit-evidence, data-check, k6-check, edge]
requires: ["03-20", "03-13", "03-14"]
provides:
  - "data-check (tenant, etag, idempotency, order, readiness) and k6-check run in the edge workflow on every change"
  - "03-EXIT-EVIDENCE.md"
affects: [03-22]
decisions:
  - "Run in GitHub Actions (edge.yml), not on harry-msi-server: the stack is code (Harry, 7 Dec 2026), as 02-24/02-25 were moved"
status: complete
completed: 2026-12-08
actuals:
  commits: 4
---

# Phase 3 Plan 21: tenant data through Kong, and the exit evidence

Every Phase 3 data criterion now runs against the real stack through Kong in the `edge` workflow, and all pass. See `03-EXIT-EVIDENCE.md` for the output.

## Commits (claude/out-196-phase-3)

- `baabe9b` edge runs data-check and k6-check; the test fixture gains keycloak-init-check
- `60a4bd8` edge-check and service-check use sample's template v3 routes; the test target gets its database password
- `3654c2e` data-check's psql runs under the container's sh
- `026edae` the Collector-down check prints diagnostics on failure

## Deviations from Plan

1. **[Rule 3] Actions, not the host.** The plan is `autonomous: false` with a host run on `harry-msi-server`. Harry ruled (7 Dec 2026) that checks run in an ephemeral Docker environment and the host is only for capacity and deploys, so the checks run as a step in `edge.yml`. No host step is left in 03-21.
2. **Conformance evidence comes from the `services` run** that closed 03-20 (47931918256), not a fresh `pnpm --filter sample test:conformance` (template v3 has no such script; 03-20 deviation 2).
3. **Phase 1 names.** data-check defaults to `secrets/kong_tls.crt` and `secrets/keycloak_test_user_password`; sample's ids are UUIDs since template v3, so edge-check and service-check use the list route.
