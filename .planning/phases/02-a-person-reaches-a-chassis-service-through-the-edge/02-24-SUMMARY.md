---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 24
subsystem: platform
tags: [actions, edge, evidence]
requires: ["02-21", "02-22", "02-20"]
provides:
  - ".github/workflows/edge.yml"
  - ".planning/phases/02-a-person-reaches-a-chassis-service-through-the-edge/02-EXIT-EVIDENCE.md"
key-files:
  created: [.github/workflows/edge.yml, scripts/service-check, .planning/phases/02-a-person-reaches-a-chassis-service-through-the-edge/02-EXIT-EVIDENCE.md]
  modified: [scripts/edge-check, scripts/secrets-init, compose.base.yaml, compose.services.yaml, platform/generate/realm.ts, platform/generate/compose.ts, keycloak/init/token-shape.sh]
status: complete
completed: 2026-12-08
---

# Phase 2 Plan 24: sample and edge-auth checked in Actions Summary

Re-planned on 8 Dec 2026 from a host run to the `edge` workflow (note at the top of the plan). Every check in Tasks 2 and 3 passes in run 47993911602 on PR #41 (head c54f563): 24 of 24 in `scripts/service-check`, including Kong's no-retry and health checks (Q5), recorded in `02-EXIT-EVIDENCE.md`.

## Deviations

- Runs on an Actions runner, not `harry-msi-server`; Task 1 (host hand-over) is not needed. The package token is `GITHUB_TOKEN`.
- "Two invalid values and one secret override, three errors": `sample` declares no secrets, so the check uses two invalid overrides and records two errors and exit 1.
- The fixture routes run on `sample`'s `test` target beside the stack (container `setpiece-sample-test`, json-file logs), called with a real internal token from edge-auth.
- Evidence files live in `.work/` during the run: in the build context they changed the second build's image ids.
- `cosign verify` of the chassis base image stays a host step (02-03).
