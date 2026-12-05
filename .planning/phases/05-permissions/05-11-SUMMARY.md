---
phase: 05-permissions
plan: 11
subsystem: chassis-authz
tags: [authz, refusal-audit, R-12, D-11, AUTHZ-01]
requires: ["05-09", "05-10"]
provides:
  - "authz.require(ctx, relation, object): 403 forbidden, one <svc>.audit.refusal.v1 record per (actor, action, object) per minute"
  - "authz().eventsOptions = { audits: [refusalAuditType(service)] } for events({...}); authz().useDb(db)"
  - "chassis.authz.refusals counter (attributes action, service)"
  - "chassis-events exports messageContext(envelope) and RecordContext"
affects: [05-12, 05-13, 05-14, 05-16, 05-24, 05-27, 05-32]
status: complete
completed: 2026-12-01
key-files:
  created:
    - chassis:packages/chassis-authz/src/refusal.ts
    - chassis:packages/chassis-authz/src/audit-type.ts
    - chassis:packages/chassis-authz/test/refusal-window.test.ts
    - chassis:packages/chassis-authz/test/refusal-audit.test.ts
    - chassis:packages/chassis-authz/test/refusal-in-handler.test.ts
    - chassis:.changeset/05-11-refusal-audit.md
  modified:
    - chassis:packages/chassis-authz/src/{authz,check,index}.ts
    - chassis:packages/chassis-authz/test/check.test.ts
    - chassis:packages/chassis-authz/{package.json,etc/chassis-authz.api.md}
    - chassis:packages/chassis-events/{src/index.ts,etc/chassis-events.api.md}
    - chassis:pnpm-lock.yaml
key-decisions:
  - "Audit type sample-style name <svc>.audit.refusal.v1, payload { action: string, object: '<type>:<id>', reason: 'denied' | 'other-tenant' | 'no-subject' } (one-way; Harry confirms in 05-32)"
  - "The payload schema is not closed with additionalProperties: false (ADR 0025; the declarations export refuses a closed top level); the payload is built from three fixed fields in code"
  - "require gets the database through authz().useDb(db), because authz() must exist before events() and createDb() (eventsOptions feeds events)"
  - "A handler passes messageContext(message.envelope) to require; chassis-events now exports messageContext"
actuals:
  tokens: 14000
  tasks: 3
  commits: 1
---

# Phase 5 Plan 11: chassis-authz, part 2, the refusal audit Summary

`authz.require` refuses with 403 and writes one `<svc>.audit.refusal.v1` record per actor, action and object per minute, in its own short transaction with a fresh context; the rest is the `chassis.authz.refusals` counter, and in a message handler the refusal is final.

## Result

- Chassis PR #62 (Outer-Pale/chassis; Linear OUT-301), squash-merged as **`edf833d40f4ab5e96597be72cb4feeae63bb8f2d`** at 2026-12-01T14:17:45Z. Branch commit 6af2050. PR CI `ci` run 46664477735: success.
- CI log lines (read through `gh api .../jobs/<id>/logs`, not `gh run view`):
  - `✓ test/check.test.ts (21 tests)`
  - `✓ test/refusal-window.test.ts (6 tests)`
  - `✓ test/refusal-audit.test.ts (4 tests)` (Postgres)
  - `✓ test/refusal-in-handler.test.ts (3 tests)` (Postgres and Kafka)
  - `Tests 39 passed (39)` for chassis-authz.
- Locally: `vitest run test/refusal-window.test.ts` 6 passed; check, lists and refusal-window 32 passed; `pnpm check` for chassis-authz and chassis-events exit 0 (API reports refreshed); the REQ-4.4 grep finds nothing.
- Worktree `/home/user/chassis-p5-11` removed, local branch deleted. JiT skipped (D-37: the executor has no subagent tool; phase-level JiT runs in 05-33), recorded with `jit.js skip` and in the PR body.

## The audit type and payload as merged

```ts
REFUSAL_ACTION = "refusal"
refusalAuditType(service) -> { type: `${service}.audit.refusal.v1`, major: 1, rev: 1, schema }
RefusalAuditSchema = Type.Object({ action: Type.String(), object: Type.String(), reason: Type.String() })
// schema = { $schema: "https://json-schema.org/draft/2020-12/schema", type: "object",
//            required: ["action","object","reason"], properties: { action, object, reason: { type: "string" } } }
```

Payload written: `{ action: <relation>, object: "<type>:<id>", reason }`, reason `denied` (OpenFGA said no, or the tuple did not fit), `other-tenant` (object of another tenant, no call made) or `no-subject` (no person subject, for example a `service_account` message actor). Kind `audit`, topic `audit.<svc>`, actor columns from the context (request: `app_user` / token `sub`; message: the record's actor, `ce_causationid` = the record's `ce_id`).

