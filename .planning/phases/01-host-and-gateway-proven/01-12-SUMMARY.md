---
phase: 01-host-and-gateway-proven
plan: 12
status: complete
completed: 2026-12-07
where_checked: GitHub Actions runner (stack run 47941796408) and a Claude cloud session
---

# 01-12 · The `stack` workflow and `scripts/cloud-dockerd`

**Built:** `.github/workflows/stack.yml` runs on pull requests that touch the stack files and on `workflow_dispatch`, on `ubuntu-24.04` with Node 26: `scripts/spike-check all | tee exit-evidence.txt`, uploads it as the `exit-evidence` artifact, then `scripts/down`. `scripts/cloud-dockerd` starts `dockerd` in a Claude cloud session with `mirror.gcr.io` as the registry mirror, because Docker Hub rate-limits the shared proxy.

**Check:** `stack` run 47941796408 on PR #31 (commit 6eb858a), ubuntu-24.04: 148 PASS, 0 FAIL, 2 NOT-RUN in about 12 minutes; project memory 2867 MiB. The NOT-RUN lines are the daemon-free secrets tier (passes later in the run) and K-1b from a device off the host. The `pull_request` trigger has no branch filter, so a PR into the phase branch runs it.
