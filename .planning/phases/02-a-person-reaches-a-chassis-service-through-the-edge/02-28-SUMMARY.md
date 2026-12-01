---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 28
subsystem: platform-generator
tags: [generator, kong, lua, keycloak, edge-auth, security]
requires: ["02-07"]
provides:
  - "escapeLuaString, assertRouteTemplate, ROUTE_TEMPLATE_RE (platform/generate/lua-escape.ts)"
  - "Keycloak's three scoped Kong routes, rate-limited, with no identity Lua"
  - "Consistency test between kong.yaml ROUTE constants and edge-auth/clients.json keys"
affects: [02-17, 02-22]
key-files:
  created:
    - platform/generate/lua-escape.ts
    - platform/generate/test/lua-escape.test.ts
    - platform/generate/test/lua-decode.ts
    - platform/generate/test/clients.test.ts
    - platform/generate/test/fixtures/declarations/edge-auth.json
  modified:
    - platform/generate/kong.ts
    - platform/generate/inputs.ts
    - platform/generate/test/kong.test.ts
    - platform/generate/test/golden/kong.yaml
    - kong/kong.yaml
decisions:
  - "Keycloak is one Kong Service (host keycloak, port 8080, retries 0) with three routes: /realms/setpiece/protocol/openid-connect/, /realms/setpiece/login-actions/, /resources/. Plain prefix paths, strip_path false, rate-limiting only."
  - "The whitelist is refused at generation time (assertRouteTemplate in kong.ts postLua) and the ROUTE constant is also escaped, so both defences apply."
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
actuals:
  tokens: 9000
  tasks: 2
  commits: 2
plan_head_before: ae6614922eae72e3452fb6bb78e14d25590cb530
plan_head_after: 3b6f8878dc7064c159c377b6675ffa9d645487a9
---

# Phase 2 Plan 28: Safe route strings, Keycloak's routes and the Kong/clients consistency test Summary

Route templates are whitelisted (`^[A-Z]+ /[A-Za-z0-9_\-/{}]*$`) and written into Lua only as `\ddd` escapes; Keycloak's three §4.6 prefixes are routed with rate-limiting and no identity Lua; and a test fails if `kong.yaml`'s decoded ROUTE constants and `clients.json`'s keys differ.

## Commits

- `0767577` feat(02): whitelist and escape route strings, route Keycloak's three prefixes (OUT-195)
- `3b6f887` test(02): kong.yaml and clients.json route strings cannot drift (OUT-195)

## Checks run

- `pnpm --dir platform/generate test`: 6 files, 79 passed (tracer gate: lua-escape and kong green before Task 2).
- `pnpm platform:generate --check`: "Generated files are current (4)."
- `grep -c "/admin" kong/kong.yaml` prints `0`; `jq '.schemaVersion' edge-auth/clients.json` prints `1`.
- CI on `3b6f887`: `kong`, `generate`, `repo-checks` success. `realm` (plan 02-05's job) was still running at last look.

## Checkpoints auto-resolved (D-14)

None. No package added.

## Deviations from Plan

**1. [Rule 1 - Bug] `/livez` and `/readyz` filtered in `servedRoutes` (inputs.ts).** The plan requires they never reach kong.yaml; the existing filter only dropped them when they were `none-internal`. Filtering by path covers an `internal` declaration too, for kong.yaml and clients.json together.

**2. Existing 02-07 tests and golden updated.** `kong.yaml` now always holds the Keycloak service, so "bare file for no declarations" became "only the Keycloak routes", the per-timeout test ignores the `keycloak` service, and the golden `kong.yaml` was regenerated. The Lua ROUTE constant is now `\ddd`-escaped, so the 02-07 `local ROUTE = "GET /v1/..."` assertions decode it instead (helper `test/lua-decode.ts`).

**3. `clients.ts` not modified.** Task 2's consistency test passed against the existing code.

## Pending / not proven here

- Keycloak's upstream name and port (`keycloak:8080`, per design-checkpoint §4.12) and the realm name `setpiece` (RESEARCH A16) are not run against a real Keycloak; host proof is plan 02-25. Plan 02-22 reconciles with Phase 1's Compose names.
- The whitelist is stricter than the declarations schema, which also allows `.` and `~` in path segments. A route using either is now refused with a named error (as Pitfall 7 specifies); widen the regex in `lua-escape.ts` if a later route needs one.

## Known Stubs

None.

## Threat Flags

None. T-02-20 (whitelist plus escape, hostile templates `GET /x"..os.exit()..` and `GET /x\y` tested), T-02-21 (only three prefixes; `/admin`, `/realms/master`, `clients-registrations` asserted unrouted) and T-02-78 (consistency test, both directions) are covered as planned.

## Self-Check: PASSED

Files above exist; commits `0767577` and `3b6f887` are on `claude/out-195-phase-2` and pushed.
