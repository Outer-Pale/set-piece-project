---
phase: 04-events-through-the-outbox
plan: 10
subsystem: chassis-events
tags: [outbox, publish, envelope, a-6, chassis-testing]
requires: ["04-02", "04-05", "04-06", "04-07"]
provides:
  - "events(...) and defineEvent in chassis-events"
  - "trx.publish with write-time checks and A-6 at commit"
  - "readOutbox and assertOutbox in chassis-testing"
affects: [04-13, 04-22, 04-32]
key-files:
  created:
    - "chassis:packages/chassis-events/src/events.ts"
    - "chassis:packages/chassis-events/src/define-event.ts"
    - "chassis:packages/chassis-events/src/publish.ts"
    - "chassis:packages/chassis-events/src/context.ts"
    - "chassis:packages/chassis-events/test/publish.test.ts"
    - "chassis:packages/chassis-events/test/types.test.ts"
    - "chassis:packages/chassis-events/tsconfig.test.json"
    - "chassis:packages/chassis-testing/src/outbox-assert.ts"
    - "chassis:.changeset/04-10-publish.md"
  modified:
    - "chassis:packages/chassis-events/src/index.ts"
    - "chassis:packages/chassis-events/package.json"
    - "chassis:packages/chassis-testing/src/index.ts"
    - "chassis:packages/chassis-events/etc/chassis-events.api.md"
    - "chassis:packages/chassis-testing/etc/chassis-testing.api.md"
    - "chassis:pnpm-workspace.yaml"
    - "chassis:pnpm-lock.yaml"
decisions:
  - "Correlation id is ctx.correlationId (from the verified token) with ctx.id (the request's trace id) as the fallback"
  - "A second publish on one result is tracked by a per-transaction map from the caller's result to its latest advanced result, so a third publish does not re-advance from a stale version"
  - "Type tests run through a second tsconfig (tsconfig.test.json), not tsconfig.json, because tsconfig.json has rootDir src and emits the package"
status: complete
commits: 1
plan_head_before: 619b3995edce754450a1bee733dbb17b6b93eab0
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 26000
  tasks: 3
  commits: 1
requirements-completed: [EVT-01, EVT-02]
---

# Phase 4 Plan 10: events(...) and trx.publish Summary

`chassis-events` now writes events: `events(...)` returns a `db.tx` extension that adds `trx.publish` (one `chassis_outbox` row with every `ce_*` column set by the chassis, all write-time refusals, A-6 at commit) and the declaration for `defineService({ events })`; `chassis-testing` gains `readOutbox` and `assertOutbox`. All code is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 1` counts Setpiece commits).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/39 (Linear OUT-263), squash-merged
- Merge SHA on chassis main: ae7fea63c808c16eaa7ff4b0f7e9030450e363a8 (on top of 6184f54, which was still main)
- CI run: 46605902414 (job 142498486436), success on head 7735a38. Log lines (read through REST): `test/publish.test.ts (12 tests)`, `test/types.test.ts (2 tests)`; chassis-events 25 passed, chassis-db 62, chassis-testing 39, chassis-core 71.
- Local: `pnpm build`, `tsc -p tsconfig.test.json` (type tests) and `pnpm check` (publint, attw, API Extractor) green for both packages. Postgres suites ran only in CI (no Docker here); they passed on the first run.
- JiT: skipped through `jit.js skip` (executor has no subagent tool); stated in the PR body. Phase-level JiT runs in the ship plan.
- Worktree `/home/user/chassis-p4-10` and branch removed.
- Guard: `grep -c "chassis-events\|chassis-db" outbox-assert.ts` prints 0; `grep -c ce_specversion publish.ts` prints 0.

## Public API (template v4 in 04-22 uses it)

```ts
defineEvent({ type, aggregate, kind: "notification" | "state", major, rev, schema }): DefinedEvent   // kind required
events({ service, schemaBase, aggregates, types: DefinedEvent[], commands?, audits?, commandTargets?, subscriptions?, acceptsCommandsFrom? })
  : { extension: TxExtension, declaration: EventsInput }      // extension -> createDb({ extensions: [..] }); declaration -> defineService({ events })
