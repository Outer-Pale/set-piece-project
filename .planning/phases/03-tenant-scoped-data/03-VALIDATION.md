---
phase: "3"
slug: "tenant-scoped-data"
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-01"
---

# Phase 3 — Validation Strategy

> Per-phase validation contract. The requirement-to-command map, sampling rate and Wave 0 gaps are in `03-RESEARCH.md` § "Validation Architecture", which is the source; the planner copies each task's command into its `<verify>` block.

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest, with Testcontainers Postgres in GitHub Actions (no Docker in the cloud dev environment) |
| **Quick run command** | `pnpm --filter <pkg> test` |
| **Full suite command** | chassis: `pnpm -r test`; Setpiece: `pnpm -r test && pnpm platform:generate --check` |
| **Where** | chassis CI (C), Setpiece CI (S), `harry-msi-server` (H) |

## Sampling Rate

- **After every task commit:** the owning package's quick test
- **After every plan wave:** the full suite in the repository changed, plus the CI jobs touched
- **Before `/gsd:verify-work`:** full suite green; host checks recorded in `03-EXIT-EVIDENCE.md` or listed as pending on the host

## Wave 0 Requirements

See `03-RESEARCH.md` § "Wave 0 Gaps": the `chassis-db` test script, the lint test harness, `allowBuilds` for ssh2 and cpu-features, a Docker job in Setpiece CI, and the squawk failing fixtures.

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Cross-tenant 404 through Kong; migrate ordering and readiness; K6-1 from a real migrate container | DATA-01, DATA-02, DATA-05 | Needs Docker and Phase 1's stack on `harry-msi-server` | `scripts/data-check` and `scripts/k6-check` on the host; output into `03-EXIT-EVIDENCE.md` |

**Approval:** pending
