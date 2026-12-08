---
gsd_state_version: "1.0"
milestone: v1.0
current_phase: 5
current_phase_name: Permissions
status: executing
stopped_at: Phase 5 shipped as draft PR #25; waiting for Harry
last_updated: "2026-12-01T13:09:00.470Z"
last_activity: 2026-12-01
last_activity_desc: Phase 3 execution started
state_head: 1742cf2a367a689690b46b57305248900ab174b4
progress:
  total_phases: 7
  completed_phases: 0
  total_plans: 37
  completed_plans: 0
milestone_name: Walking skeleton
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-01)

**Core value:** Services run on one host from a clean checkout, with identity, data, events and permissions proven end to end.
**Current focus:** Phase 5 — Permissions (in review)

## Current Position

Phase: 5 (Permissions) — IN REVIEW (draft PR Outer-Pale/set-piece-project#25)
Plan: 32 of 33 done (05-01 to 05-30, 05-32, 05-33, plus the bug fix OUT-328); 05-31 runs in Actions once Phase 4's 04-29 reconcile reaches this branch; 05-34 to 05-37 canceled (AUTHZ-05 waived)
Status: Waiting on 05-31's stack run and Harry's tags
Last activity: 2026-12-08 — Harry's 05-32 rulings recorded (all names kept)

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

Last session: 2026-12-01T12:05:42.983Z
Stopped at: 05-32 complete; 05-31 waits on Phase 4's 04-29 reconcile
Resume file: .planning/phases/05-permissions/HARRY-ACTIONS.md
