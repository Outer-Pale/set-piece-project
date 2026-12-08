---
gsd_state_version: "1.0"
milestone: v1.0
current_phase: 2
current_phase_name: A person reaches a chassis service through the edge
status: executing
stopped_at: Phase 3 context gathered
last_updated: "2026-12-01T04:23:24.344Z"
last_activity: 2026-12-01
last_activity_desc: Phase 2 execution started
state_head: b9721ef470878a21ef617748657f87afaed5809a
progress:
  total_phases: 7
  completed_phases: 0
  total_plans: 31
  completed_plans: 0
milestone_name: Walking skeleton
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-01)

**Core value:** Services run on one host from a clean checkout, with identity, data, events and permissions proven end to end.
**Current focus:** Phase 2 — A person reaches a chassis service through the edge

## Current Position

Phase: 2 (A person reaches a chassis service through the edge) — EXECUTING
Plan: 1 of 31
Status: Executing Phase 2
Last activity: 2026-12-01 — Phase 2 execution started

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

- Roadmap (1 Dec 2026): seven phases derived from the v1.0 requirements; a risk spike, then one thin end-to-end slice, then deepening. Gates G1 (after Phase 1), G2 (Phase 2), G3 (Phase 4), G4 (Phase 7) are stops for Harry.
- Chassis work is planned inside the phase that needs it (Harry, 1 Dec 2026).
- Phase 2 runs in parallel with Phase 1; gate G1 and Phase 1's stop rule no longer block Phase 2 development (Harry, 1 Dec 2026).
- ADR 0020: breaker on by default for every target (Harry, 30 Nov 2026).

### Pending Todos

None.

### Blockers/Concerns

- The platform is code, not installed services (Harry, 7 Dec 2026): checks run in an ephemeral Docker environment (GitHub Actions, or a Claude cloud session, where `dockerd` starts and pulls go through `mirror.gcr.io` because Docker Hub rate-limits the proxy). `harry-msi-server` is for host capacity (PLAT-02) and real deploys; Phase 7's fresh-host deploy needs a second, clean host.
- Phase 1 stop rule: if the host cannot carry the containers, or K-1 fails, stop and bring it to Harry; R-0 option B would change Phase 2's generator and edge, so Phase 2 work on those is reworked if it comes to that.
- OUT-5 (permissions write path, §4.5b) blocks AUTHZ-05 in Phase 5. OUT-5 is archived in Linear, so it isn't set as a blocker relation; Harry rules on it (accept 4.5b or waive, decision log D-003) when Phase 5 is planned.
- Alert channel and outside check (ADR 0029) are still open; the milestone stops at the alert firing (OPS-03 is v2).
- `Outer-Pale/chassis` has no code yet; Phase 2 builds its first release.
- `epics/E05-sign-in-through-the-edge/` has no spec; `epics/E09-…` has a spec but no plan. Both are reference only now.

## Session Continuity

Last session: 2026-12-01T04:23:24.264Z
Stopped at: Phase 3 context gathered
Resume file: .planning/phases/03-tenant-scoped-data/03-CONTEXT.md
