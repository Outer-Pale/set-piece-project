---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 23
subsystem: host-checks
tags: [edge-check, kong, keycloak, shell, shellcheck, idn-01, idn-02]
requires: ["02-19", "02-05"]
provides:
  - "scripts/edge-check with subcommands s1, refusals, expired, token-shape, for the host run in plan 02-25"
  - ".github/workflows/edge-check-lint.yml (shellcheck, bash -n, --help lists four subcommands)"
affects: [02-25]
key-files:
  created:
    - scripts/edge-check
    - .github/workflows/edge-check-lint.yml
key-decisions:
  - "Tokens come only from Kong's public route ($EDGE_BASE_URL/realms/setpiece/protocol/openid-connect/token); every curl verifies TLS with --cacert, never -k"
  - "Sample's request lines are matched by a time window (docker logs --since) and, when edge-auth's issue line carries correlation_id, by that id"
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
actuals:
  tokens: 5000
  tasks: 2
  commits: 1
plan_head_before: 8169aa97daae62f1e7f19589a3bbc933cf9a53a3
plan_head_after: cccab57
---

# Phase 2 Plan 23: The host edge check script Summary

`scripts/edge-check` scripts REQ-5.20 (S1 identity half), REQ-5.21 (eleven refusal cases plus forged headers), the expired-token case and REQ-5.4's token shape through Kong's public route; it is lint-clean and waits for the host run in plan 02-25.

## Commits

- `cccab57` feat(02): host edge check script with s1, refusals, expired and token-shape (OUT-195). Both tasks are in this one commit: the script was written whole, and splitting it would have committed a half-written file.

## What the script does

- `s1`: token for `test-dev` (`setpiece-test`), `GET /v1/examples/42` through Kong, asserts 200, exactly one `token.issued` line in `docker logs edge-auth` since the call with `aud` `sample`, the dev tenant id from `deploy/tenants.yaml` and `lifetime_s` 60, and a request line in `sample`'s log.
- `refusals`: no token, malformed, ID token, `setpiece-other` token, HS256 token (secret is the realm public key, taken from the JWKS `x5c` and `openssl`), unknown-tenant, nil-tenant, no-organization, two-organization (all 401 or 403 per REQ-5.6, with a Problem body), plus `test-two-ids` (extra) and `/v1/examples/42/extra` (404, Pitfall 5). Each case also asserts `sample` logged nothing since the request. Then the forged-headers case (`x-user-id`, `X-Forwarded-User`, `Cookie`, `x-chassis-internal-token`, `x-chassis-correlation-id: forged`, `x-chassis-budget-ms: 0`) must give 200 with no `forged` in `sample`'s log.
- `expired`: 30 s token, sleep 65 s, asserts 401 Problem and no sample line; prints elapsed seconds.
- `token-shape`: runs `keycloak/init/token-shape.sh` against the public token URL with `CURL_CA_BUNDLE` set to the Kong certificate.
- Output is PASS/FAIL lines with claim values only, never a token (T-02-68).

## Checks run

- `bash -n scripts/edge-check`: exit 0. `shellcheck scripts/edge-check`: clean (after removing an unused local).
- `scripts/edge-check --help | grep -c -E "^\s*(s1|refusals|expired|token-shape)\b"`: prints `4`. `grep -c "keycloak:8080" scripts/edge-check`: `0`. `grep -c "x-chassis-budget-ms: 0"`: `1`.
- The x5c-to-public-key pipeline for the HS256 token was run locally on a throwaway certificate and printed a PEM public key.
- CI on `cccab57`: `edge-check-lint` success, `repo-checks` success, `compose` success; `realm`, `kong`, `generate` were still running at last look (not touched by this plan).
- The script itself was never run against a stack: no Docker here.

## Assumptions to settle in plan 02-25 (marked in the script)

1. **Kong certificate path.** Phase 1 is not merged. Default `secrets/kong-tls.crt` (design-checkpoint §4.10 says `secrets-init` writes a self-signed Kong certificate under `./secrets/`, §4.12 publishes Kong on 443). Override with `EDGE_CACERT`. The base URL defaults to `https://localhost`, so the certificate's SAN must cover that name or `EDGE_BASE_URL` must be set.
2. **Test password file** defaults to `secrets/keycloak-test-password` (the name 02-05 confirmed).
3. **Container names** `edge-auth` and `sample` (override with `EDGE_AUTH_CONTAINER`, `SAMPLE_CONTAINER`).
4. **Correlation.** edge-auth generates the correlation id inside `authorize()` and its `token.issued` line does not set `correlation_id` today, so the script falls back to a time window: `sample` lines since the request, minus `/livez` and `/readyz`, must be zero for refusals, and for s1 must include `/v1/examples/42`. It assumes `sample` logs each request at info (Fastify default request logging). If it does not, s1 fails with a clear reason and the fix is a one-line log hook in the template, which plan 02-25 can raise.
5. **Problem body** is checked as a JSON object with a `status` member and content type `application/problem+json`; Kong's own 404 for an unmatched route is not a Problem and is only checked for the status.

## Checkpoints auto-resolved (D-14)

- Tracer gate after Task 1: `bash -n` and `--help` count re-run green before the refusals work. No package installed.

## Deviations from Plan

**1. Both tasks in one commit** (see Commits). **2. Extra cases:** `test-two-ids` (a user whose organization carries two tenant ids), and an `openssl` tool check. No other deviations.

## Known Stubs

None.

## Pending / not proven here

- Everything that needs the stack: Kong's real responses, Keycloak tokens, log formats. Plan 02-25 runs `s1`, `refusals`, `expired`, `token-shape` on `harry-msi-server`.

## Self-Check: PASSED

`scripts/edge-check` and `.github/workflows/edge-check-lint.yml` exist; commit `cccab57` is on `claude/out-195-phase-2` and pushed.
