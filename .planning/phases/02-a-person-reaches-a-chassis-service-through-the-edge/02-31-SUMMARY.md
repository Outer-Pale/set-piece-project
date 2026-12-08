---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 31
subsystem: process
tags: [ship, claude-md]
requires: ["02-25"]
status: complete
completed: 2026-12-08
---

# Phase 2 Plan 31: Ship Phase 2 Summary

- **One PR:** Phase 2 shipped to main in PR #22, plus the reconcile and edge runs through the Phase 1 branch (#37, #41, then #27). Gate G2 was recorded in #44.
- **CLAUDE.md:** the proposal went to Harry instead of being written straight into the file. It covered Node 26 and pnpm, the CI workflows, the outdated "only CI check" line, Docker in the cloud, D-16's phase-scoped titles, and the `PUBLIC_URL` port gotcha. Harry chose "Apply as proposed" on 8 Dec 2026, and it was merged in claude-setup PR #49.
- **JiT:** each PR ran JiT or recorded why it was skipped.

## Deviations

- The plan expected one Setpiece PR at the end of the phase. Phase 2 landed in several PRs instead, because Phases 1 and 2 were built in parallel and reconciled on the Phase 1 branch.
