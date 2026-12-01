---
gsd_state_version: '1.0'
status: planning
progress:
  total_phases: 7
  completed_phases: 0
  total_plans: 0
  completed_plans: 0
  percent: 0
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-11-30)

**Core value:** Services run on one host from a clean checkout, with identity, data, events and permissions proven end to end.
**Current focus:** Phase 1: Prove the host (E03)

## Current Position

Phase: 1 of 7 (Prove the host)
Plan: 0 of TBD in current phase
Status: Ready to plan (E03 spec and plan already exist in `epics/E03-prove-the-host/notes/`)
Last activity: 2026-11-30 - Roadmap created from ingest and design-checkpoint §6

Progress: [░░░░░░░░░░] 0%

## Performance Metrics

**Velocity:**
- Total plans completed: 0

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions. All 29 master ADRs are locked.

- Roadmap: one phase per epic E03 to E09, gates G1 to G4 are stops for Harry.
- ADR 0020: breaker on by default for every target (Harry, 30 Nov 2026).

### Pending Todos

None yet.

### Blockers/Concerns

- Docker is not available in the cloud dev environment; every phase's exit check runs on `harry-msi-server` (Phase 7's S7 on a fresh host).
- Phase 1 stop rule: if the host cannot carry the containers, or K-1 fails, stop and bring it to Harry.
- Phase 3 (E05) has no spec or plan; Phase 7 (E09) has a spec but no plan.
- OUT-5 (permissions write path, 4.5b) is Backlog and blocks AUTHZ-05 in Phase 6. OUT-5 is archived in Linear, so it isn't set as a blocker relation on OUT-199.
- ADR 0020 starting thresholds, alert channel and outside check (ADR 0029) are still open.
- `Outer-Pale/chassis` has no code yet; Phases 2 to 7 wait on chassis releases.

## Session Continuity

Last session: 2026-11-30
Stopped at: Roadmap and state initialised
Resume file: None
