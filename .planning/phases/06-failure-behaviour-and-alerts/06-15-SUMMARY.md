---
phase: 06-failure-behaviour-and-alerts
plan: 15
status: complete
completed: 2026-12-08
linear: OUT-343
---

# 06-15 summary

Re-planned 8 Dec 2026. The drill ran in the `resilience` workflow on Phase 1's stack, not on the host, as 04-29 and 05-31 did, under Harry's 7 Dec rule for where checks run. The evidence is `resilience` run 48178254964 (commit c0f2a81, PR #71, 8 Dec 2026), recorded in [06-EXIT-EVIDENCE.md](06-EXIT-EVIDENCE.md): every drill step PASS, the trace test, and all three alerts firing and clearing. The breaker review recommends keeping the S-1 values; Harry's acceptance is in HARRY-ACTIONS. A host run stays optional, with its steps in HARRY-ACTIONS.
