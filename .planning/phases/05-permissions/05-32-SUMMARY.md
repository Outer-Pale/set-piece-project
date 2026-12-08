---
phase: 05-permissions
plan: 32
status: complete
---

# 05-32 Summary: Harry's rulings for Phase 5

- **Task 1:** HARRY-ACTIONS.md completed from every SUMMARY and linked from `05-EXIT-EVIDENCE.md` (PR #29).
- **Task 2:** Harry answered on decision cards in the project thread:
  - AUTHZ-05 (D-27): "Waive for the skeleton", 2026-12-07.
  - D-11, refusal audit type `<svc>.audit.refusal.v1`: "Keep it", 2026-12-08.
  - D-17, `permissions.grant.v1` on `cmd.permissions` and `permissions.relationship.granted.v1` and `.revoked.v1` on `ev.permissions.relationship`: "Keep them", 2026-12-08.
  - D-30, OpenFGA store name `setpiece`: "Keep it", 2026-12-08.
- **Task 3:** answers recorded verbatim with the date in HARRY-ACTIONS.md "Rulings" rows 1 to 4. REQUIREMENTS.md marks AUTHZ-05 waived (PR #29). No rename, so no replan.
- AUTHZ-05 is waived: plans 05-34 to 05-37 do not run (canceled in Linear, OUT-324 to OUT-327).

## Verify

Task 1's automated check printed `T1 ok` and Task 3's printed `T3 ok` (both exit 0).
