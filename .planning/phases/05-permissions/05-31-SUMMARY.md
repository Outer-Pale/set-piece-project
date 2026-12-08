---
phase: 05-permissions
plan: 31
status: complete
---

# 05-31 Summary: S1 and S2 through Kong on Phase 1's stack, in GitHub Actions

Re-planned 8 Dec 2026 from a host run to a `stack-authz` job (`.github/workflows/authz-stack.yml`). Shipped in PR #60, which also merged the Phase 4 branch (with Phase 1 and Phase 3) into Phase 5.

## Reconcile with the stack (Task 1)

- `compose.base.yaml`: the `fga-init` service (profile `fga`, the init image, the `openfga_preshared_key` secret); it runs from `scripts/up` only when `compose.services.yaml` is loaded.
- `scripts/compose`: `FGA_INIT_HASH`, and `IMAGE_INIT` defaults from `platform/images/init/pin.env`.
- `scripts/secrets-init`: `generated/` writable by fga-init; service client secrets written by `scripts/service-secrets.mjs` (which no longer imports typebox, so repo-checks runs it with no install).
- The generator's `openfga-key` secret points at `./secrets/openfga_preshared_key`; `authz-check`'s defaults point at the stack's secret names.
- `scripts/down` adds the spike overlay only for a base-only stack; `spike/tests/up-twice.sh` A-2 updated.
- `scripts/service-check`: sample's test target gets Phase 5's authz inputs.
- **Deviation:** Kong's passive health check counts 500 and 502 only, not 503 (`platform/generate/kong.ts`). A service's own 503 for a down dependency (permissions-breaker) was ejecting `sample`. This narrows design-checkpoint §4.6 "passive on 5xx"; listed in HARRY-ACTIONS "For review".

## Stack run (Task 2)

`stack-authz` run 48087372984, commit 989419a: 10 PASS, 4 SKIP by design (cross-tenant: one tenant per deployment; three OpenFGA-down drills: Phase 6, D-12), 0 FAIL; `PASS up-twice-same-store` (store 01M9B2KH7VC359BFNHX7PPWH02 on both runs).

## Exit evidence (Task 3)

`05-EXIT-EVIDENCE.md` has both halves; its verify printed `T3 ok`.
