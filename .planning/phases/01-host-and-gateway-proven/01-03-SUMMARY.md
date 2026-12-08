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

**Finding (exit run, 7 Dec):** in one full run the passive check let 3 errors through (a=0 b=17 err=3), over the test's bound of 2. Kong's 2 workers share the failure counter, but the "unhealthy" state reaches the other worker by an async worker event, so a request or two can still reach target-a there. The bound is now `http_failures` + 2 (at most 4 errors) with the last 10 requests all on target-b, and `k2_hits` prints the per-request order (`seq=`) so the evidence shows it. This does not change K-2's conclusion: target-a is taken out and stays out. For Phase 2: with `retries: 0`, a person can see up to 4 failures from a failing target before Kong stops sending to it.

**Finding (stack run 47944451684, 7 Dec):** on a runner, target-a still served 5 s after its `/readyz` went to 503 (K-2-out FAIL); the run before on the same code passed. The fixed sleeps are now polls of up to 20 s, the evidence prints target-a's own `/readyz` status after the switch and how long Kong took (2 s in the cloud session), so a slow runner and a control that did not land can be told apart.
