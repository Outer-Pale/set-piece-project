---
phase: 01-host-and-gateway-proven
plan: 12
status: partial
completed:
where_checked: Claude cloud session (scripts/cloud-dockerd); the stack workflow is written but has not run on a runner yet
---

# 01-12 · The `stack` workflow and `scripts/cloud-dockerd`

**Built:** `.github/workflows/stack.yml` runs on pull requests that touch the stack files and on `workflow_dispatch`, on `ubuntu-24.04` with Node 26: `scripts/spike-check all | tee exit-evidence.txt`, uploads it as the `exit-evidence` artifact, then `scripts/down`. `scripts/cloud-dockerd` starts `dockerd` in a Claude cloud session with `mirror.gcr.io` as the registry mirror, because Docker Hub rate-limits the shared proxy.

**Check so far:** `scripts/cloud-dockerd` then `scripts/spike-check all` in a cloud session (see 01-11). The workflow itself is not yet proven on a runner.

**Open:** the workflow's first green run, on PR #31 (its `pull_request` trigger has no branch filter, so a PR into the phase branch runs it). Status becomes `complete` when a runner run is green.
