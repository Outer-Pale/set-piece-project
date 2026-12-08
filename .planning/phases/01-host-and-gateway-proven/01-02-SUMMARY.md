---
phase: 01-host-and-gateway-proven
plan: 02
status: complete
completed: 2026-12-07
where_checked: Claude cloud session with dockerd (scripts/cloud-dockerd); the stack workflow repeats it on a runner
---

# 01-02 · Static tier, secrets, probe and overlay groups

`scripts/spike-check static` needs no daemon and runs in about 2 s: shellcheck, `node --check`, compose config, K-6d digests, A-4, A-7, A-8, K-6c per service, B-4-static, X-exec, then B-1 to B-4 on a temp copy and B-4-declared (added in 01-10). `platform/services.txt`, `.env.example`, the `probe` and `overlay` groups.

**Check:** `scripts/spike-check static`: 33 PASS, 1 NOT-RUN (the per-container secret checks, which need a stack).

**Changes from the plan:** the probe ran in the cloud session (Docker 29.9.3, Compose 5.7.1); its Compose version is no longer pinned (A-5 is a minimum, 01-04). `scripts/secrets-init` takes an optional authority file, so the overlay writes its own secrets from `spike/secrets.spike.yaml`.
