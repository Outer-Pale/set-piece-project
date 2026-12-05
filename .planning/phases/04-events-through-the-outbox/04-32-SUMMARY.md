---
phase: 04-events-through-the-outbox
plan: 32
subsystem: chassis-events
tags: [outbox, audit, command, discard, d-26]
requires: ["04-10"]
provides:
  - "trx.audit and trx.command in chassis-events"
  - "the chassis audit type <svc>.audit.discard.v1, declared by every events(...)"
affects: [04-19, 04-33, 04-36]
key-files:
  created:
    - "chassis:packages/chassis-events/src/audit-types.ts"
    - "chassis:packages/chassis-events/test/audit-command.test.ts"
    - "chassis:packages/chassis-events/test/fixtures/contracts-sink/schemas/"
    - "chassis:.changeset/04-32-audit-command.md"
  modified:
    - "chassis:packages/chassis-events/src/events.ts"
    - "chassis:packages/chassis-events/src/define-event.ts"
    - "chassis:packages/chassis-events/src/index.ts"
    - "chassis:packages/chassis-events/etc/chassis-events.api.md"
decisions:
  - "D-26 taken: the discard audit type is <svc>.audit.discard.v1 (one-way)"
  - "The receiver's command schema is found at <schemasDir>/<ce_type>/<rev>.json; the highest rev is the validator"
  - "ce_dataschema of a command is <schemaBase>/<target>/<ce_type>/<rev>.json: the sender's schemaBase with the receiver's name"
status: complete
commits: 1
plan_head_before: 14e8c2aa246f05cedf56c60c2bdd25e645d970ae
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 14000
  tasks: 2
  commits: 1
requirements-completed: [EVT-01, EVT-02]
---

# Phase 4 Plan 32: trx.audit, trx.command and the discard audit type Summary

`events(...)` now writes all three outbox kinds: `trx.audit` on `audit.<svc>` (no aggregate, no version, the actor as subject), `trx.command` on `cmd.<target>` (declared targets only, payload checked against the receiver's own schema), and every service declares `<svc>.audit.discard.v1` with its schema. All code is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 1` counts Setpiece commits).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/40 (Linear OUT-285), squash-merged
- Merge SHA on chassis main: 7e752960a17933ea650ab0146f2775562f415704 (on top of 697ac8b, 04-11's merge)
- CI runs: tracer head c148159, run 46606988561 (`audit-command.test.ts (4 tests)`); final head 8815010, run 46607462631 (`audit-command.test.ts (8 tests)`), both success. Read through REST.
- Local: `pnpm build`, `tsc -p tsconfig.test.json` and `pnpm --filter @outer-pale/chassis-events check` (publint, attw, API Extractor) green. Postgres suites ran only in CI (no Docker here).
- JiT: skipped through `jit.js skip` (executor has no subagent tool); stated in the PR body. Phase-level JiT runs in the ship plan.
- Worktree `/home/user/chassis-p4-32` and the local branch removed. The remote branch could not be deleted (the proxy refused it); GitHub can delete it.

## Signatures (04-19, 04-33, 04-36 use these)

```ts
trx.audit(action: string, major: number, payload: unknown): Promise<void>
  // type = auditType(service, action, major); undeclared -> UndeclaredAuditTypeError; bad payload -> InvalidAuditPayloadError (.problems)
  // row: kind "audit", topic audit.<svc>, aggregatetype null, aggregateid and ce_subject = the actor id (ce_authid), ce_aggregateversion null
trx.command(target: string, type: string, key: string, payload: unknown): Promise<void>
  // undeclared target -> UndeclaredCommandTargetError (before anything); type with no schema for that target -> UndeclaredCommandTypeError;
  // bad payload -> InvalidCommandPayloadError (.problems). row: kind "command", topic cmd.<target>, aggregatetype null, aggregateid and ce_subject = key, no version
events({ ..., audits?: { type, major, rev, schema }[], commandTargets?: { [target]: { schemasDir } } })
  // audits now require a schema (they are validated); commandTargets changed from string[] to a record; declaration.commandTargets is its keys
DiscardAuditSchema, DISCARD_ACTION ("discard")   // exported; payload { subscriber, partitionKey, topic, kafkaPartition, kafkaOffset, ceId, reason? }
```

- Neither audit nor command takes part in A-6 (they are not tied to a change result).
- `ctx.caller.tenant` is the row's tenant, as for `publish`. Actor, correlation, cause and trace come from `envelopeFromContext`, so a consumer's message context (`MESSAGE_CONTEXT`) and a system context (`SYSTEM_CONTEXT`) work for audit and command. 04-19 and 04-33 must still put a tenant on the context they pass to `db.tx`.
- The receiver's schemas are read once, synchronously, when `events(...)` is called; a missing `schemasDir` throws at start-up.
- `compilePayloadSchema` was extracted from `defineEvent` (internal, not exported from the package index).

## One-way decisions taken

- **D-26: the discard audit `ce_type` is `<svc>.audit.discard.v1`** (revision 1; schema `{ subscriber, partitionKey, topic, kafkaPartition, kafkaOffset, ceId, reason? }`, all strings except the two integers). Once an audit record carries it the type is permanent. It is now declared by every `events(...)` and exported under the service's name by `chassis declarations export`. Settled by CONTEXT D-26 and already listed in HARRY-ACTIONS "For review". Nothing writes a discard record until 04-19, so no `ce_type` has been published yet; the chassis release (04-21) is the point of no return in practice.

## Deviations from Plan

**1. [Rule 2 - Missing critical] Audits need a schema.** The plan's `audits` option was the declaration's `TypeRef` (no schema), but `trx.audit` has to validate. `EventsOptions.audits` now requires `schema`, and `events(...)` rejects an audit type that is duplicated or does not start with `<service>.audit.`.

**2. [Rule 3 - Blocking] `commandTargets` option type changed** from `readonly string[]` to a record, as the plan's key_links say. Nothing else in the repository used the option.

**3. Command `ce_dataschema` host.** The plan does not say whose `schemaBase` a command's `ce_dataschema` uses. I used the sender's `schemaBase` with the receiver's name (`<schemaBase>/<target>/<type>/<rev>.json`), which is right when the platform shares one base (D-13). If a receiver publishes elsewhere, a later plan adds a per-target base.

**4. CI waits and verify commands** read through REST (`gh api`), as the brief allows. The PR was opened before the first CI wait because CI runs on pull requests only. Verify check 2's second command (`check`) was run locally and the committed API report refreshed from `temp/`.

## Checkpoints auto-resolved (D-14)

None. The tracer gate was met by reading CI run 46606988561 (green, `audit-command.test.ts (4 tests)`) before expanding to Task 2.

## Pending

Nothing for Harry. No host evidence is needed. Linear OUT-285 is for the orchestrator to close.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register. T-04-90 (payload checked against the receiver's schema before insert: `invalid-payload-fails-change (command)`, `highest revision`) and T-04-91 (actor from context only: the `audit: own topic, no version` and `command: declared target only` cases read `ce_authid` and `ce_authtype` from the request context) are covered.

## Self-Check: PASSED

- `audit-types.ts`, `audit-command.test.ts`, the three fixture files and `.changeset/04-32-audit-command.md` are on chassis main at 7e75296.
- PR 40 merged; CI run 46607462631 success with 8 tests.
- `git show origin/main:packages/chassis-events/src/audit-types.ts | grep -c "audit.discard"` prints 1 (acceptance: at least 1).