trx.publish(result: ChangeResult | DeleteResult, type: string, payload: unknown): Promise<void>   // no topic, no ce_* argument
type EventsTrx<DB> = Trx<DB> & { publish(...) }   // cast the db.tx handle to this; createDb does not carry extension types
errors: UndeclaredEventTypeError, WrongAggregateError, InvalidEventPayloadError (.problems), NotAResultOfThisTransactionError, ChangeWithoutEventError, NoActorError
MESSAGE_CONTEXT = Symbol.for("chassis.message"), MessageContext { id, correlationId, actor: { type, id, claims? } }, envelopeFromContext(ctx, service)
chassis-testing: readOutbox(source: { query } | { admin }, service, { afterSeq? }): OutboxRecord[]; assertOutbox(rows, [{ type, aggregateid?, version?, kind?, topic?, payload? }])
```

- The outbox `id` is `uuidv7()` in the insert, `ce_dataschema` is `ceDataschema(schemaBase, service, type, rev)`, topic is `eventTopic(service, aggregate)`, tenant is the transaction's tenant, `ce_specversion` is the column default.
- Actor precedence: system context (`SYSTEM_CONTEXT`, `svc:<service>`), then message context (incoming actor, `ce_causationid` = incoming id, incoming correlation), then request caller (`app_user` / `sub`, claims `{"client_id":...}`). A context with none of them throws `NoActorError`. `ce_authclaims` is `{}` when there are no claims (the envelope schema requires the attribute). `ce_traceparent` is built from the active span context, `null` when there is none.
- Consumers (04-13 and 04-15) set `MESSAGE_CONTEXT` on the context they pass to `db.tx` next to `caller.tenant`.
- `defineEvent` throws when the type is not an event type of the stated aggregate and major, or `rev` is below 1. The payload checker is TypeBox `typebox/schema` `Compile` on the JSON form of the schema with `$schema` set to 2020-12; the same JSON form goes into the declaration as `schema` for 04-07's export.
- The new dependencies are `kysely` 0.29.9 (same pin as chassis-db; the insert uses it) and, for tests only, `@opentelemetry/context-async-hooks` (catalog `^3.1.1`; already in the lockfile at 3.1.1 through `@opentelemetry/sdk-node`).

## One-way decisions taken

None that are one-way. Notes for the record:

- **D-26 (discard audit type `<svc>.audit.discard.v1`) is not in this plan.** The plan text says `trx.audit`, `trx.command` and the discard audit type follow in 04-32 (split for size), and `chassis events discard` is in 04-19. `auditType("sample", "discard", 1)` already exists from 04-06 and is covered by its identities test, but nothing here writes an audit record, so no `ce_type` was made permanent by this plan. The one-way decision is for 04-32 to take and record. The orchestrator's dispatch note said this plan carries D-26; the plan file does not.
- The `events(...)` and `defineEvent` signatures are costly to change (the plan flags them) but not one-way: nothing is published under them yet. The event versions they produce follow OQ-4, taken in 04-05.

## Deviations from Plan

**1. [Rule 3 - Blocking] Type tests run through `tsconfig.test.json`.** The plan's verify runs `tsc -p tsconfig.json --noEmit`, but `tsconfig.json` has `rootDir: src` and `include: ["src"]`, so test files are never checked, and widening it would change the emitted `dist` layout. Added `tsconfig.test.json` (extends it, `noEmit`, includes `src` and `test`) and made `pnpm test` run both `tsc` passes. The `@ts-expect-error` lines in `types.test.ts` are checked by that pass; I confirmed they compile clean (an unused directive would fail it).

**2. [Rule 2 - Missing critical] Wrong-aggregate refusal.** The plan names it in the action (the type's `aggregate` must equal the result's) but has no behaviour bullet; added `WrongAggregateError` and a case, `wrong-aggregate-refused`.

**3. Added dependencies.** `kysely` (needed to type the insert) and `@opentelemetry/context-async-hooks` as a dev dependency (the span case in `envelope-from-context` needs a context manager). Neither is new to the lockfile; `pnpm install` passed the supply-chain policy check.

**4. Verify commands use REST.** The plan's `gh run list/view` checks were read through `gh api repos/Outer-Pale/chassis/actions/runs/...` (runs, jobs, job logs) and the same lines were checked. Not a deviation of substance. CI runs only on pull requests and `main`, so the PR was opened before the first CI wait (branch pushes alone start nothing).

## Checkpoints auto-resolved (D-14)

None. The tracer task's gate was met by re-running its verify from the same CI run (green, `publish.test.ts` passing) before expansion; the plan's reversibility note on the API is recorded above and needed no checkpoint.

## Pending

Nothing for Harry. No host evidence is needed by this plan. Linear OUT-263 is for the orchestrator to close.

## Known Stubs

None. `events(...)` accepts `commands`, `audits`, `commandTargets`, `subscriptions` and `acceptsCommandsFrom` and passes them to the declaration; nothing writes commands or audits until 04-32, and nothing consumes subscriptions until 04-13 onward. These are declaration fields, not placeholder behaviour.

## Threat Flags

None beyond the plan's register. T-04-26 (no topic or `ce_*` parameter: type tests; topic computed from the service name), T-04-27 (`envelopeFromContext` reads only the caller, message and system markers: `envelope-from-context`), T-04-28 (`change-without-event-fails-commit`), T-04-29 (`invalid-payload-fails-change`) and T-04-30 (`second-writer-refused-by-unique-index`, two real connections, SQLSTATE 23505 on `chassis_outbox_version`) are covered by named cases.

## Self-Check: PASSED

- events.ts, define-event.ts, publish.ts, context.ts, outbox-assert.ts and both test files are on chassis main at ae7fea6.
- PR 39 merged; CI run 46605902414 success.
