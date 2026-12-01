---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 05
subsystem: keycloak-realm
tags: [keycloak, keycloak-config-cli, realm, organizations, token-shape, ci]
requires: ["02-27"]
provides:
  - "realm CI job: Keycloak 26.8.2 start-dev, keycloak-config-cli 6.6.0 import of realm.test.json, organization post-check, token-shape assertions"
  - "keycloak/init/check-organizations.sh (reused by keycloak-init, plan 02-21)"
  - "keycloak/init/token-shape.sh (reused by scripts/edge-check, plan 02-23)"
affects: [02-19, 02-21, 02-23, 02-25]
tech-stack:
  added: []
  patterns: ["realm proven by importing the generated file into a real Keycloak in CI", "shell scripts read tenants.yaml with awk, no YAML parser"]
key-files:
  created:
    - .github/workflows/realm.yml
    - keycloak/init/check-organizations.sh
    - keycloak/init/token-shape.sh
  modified:
    - platform/generate/realm.ts
    - platform/generate/test/realm.test.ts
    - platform/generate/test/main.test.ts
    - keycloak/realm.json
    - keycloak/realm.test.json
key-decisions:
  - "client_id is a hardcoded claim mapper on each client, not a session-note mapper in the shared scope"
  - "realm-level defaultDefaultClientScopes is dropped; the edge client lists organization itself"
  - "No kcadm.sh fallback was needed: keycloak-config-cli imports organizations, attributes and members in one file"
metrics:
  duration: "about 25 min"
  completed: 2026-12-01
status: complete
actuals:
  tokens: 9000
  tasks: 2
  commits: 5
plan_head_before: 7ac11f4
plan_head_after: 5a1a38c
---

# Phase 2 Plan 05: Realm import proven in CI with the token shape Summary

The generated `realm.test.json` imports into a real Keycloak 26.8.2 through keycloak-config-cli 6.6.0 in the `realm` workflow, a post-import check fails when an organization is missing, and a dev-tenant token has exactly the shape `edge-auth` will verify.

## Commits (this plan)

- `e49ce82` ci(02): import the test realm into a real Keycloak and check organizations
- `57ed019` fix(02): drop realm-level defaultDefaultClientScopes, which keycloak-config-cli 409s on
- `95e4dff` ci(02): assert the Keycloak token shape and the negative tokens
- `bf7708b` fix(02): give test users the profile fields Keycloak requires
- `5a1a38c` fix(02): emit client_id from a hardcoded claim mapper on each client

(Two other executors' docs commits, 4ae7ac2 and 535989a, sit between these in `git log`; they are not mine.)

## What the spike proved (record for later plans)

- **Substitution syntax:** `$(file:UTF-8:/run/secrets/keycloak-test-password)` works with `IMPORT_VARSUBSTITUTION_ENABLED=true`. The secret file must be written without a trailing newline (`printf '%s'`) and be readable by the image's user (mode 644 in CI). Secret name `keycloak-test-password` is confirmed.
- **Organizations:** the form `realm.ts` already emitted works unchanged: `attributes: { tenant_id: ["<id>"] }` (list of strings) and `members: [{ username }]` listing users defined in the same file. Import order was not a problem. Read back through the Admin API with `?briefRepresentation=false`, `attributes.tenant_id == [id]`. Pitfall 4 / A6 resolved; the `kcadm.sh` fallback was not needed.
- **Admin API listing:** `GET /admin/realms/setpiece/organizations?briefRepresentation=false&max=1000` returns attributes; the brief form does not.
- **Token shape on the dev user:** header `typ: at+jwt`, `alg: RS256`; `aud` is the string `setpiece-edge` (not an array; the scripts accept either); `azp` is the client; `scope` is `openid organization organization` (duplicated word, harmless); `organization` is `{"dev": {"tenant_id": ["6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90"]}}`.
- **`iss`:** `http://localhost:8080/realms/setpiece` with Keycloak started with `KC_HOSTNAME=http://localhost:8080`. `edge-check` (plan 02-23) must fetch tokens through Kong's public route so `iss` is the public URL, not an internal one (Pitfall 11); the base stack must set `KC_HOSTNAME` as a full URL.
- **Negative tokens:** `test-no-org` and `test-two-orgs` get no `organization` claim; `setpiece-other`'s token has no `setpiece-edge` in `aud`; the ID token header has `typ: JWT`.

## Checks run

- `realm` workflow on `5a1a38c`: success. Log shows `present: organization dev with tenant_id 6f0f3c52-...`, then after a CI step deletes the dev organization, `MISSING: organization dev, ...` and `check-organizations.sh failed as expected`. Token shape: PASS typ, alg, aud, client_id, iss, organization, no-org, two-org, other-client, id-token.
- `generate` and `repo-checks` workflows on `5a1a38c`: success.
- `pnpm --dir platform/generate test`: 33 passed. `pnpm platform:generate --check`: current. `bash -n` and `shellcheck` on both scripts: clean.
- `grep -c 1fafe0823820981c5d33d0e7682a27a817f4a178ab6933387a5c2fca366f92f2 .github/workflows/realm.yml`: 1. `grep -c at+jwt keycloak/init/token-shape.sh`: 2.

## Checkpoints auto-resolved (D-14)

None. No package was installed; the two images are pinned by digest (Keycloak `26.8.2@sha256:7e66a96e...` resolved from the quay.io tag API today, to be reconciled with Phase 1's pin under D-03).

## Deviations from Plan

**1. [Rule 1 - Bug] `defaultDefaultClientScopes` made the import fail with HTTP 409**
- **Found during:** Task 1 first CI run (`ClientScopeImportService.addDefaultDefaultClientScopes`). `organization` is already a realm default scope in a new realm.
- **Fix:** removed the realm-level list from `realm.ts`; the edge client (and its copies) still lists `organization`. The realm test now asserts the client lists it. Settings 2 of 4.6 still holds per client.
- **Commit:** 57ed019

**2. [Rule 1 - Bug] Test users could not log in ("Account is not fully set up")**
- **Fix:** test users get `firstName`, `lastName`, `email`. **Commit:** bf7708b

**3. [Rule 1 - Bug] RESEARCH A5 was wrong: the session-note `client_id` mapper emits nothing for a person**
- **Fix:** each client carries an `oidc-hardcoded-claim-mapper` with `claim.name: client_id` and its own id as the value (including `setpiece-other`). The mapper no longer lives in the shared scope, so the realm test now asserts every client has one whose value equals its id (and still asserts every client but `setpiece-other` lists the shared edge scope for the audience mapper). `main.test.ts` line for the client_id check was adapted. **Commit:** 5a1a38c
- Impact on later plans: any generator code adding a client (02-17, 02-28 and later) must add this mapper; the realm test fails if it is missing.

The plan's `files_modified` did not list `platform/generate/test/main.test.ts`; it was touched for deviation 3.

## Known Stubs

None.

## Pending / not proven here

- Host evidence is not part of this plan. Idempotence of a second `keycloak-init` run and ordering with `edge-auth` belong to plans 02-21 and later (host).
- The Keycloak digest is `26.8.2`, not Phase 1's pin (Phase 1 has not merged); reconcile under D-03.
- The workflow does not run `actionlint` or `zizmor` here (REQ-2.7 belongs to another plan).

## Self-Check: PASSED

realm.yml, check-organizations.sh, token-shape.sh, realm.ts, realm.test.ts, keycloak/realm.json and keycloak/realm.test.json exist; commits e49ce82, 57ed019, 95e4dff, bf7708b, 5a1a38c are on `claude/out-195-phase-2` and pushed.
