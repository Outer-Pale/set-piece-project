---
phase: 05-permissions
plan: 12
subsystem: chassis-testing
tags: [authz, conformance, D-32, AUTHZ-01, AUTHZ-04]
requires: ["05-03", "05-07", "05-11"]
provides:
  - "conformance(service, { ..., authz: { declaration, fakeOpenFga, refusedRoute, crossTenantRoute, serviceRoute?, personRoute? } }): five authz checks"
  - "chassis-testing exports authzChecks, AUTHZ_CHECK_NAMES and the five check functions"
affects: [05-16, 05-17, 05-24, 05-26]
status: complete
completed: 2026-12-01
key-files:
  created:
    - chassis:packages/chassis-testing/src/conformance-authz.ts
    - chassis:packages/chassis-testing/test/conformance-authz.test.ts
    - chassis:packages/chassis-testing/test/fixtures/authz-pass.ts
    - chassis:packages/chassis-testing/test/fixtures/authz-broken.ts
    - chassis:.changeset/05-12-conformance-authz.md
  modified:
    - chassis:packages/chassis-testing/src/conformance.ts
    - chassis:packages/chassis-testing/src/index.ts
    - chassis:packages/chassis-testing/etc/chassis-testing.api.md
key-decisions:
  - "The authz group needs the database and aggregate options; conformance() throws at registration otherwise"
  - "fakeOpenFga is a getter, so the service's test starts the fake in its own beforeAll and build() reads it"
  - "The refusal check uses a fresh random person, so no earlier check shares its one-minute window"
  - "Callers checks are skipped, with the reason in the test name, when the service gives no serviceRoute or personRoute"
actuals:
  tokens: 7000
  tasks: 3
  commits: 1
---

# Phase 5 Plan 12: conformance() grows the authz checks Summary

`conformance()` now holds a service to five authz rules (relations declare sensitivity, one refusal audit per minute, no OpenFGA call across tenants, caller kinds refused both ways), each proven green on a passing fixture and red, by name, on a broken one.

## Result

- Chassis PR #63 (Outer-Pale/chassis; Linear OUT-302), squash-merged as **`dee8c626d11208a617a14f81aa0fd802560af922`** at 2026-12-01T14:28:55Z. Branch head ada74fd (commits 81778e4, ada74fd). Main had not moved since edf833d, so no merge from main was needed.
- PR CI `ci` run 46666882103: success. Log lines (read through `gh api .../jobs/<id>/logs`, not `gh run view`):
  - `✓ test/conformance-authz.test.ts (10 tests)` (Postgres via Testcontainers)
  - `Tests  69 passed (69)` for chassis-testing.
- Locally: the six Docker-free tests pass (`vitest run test/conformance-authz.test.ts`: 6 passed, the Postgres block needs Docker); `pnpm --filter @outer-pale/chassis-testing check` exit 0 after refreshing the API report; `grep -c chassis-authz packages/chassis-testing/package.json` prints 0.
- Worktree `/home/user/chassis-p5-12` removed, local branch deleted. JiT skipped with `jit.js skip` (D-37: the executor has no subagent tool; phase-level JiT runs in 05-33), stated in the PR body.

## The checks (names as the run log prints them)

| Check | Pass | Fails when |
|-------|------|-----------|
| `authz: relations declare sensitivity` | every relation in `declaration.relations` has a boolean `sensitive` | a relation lacks it, or no authz block |
| `authz: one refusal audit per minute` | two calls to `refusedRoute` (own tenant's seeded row, fresh person) answer 403 and add exactly one `<svc>.audit.refusal.v1` row | not 403, or 0 or 2+ rows |
| `authz: cross-tenant check makes no OpenFGA call` | tenant A on tenant B's row gets 404 or 403 and the fake's request log does not grow | another status, or any OpenFGA call |
| `authz: service route refuses a person` | person token on `serviceRoute` answers 403 | anything else |
| `authz: person route refuses a service` | service token (`sub` = `client_id` = `svc:conformance-caller`) on `personRoute` answers 403 | anything else |

Every failure string starts with the check's name. Test names in `conformance-authz.test.ts` carry the plan's behaviour ids (`conformance-relations-declared`, `conformance-refusal-audit`, `conformance-cross-tenant-no-call`, `conformance-callers-service`, `conformance-callers-person`), plus a test running all five on both fixtures and a D-08 guard.

## For later plans (05-16, 05-17, 05-24, 05-26)

```ts
conformance(service, {
  routes, database, aggregate, events,
  authz: {
    declaration: svc.declarations().authz,     // or az.declaration
    fakeOpenFga: () => fake,                     // started in the test's own beforeAll; build() points authz at fake.url
    refusedRoute: { method: "GET", url: "/v1/examples/{id}" },   // {id} = tenant A's seeded row
    crossTenantRoute: { method: "GET", url: "/v1/examples/{id}" },
    serviceRoute?: { ... }, personRoute?: { ... },               // permissions gives serviceRoute
  },
});
```

The fake must hold no tuple for random person ids (the suite's people are fresh UUIDs). `authz` without `database` and `aggregate` throws at registration.

## Deviations from Plan

**1. [Rule 3 - Blocking] Fixtures are hand-written stand-ins, not Fastify apps on chassis-http and chassis-db.** chassis-testing has neither as a dependency, and the existing D-07 guard (and this plan's D-08 truth) keeps it free of the packages it checks; chassis-http and chassis-db already depend on chassis-testing for their tests, so importing them would make a cycle. The fixtures implement `InjectableService` with `jose` (token verification) and `pg` (row read, outbox insert), the dependencies chassis-testing already has. The refusal row is written with plain SQL in the same shape `trx.audit` writes (kind `audit`, topic `audit.<svc>`, type `<svc>.audit.refusal.v1`). A test asserts no chassis-authz, -http, -db or -events import in the package.json, sources and fixtures.

**2. [Process] Tracer gate and per-task CI.** Chassis CI runs only on pull requests, so tasks 1 and 2 were written together and proven by the one PR run (10 tests, above the plan's five). Two branch commits, one squash on main.

## Pending / known limits

- No host evidence in this plan.
- The conformance() wiring of the authz group is proven by typecheck and by the check functions' own tests; the first end-to-end run of `conformance({ authz })` against a real chassis-authz service is template v5's CI (05-17).

## Checkpoints auto-resolved (D-14)

None. No new package.

## Known Stubs

None.

## Threat Flags

None new. T-05-29 mitigated (both `callers` checks); T-05-30 mitigated (the broken fixture makes every check fail, asserted in one test).

## Self-Check: PASSED

PR #63 merged (`merged_at` 2026-12-01T14:28:55Z), `dee8c62` on Outer-Pale/chassis main; CI run 46666882103 green with the conformance-authz line above; worktree removed.
