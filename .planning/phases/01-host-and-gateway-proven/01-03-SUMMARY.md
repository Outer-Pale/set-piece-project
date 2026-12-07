---
phase: 01-host-and-gateway-proven
plan: 03
status: complete
completed: 2026-12-07
where_checked: Claude cloud session with dockerd (scripts/cloud-dockerd); the stack workflow repeats it on a runner
---

# 01-03 · K-2: Kong takes an unhealthy upstream out and brings it back

Upstream `spike-k2` with active `/readyz` and passive 5xx checks, targets `target-a` and `target-b` in the overlay, the `k2` group.

**Check:** `scripts/spike-check overlay k2`: 6 PASS. Before: a=10 b=10. `/readyz` 503 on target-a: a=0 b=20. Back: a=10 b=10. Passive (500s with `/readyz` at 200): a=0 b=18 err=2. Recovered by the active check: a=10 b=10.
