---
phase: 06-failure-behaviour-and-alerts
plan: 08
status: complete
completed: 2026-12-08
linear: OUT-336
pr: Outer-Pale/set-piece-project#67
---

# 06-08 summary

Every service (`edge-auth`, `permissions`, `sample`, `sample-sink`) is on chassis 0.1.12. The move copies how 0.1.11 was made (ae682cb): exact catalog pins, the registry and lockfile checks in `services.yml`, each contract's `chassisVersion`, and `lockfile.yml` resolving `pnpm-lock.yaml` from GitHub Packages.

- No type the services use changed in 0.1.12, so no service code changed.
- The request-duration histogram is proven in the chassis (06-01's test). No new service test was needed.
- The lockfile commit from `lockfile.yml` is pushed with `GITHUB_TOKEN`, so it starts no checks. The next commit on the branch, this summary, starts them.
- Still open: the project instruction and the chassis CLAUDE.md say 0.1.11. The lower phase branches move in their own PRs.
