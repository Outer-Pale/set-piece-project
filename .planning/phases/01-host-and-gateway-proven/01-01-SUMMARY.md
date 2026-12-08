---
phase: 01-host-and-gateway-proven
plan: 01
status: complete
completed: 2026-12-07
where_checked: Claude cloud session with dockerd (scripts/cloud-dockerd); the stack workflow repeats it on a runner
---

# 01-01 · K-1 tracer: Kong, the stub edge-auth and the echo upstream

Kong 3.9.5 with the R-0 option A Lua, the stub `edge-auth`, the echo upstream, `scripts/secrets-init` and `scripts/spike-check` with the `k1` group.

**Check:** `scripts/spike-check k1`: 15 PASS, 1 NOT-RUN (`K-1b-offhost`, host only). F-1, K-1a to K-1e all pass. The stop rule did not trigger.

**Changes from the plan:**
- The overlay's echo mount is `./spike/echo` (paths in an overlay resolve from the project directory, the repo root).
- K-1b runs in the stack: two clients on `edge` call Kong at once, keep their own addresses and buckets, and a forged `X-Forwarded-For` changes neither (re-plan, 01-CONTEXT). The HarrySurface run stays optional.

**Findings:** Kong caches a failed DNS lookup of an upstream for `dns_not_found_ttl` (30 s), so an upstream that starts after Kong gets 503s until then; the overlay group restarts Kong after starting its targets. K-1e uses a 5-per-minute bucket, so a second run within the same minute sees 429s from the start.
