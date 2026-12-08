---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 25
subsystem: platform
tags: [actions, edge, evidence]
requires: ["02-21", "02-22", "02-20"]
provides:
  - ".github/workflows/edge.yml"
  - ".planning/phases/02-a-person-reaches-a-chassis-service-through-the-edge/02-EXIT-EVIDENCE.md"
key-files:
  created: [.github/workflows/edge.yml, scripts/service-check, .planning/phases/02-a-person-reaches-a-chassis-service-through-the-edge/02-EXIT-EVIDENCE.md]
  modified: [scripts/edge-check, scripts/secrets-init, compose.base.yaml, compose.services.yaml, platform/generate/realm.ts, platform/generate/compose.ts, keycloak/init/token-shape.sh]
status: partial
completed: 2026-12-08
---

# Phase 2 Plan 25: S1's identity half through the real edge Summary

Re-planned on 8 Dec 2026 from a host run to the `edge` workflow. Tasks 1 and 2 pass in run 47989113843 on PR #41: `edge-check s1`, 12 refusals, token shape and the expired token (25 of 25), and a second `keycloak-init` changes no organization. Status is **partial** only because Task 3 is gate G2, Harry's go or no-go; the evidence index is in `02-EXIT-EVIDENCE.md`.

## Bugs the edge run found and fixed

- Tokens had no `sub`: a realm imported with its own `clientScopes` gets none of Keycloak's built-in scopes. The generator now defines the `basic` scope (`oidc-sub-mapper`); `token-shape` checks edge-auth's required claims.
- Keycloak's hostname (`http://keycloak:8080`) and edge-auth's expected issuer (`http://localhost:8080/...`) disagreed. Both now come from `PUBLIC_URL` (default `https://localhost`), per design-checkpoint 4.12.
- Kong's certificate now names `localhost` and `127.0.0.1`, so checks verify TLS.
- `edge-check` counted health-probe completion lines as requests reaching `sample`.
