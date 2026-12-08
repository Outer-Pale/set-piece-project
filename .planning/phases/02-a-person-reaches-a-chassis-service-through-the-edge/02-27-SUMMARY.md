---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 27
subsystem: platform-generator
tags: [keycloak, realm, test-realm, tenants, vitest]
requires: ["02-02"]
provides:
  - "buildTestRealm and generated keycloak/realm.test.json (full superset of realm.json)"
  - "tenant and realm test tables (REQ-5.1, REQ-5.2)"
affects: [02-05, 02-25]
tech-stack:
  added: []
  patterns: ["test realm is one full realm, additions appended so every realm.json path keeps its value"]
key-files:
  created:
    - keycloak/realm.test.json
    - platform/generate/test/tenants.test.ts
    - platform/generate/test/realm.test.ts
    - platform/generate/test/fixtures/tenants/ (six fixtures)
  modified:
    - platform/generate/realm.ts
    - platform/generate/main.ts
key-decisions:
  - "Test users share one password supplied as $(file:UTF-8:/run/secrets/keycloak-test-password); syntax and secret name are unproven until plan 02-05's realm job"
metrics:
  duration: "about 10 min"
  completed: 2026-12-01
status: complete
actuals:
  tokens: 6000
  tasks: 2
  commits: 2
plan_head_before: b8608eae1c05fd6fca4fc77e82f53a3278e22505
plan_head_after: 0eb297d222e28379275397d967604d4ed63bcdf9
---

# Phase 2 Plan 27: The test realm and the tenant and realm test tables Summary

`keycloak/realm.test.json` is generated as one full realm (realm.json plus clients `setpiece-test` and `setpiece-other`, three negative organizations and six test users), covered by `--check`, with table tests for the tenants refusals and the realm superset.

## Commits

- `ab34789` feat(02): generate the test realm as a full superset (OUT-195)
- `0eb297d` test(02): tenant and realm test tables (OUT-195)

## What was built

- `buildTestRealm` in `realm.ts`: `setpiece-test` (direct access grants, edge scope, `access.token.lifespan` 30), `setpiece-other` (direct access grants, no edge scope), organizations `unknown-tenant`, `nil-tenant`, `two-tenant-ids`, and users `test-dev`, `test-unknown`, `test-nil`, `test-two-ids`, `test-no-org`, `test-two-orgs` (in dev and unknown-tenant). Passwords are the substitution expression only.
- `main.ts` was touched (registry line for `keycloak/realm.test.json`); the registry from plan 02-02 is the `files` map in `generate`.

## Checks run

- `pnpm platform:generate --check`: "Generated files are current (2)."
- `jq -r '.clients[].clientId' keycloak/realm.test.json`: setpiece-edge, setpiece-test, setpiece-other. `jq '[.users[]?]|length' keycloak/realm.json`: 0.
- `pnpm --dir platform/generate test`: 27 passed (3 files). Mutation check: replacing the substitution with a literal made the no-literal-password test and the committed-realm-current test fail; reverted.
- `generate` and `repo-checks` workflows on `0eb297d`: success.

## Checkpoints auto-resolved (D-14)

None. No package was installed.

## Deviations from Plan

None. The existing tenants table in `main.test.ts` (plan 02-02) was left in place; the new `tenants.test.ts` adds the fixture-file cases and the three-fault case.

## Known Stubs

None.

## Pending / not proven here

- The keycloak-config-cli substitution syntax, the secret name, the `members` form on organizations and the mapper JSON are unproven until plan 02-05's realm job imports `realm.test.json`.
- REQ-5.8's "alias present but id does not match the list" case cannot be a second organization in one realm (alias clash); plan 02-19's edge-auth tests cover it with minted claims.
- `setpiece-other` has no `client_id` claim mapper (it lives in the edge scope); fine for the wrong-`aud` case.

## Self-Check: PASSED

All listed files exist; commits ab34789 and 0eb297d are on `claude/out-195-phase-2` and pushed.
