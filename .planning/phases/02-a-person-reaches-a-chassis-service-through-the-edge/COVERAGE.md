# API Coverage — Keycloak, GitHub Packages, OpenTelemetry SDK

> Full coverage by default. Opt-outs are explicit, reasoned decisions.

| capability | decision | reason |
|---|---|---|
| keycloak-oidc-token-endpoint (password grant for test users) | INTEGRATE | |
| keycloak-oidc-jwks-certs | INTEGRATE | |
| keycloak-admin-organizations-read | INTEGRATE | |
| keycloak-realm-import (keycloak-config-cli) | INTEGRATE | |
| keycloak-oidc-authorization-code-flow | OPT-OUT | explicitly out of scope: browser sign-in waits for the front-end session decision after the skeleton (ROADMAP "After the skeleton") |
| keycloak-oidc-refresh-token | OPT-OUT | explicitly out of scope: no front end or sessions in the skeleton |
| keycloak-oidc-token-introspection | OPT-OUT | not needed: tokens are verified locally against the JWKS by design (ADR 0012) |
| keycloak-oidc-userinfo | OPT-OUT | not needed: claims come from the access token |
| keycloak-oidc-logout-and-sessions | OPT-OUT | not needed: tokens only, no sessions in the skeleton |
| keycloak-token-exchange | OPT-OUT | explicitly out of scope: onward tokens are S4, after the skeleton |
| keycloak-client-credentials | OPT-OUT | not needed yet: service tokens (`/v1/service-tokens`) are not needed for S1's identity half (CONTEXT D-08); Phase 5 |
| keycloak-admin-user-management | OPT-OUT | explicitly out of scope: the identity domain service comes after the skeleton; services never talk to Keycloak (ADR 0014) |
| github-packages-npm-publish | INTEGRATE | |
| github-packages-npm-install | INTEGRATE | |
| github-attestations-create-verify | INTEGRATE | |
| github-packages-actions-access-management | OPT-OUT | not needed: GitHub has no REST API for it; Harry grants it by hand (CONTEXT D-13, plan 02-20) |
| otel-sdk-trace-export | INTEGRATE | |
| otel-sdk-log-correlation (trace ids in logs) | INTEGRATE | |
| otel-sdk-metrics-export | OPT-OUT | not needed yet: per-service metrics are Phase 6 (OPS-01) |