## API for later plans (05-13, 05-14, 05-16, 05-24, 05-27)

```ts
const az = authz({ ..., refusals?: { now?, counter? } });  // refusals: test hooks only
events({ ..., ...az.eventsOptions });   // eventsOptions = { audits: [refusalAuditType(service)] }; 05-13 adds commandTargets.permissions
const db = createDb({ ..., extensions: [ev.extension] });
az.useDb(db);                            // a refusal before this throws (not a silent 403)
await az.require(request, "can_read", { type, id, tenant });             // in a route
await az.require(messageContext(message.envelope), "can_read", obj);     // in a transaction-mode handler
```

- Window: one `Map` per `authz()` instance, key `actor|relation|object`, 60 s from the written refusal (`REFUSAL_WINDOW_MS`), pruned on each write. A failed audit write reopens the triple and the error propagates (the request fails, a message is retried, never a silent unaudited 403).
- A context with no tenant (no verified caller) is refused with 403 and no audit: there is no tenant to write the record in.
- Template v5 (05-16) spreads `...authz.eventsOptions` into `events(...)` and must merge its own `audits` with it (05-16's plan already says so) and call `authz.useDb(db)` after `createDb`.
- `permissions` (05-27) refuses with `commit(conn, { audit: { action: "refusal", ... } })` and declares `refusalAuditType("permissions")`; its reason string is free text, which the schema allows.

## Deviations from Plan

**1. [Rule 1 - ADR conflict] Refusal schema is open, not `additionalProperties: false`.** The plan (and T-05-28) asked for a closed schema; chassis-core's `declarations export` refuses a closed top level (ADR 0025, additive revisions; 04-07), and every service exports its audit schemas. T-05-28 is met instead by building the payload from exactly three fixed fields in `recordRefusal`. A test asserts the schema has no `additionalProperties`.

**2. [Rule 3 - Blocking] `authz().useDb(db)`.** The plan named `recordRefusal({ db, ... })` and `require(ctx, relation, object)` but no way for `require` to reach `db`. `authz()` must be built before `events()` (its `eventsOptions` feed it) and `createDb()`, so the database is bound afterwards with `useDb`.

**3. [Rule 3 - Blocking] chassis-events exports `messageContext` and `RecordContext`.** A transaction-mode handler gets `(trx, message)` and no context object, so it had no supported way to hand `require` its record's context. The export reuses the consumer's own function (same actor and `via` rules as 05-09). One line in `chassis-events/src/index.ts` plus its API report; the changeset lists chassis-events as a patch.

**4. [Scope] Extra local cases in `test/check.test.ts`** (`require (stub database)`: allowed, 403 with a fresh context, other-tenant reason, message final marker, window, no-db error, eventsOptions accepted by `events(...)`), so the fresh-context rule (no tx hooks, deadline kept) is proven without Docker as well.

**5. [Dependencies] `@opentelemetry/api` (dependency) and `@platformatic/kafka` (devDependency, for the handler test's producer) added to chassis-authz from the existing chassis catalog.** No new package entered the workspace.

## Pending / known limits

- **Final refusal outside the live loop (carried from 05-09):** the retry timer, `redrive` and outsideTransaction handlers still treat a marked refusal as an ordinary failure. A transaction-mode handler that calls `require` on a record that was first parked for another reason would, on retry, write its audit (once per window) and stay parked until exhausted. Not changed here (retry.ts and redrive.ts are outside this plan's files and need Kafka-backed CI proofs); 05-27's refusal uses `commit(conn, { audit })` and does not depend on it. Recommend a small follow-up plan before Phase 6's drill, or folding it into 05-34's chassis-events work if that runs.
- Harry confirms the type name `<svc>.audit.refusal.v1` in 05-32 (D-11, D-39). If he renames it, the constant changes in a patch before any host record is kept.
- No host evidence in this plan.

## Checkpoints auto-resolved (D-14)

None. No new third-party package (both added dependencies were already in the chassis catalog).

## Known Stubs

None.

## Threat Flags

None new. T-05-26 (audit flood): the window and counter (`refusal-window`, `refusal-audit` third case). T-05-27 (audit rolled back with the handler): fresh-context `db.tx` committed before the 403 (`refusal-audit` tracer, `require-403`). T-05-28 (payload disclosure): three fixed id fields (see deviation 1).

## Self-Check: PASSED

PR #62 merged (`merged_at` 2026-12-01T14:17:45Z), `edf833d` is on Outer-Pale/chassis main; CI run 46664477735 green with the four test-file lines above; worktree removed.
