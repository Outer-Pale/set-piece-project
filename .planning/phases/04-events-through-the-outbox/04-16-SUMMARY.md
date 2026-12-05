---
phase: 04-events-through-the-outbox
plan: 16
subsystem: chassis-testing
tags: [conformance, outbox, events, chassis-testing]
requires: ["04-10", "04-13"]
provides:
  - "conformance({ events: { probes } }) with five named event checks"
  - "checkEventTables, checkOutboxPrivileges, checkUndeclaredTypeRefused, checkEnvelopeFromCaller, checkChangeWithoutEventFails, readOutboxAs, EVENT_CALLER, EXPECTED_EVENT_TABLES"
affects: [04-22, 04-35]
key-files:
  created:
    - "chassis:packages/chassis-testing/src/conformance-events.ts"
    - "chassis:packages/chassis-testing/test/conformance-events.test.ts"
    - "chassis:packages/chassis-testing/test/fixtures/conformance-events/broken-no-index.sql"
    - "chassis:packages/chassis-testing/test/fixtures/conformance-events/broken-app-update.sql"
    - "chassis:.changeset/04-16-conformance-events.md"
  modified:
    - "chassis:packages/chassis-testing/src/conformance.ts"
    - "chassis:packages/chassis-testing/src/index.ts"
    - "chassis:packages/chassis-testing/etc/chassis-testing.api.md"
decisions:
  - "The probes take a context `{ caller }` and the suite supplies the outbox reader, so a service's probe only runs its own code inside db.tx"
  - "The pass database applies chassis-db's 0002_events.sql by file path in the test; no package import"
status: complete
commits: 0
plan_head_before: n/a
plan_head_after: n/a
actuals:
  tokens: 14000
  tasks: 3
  commits: 1
requirements-completed: [EVT-01, EVT-02]
---

# Phase 4 Plan 16: Event conformance checks Summary

`conformance()` now checks the event wiring of any service that passes `events`, with each check proven green and red. All work is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 0` counts Setpiece commits, as in 04-01).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/42 (Linear OUT-269), squash-merged
- Merge SHA: 56a6a07df1e61c59bb8408222a782eef874fb350 (main had not moved since e8ff51b, so no merge of origin/main was needed)
- CI run: 46609736355, success. Log line: `packages/chassis-testing test:  ✓ test/conformance-events.test.ts (12 tests)`; chassis-testing 51 passed.
- Branch had one commit (tasks 1 to 3 together, since the wiring and tests are one small unit); worktree removed.
- `pnpm --filter @outer-pale/chassis-testing check` green (publint, attw, API Extractor with the refreshed report).
- Local evidence beyond CI: no Docker here, but a local Postgres 16 server was available, so the 12 tests were run against it (roles created by hand, default privileges as `startTestPostgres` sets them). All 12 passed, and that run found a bug in the test's own fixture insert (a fixed aggregate id hit `chassis_outbox_version` twice), fixed before the push. That harness was deleted; it is not in the repository.
- JiT: skipped (executor has no subagent tool; phase-level JiT runs in the ship plan, 04-31). Recorded in the PR body.
- Verify commands used `gh api` REST reads instead of `gh run list` / `gh run view`, as the brief says.

## Option shape (template v4, plan 04-22 and 04-35, uses this)

```ts
conformance(service, {
  routes, database, aggregate,
  events: {
    probes: {
      create(ctx),            // one change that publishes one event, as ctx.caller, committed
      writeUndeclared(ctx),   // tries an undeclared event type; must reject
      changeWithoutEvent(ctx) // changes an aggregate, publishes nothing; the transaction must reject
    },
  },
});
```

`ctx` is `{ caller: { sub: "conf-user", client_id: "conf-client", tenant: "t-conf" } }` (`EVENT_CALLER`). Each probe must run real service code in a `db.tx` whose context carries `caller` (`{ caller: ctx.caller, ... }`), so `trx.publish` reads the actor from it. `events` needs `database`; without `database` the suite throws "the database was not built". Registered test names, exactly: `events: chassis tables match the design`, `events: app role cannot rewrite the outbox`, `events: undeclared type refused at write`, `events: envelope from the caller`, `events: change without event fails commit`. The envelope check expects `ce_authtype = app_user`, `ce_authid = caller.sub`, `ce_tenantid = caller.tenant` and `ce_authclaims` carrying `client_id`, and exactly one new outbox row. The suite reads the outbox as the superuser (`readOutboxAs`).

The tables check compares a hand-written copy of design-checkpoint 4.2 (kept in `conformance-events.ts` as `EXPECTED_EVENT_TABLES`; column name, type, nullability, default, identity), the index `chassis_outbox_version`, the publication `chassis_outbox_pub` and the `<db>_cdc` grants. It uses the database name for the `_cdc` role.

## Deviations from Plan

**1. Tasks committed together.** Tasks 1 to 3 were one commit and one CI run rather than a push per task; the task 1 and 2 verify lines were read from the same run (12 tests, plan asked for at least 8). The plan's per-task push added no information on a plan this small.

**2. [Rule 1 - Bug] Test fixture insert.** A fixed aggregate id made the second direct insert violate `chassis_outbox_version`; each insert now uses a fresh id. Found by the local Postgres run; commit before push, so not a separate commit.

**3. Extra cases.** `events tables` also has a bare-table path (a missing `chassis_idempotency` counts as no privilege) so the check works on a database where that table is absent; and a structural test that `conformance-events.ts`, `conformance.ts` and `index.ts` import neither chassis-db nor chassis-events (the plan's prohibition).

## Checkpoints auto-resolved (D-14)

None; the plan had no checkpoint tasks. The tracer feedback gate for Task 1 (type tracer) was met by re-running verify end to end in auto mode: CI green with both the tracer cases and the later cases passing.

## Pending

Nothing for Harry. The tests need Docker and ran in CI only; the template's own use of the option is plan 04-35.

## Known Stubs

None.

## Threat Flags

None. T-04-48 (outbox rewrite re-granted) and T-04-49 (envelope written by service code) are mitigated by the checks `events: app role cannot rewrite the outbox` and `events: envelope from the caller`, each with a broken fixture.

## Self-Check: PASSED

Merge SHA 56a6a07 is on chassis main (merged through the REST API, `merged: true`); the five check names are in `conformance.ts`; the SUMMARY's CI log line was read from run 46609736355.
