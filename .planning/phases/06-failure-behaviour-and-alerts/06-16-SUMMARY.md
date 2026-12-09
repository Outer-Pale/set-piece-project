---
phase: 06-failure-behaviour-and-alerts
plan: 16
status: complete
completed: 2026-12-09
linear: OUT-344
---

# 06-16 summary

Harry's list, closed 9 Dec 2026 on decision cards in the Phase 6 thread:

- **Breaker review (D-04):** the S-1 values are kept as they are: open at 50% failures over at least 20 calls in 10 s, and stay open 5 s. The drill evidence for this is in [06-EXIT-EVIDENCE.md](06-EXIT-EVIDENCE.md#breaker-review-context-d-04).
- **Alert thresholds:** all three are kept: slot lag at 25% of `max_slot_wal_keep_size`, consumer lag above 100 for 2 min, and breaker open for 30 s. Each one fired and cleared in the `resilience` drill.

The alert set itself was confirmed on 7 Dec 2026 (CONTEXT D-01 to D-03).
