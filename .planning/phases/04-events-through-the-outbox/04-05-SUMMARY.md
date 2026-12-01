---
phase: 04-events-through-the-outbox
plan: 05
subsystem: chassis-db
tags: [extensions, outbox, versioning, session, data-migration]
requires: ["04-01"]
provides:
  - "createDb({ extensions }): TxExtension seam on db.tx with beforeCommit veto"
  - "trx.create, per-transaction results list, advanceVersion"
  - "db.session for session locks"
  - "migrateData (C0023 A-7) with SYSTEM_CONTEXT"
affects: [04-10, 04-19, 04-32, 04-33]
key-files:
  created:
    - "chassis:packages/chassis-db/src/extensions.ts"
    - "chassis:packages/chassis-db/src/session.ts"
    - "chassis:packages/chassis-db/src/migrate-data.ts"
    - "chassis:packages/chassis-db/test/extensions.test.ts"
    - "chassis:packages/chassis-db/test/create.test.ts"
    - "chassis:packages/chassis-db/test/migrate-data.test.ts"
    - "chassis:.changeset/04-05-db-extensions.md"
  modified:
    - "chassis:packages/chassis-db/src/tx.ts"
    - "chassis:packages/chassis-db/src/change.ts"
    - "chassis:packages/chassis-db/src/pool.ts"
    - "chassis:packages/chassis-db/src/index.ts"
    - "chassis:packages/chassis-db/etc/chassis-db.api.md"
decisions:
  - "OQ-4 (one-way): a second event for one change advances the row version through advanceVersion (RESEARCH recommendation)"
  - "TxState carries recordAdvance so advanceVersion, which sees only the public view, can append the continuation result"
  - "trx.create sets version = 1 explicitly and tenant_id from current_setting through a sql template, so it does not rely on table defaults"
  - "db.session destroys the connection when fn throws (release(err)), which also drops any session lock it held"
status: complete
commits: 1
plan_head_before: a4475afb9a60b965e3df06ea972dcd6c67b85bc7
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 14000
  tasks: 3
  commits: 1
requirements-completed: [EVT-01]
---

# Phase 4 Plan 05: chassis-db extension seam Summary

chassis-db gains the seam `events(...)` (04-10) will plug into, `trx.create`, a per-transaction results list, `advanceVersion`, `db.session` and `migrateData`, with no dependency on chassis-events. All code is in `Outer-Pale/chassis`; the only Setpiece file is this SUMMARY (`commits: 1` counts Setpiece commits).

## Delivery

- PR: https://github.com/Outer-Pale/chassis/pull/37 (Linear OUT-258), squash-merged
- Merge SHA on chassis main: 6184f54669e17e50396ff5ba4bf5f8d0ec333fcf
- CI run: 46604667596 (job `check` 142494291778), success; the merge ref was tested on top of main acb6fbf, which was still main at merge time.
- CI log (read through REST, `gh run view` not used): `test/create.test.ts (8 tests)`, `test/extensions.test.ts (4 tests)`, `test/migrate-data.test.ts (2 tests)`; chassis-db 62 tests passed in 7 files.
- Local: `pnpm build` and `pnpm check` (publint, attw, API Extractor) green; testcontainers suites ran only in CI (no Docker here).
- JiT: skipped (executor has no subagent tool; phase-level JiT runs in the ship plan). Said so in the PR body.
- Worktree `/home/user/chassis-p4-05` removed.
- Guards: no `chassis-events` import in chassis-db source or package.json (0 hits; one doc comment reworded to avoid the name); no `sql.raw` in change.ts or extensions.ts.

## Final signatures (04-10, 04-19, 04-32, 04-33 build on these)

```ts
interface TxExtension {
  readonly name: string;
  attach(trx: Kysely<any>, ctx: TxContext, state: TxState): Record<string, unknown>;
  beforeCommit?(trx: Kysely<any>, ctx: TxContext, state: TxState): Promise<void>;
}
interface TxResult { aggregate: string; table: string; id: string; version: number; op: "create"|"change"|"delete"; published: boolean }  // all readonly
interface TxState {
  readonly results: readonly TxResult[];
  resultOf(result: ChangeResult | DeleteResult): TxResult | undefined;
  markPublished(result: ChangeResult | DeleteResult): void;
  recordAdvance(from: ChangeResult | DeleteResult, next: ChangeResult): void;
}
advanceVersion(trx: Kysely<any>, state: TxState, result: ChangeResult | DeleteResult): Promise<ChangeResult>
class AdvanceDeleteError   // chassis.problem marker { status: 500, code: "internal-error" }
trx.create(agg, row, options?): Promise<ChangeResult>   // { version: 1, row }
Db.session<T>(fn: (client: SessionClient) => Promise<T>): Promise<T>
SessionClient = { query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }> }
SYSTEM_CONTEXT = Symbol.for("chassis.system")           // value { service }
migrateData({ db, service, tenants, aggregate, select(trx), change(row), event: { type, payload(row) } })
```

How it behaves:
- `attach` results are added to the handle after chassis-db's own methods; a name already taken (by chassis-db, another extension or the Kysely transaction) throws `extension X cannot add trx.<name>: it already belongs to Y`.
- `beforeCommit` of each extension runs in order inside the transaction after the request's `hooks.after`; a throw rolls everything back (proved: the row stays at version 1).
- Results are looked up by the object handed to the caller (`resultOf`), so an extension needs no id bookkeeping. `advanceVersion` appends a new `change` result for n + 1; the earlier result keeps its own `published` flag.
- `trx.create` refuses `version` and `tenant_id`; `id` may be given. A create without an id is checked against the one-aggregate rule before the insert, so a refused create leaves no stray row.
- `migrateData` passes `{ reason: "data migration" }` to `trx.change`, because one transaction changes many rows and the one-aggregate rule would otherwise refuse the second. It throws before selecting if the Db has no `publish`.

## One-way decisions taken

**OQ-4 (several events for one change): advance the row version per extra event.** RESEARCH's recommendation, Pitfall 4. A second `trx.publish` for the same result calls `advanceVersion`, which moves the row from n to n + 1 in one `UPDATE ... WHERE version = n` and returns a new result. Each event's `ce_aggregateversion` is therefore a version the row held, the unique index `chassis_outbox_version` never refuses a legitimate later event, and the row ends at the last event's version (asserted in `create.test.ts`, "advance: consecutive versions"). A delete result cannot be advanced (`AdvanceDeleteError`).
Alternative not taken: forbid a second event per change in the skeleton, which would change E7-W-12's test. Why it matters: published event versions are permanent (M0025). Already listed in HARRY-ACTIONS "For review (one-way)".

## Deviations from Plan

**1. [Rule 2 - Missing critical] `migrateData` passes a change reason.** The plan's action did not say how several rows change in one tenant transaction under the one-aggregate rule; without `{ reason }` the second row throws `SecondAggregateError`. Fixed inline; covered by the 3-row test.

**2. [Rule 3 - Blocking] `TxState.recordAdvance`.** The plan gave `advanceVersion(trx, state, result)` but the public state view had no way to record the continuation. Added the method to `TxState`. Commit 64fabd0 (squashed).

**3. Plan verify commands use `gh run list/view`.** Read the same run state and logs through REST (`gh api .../actions/runs`, `.../jobs`, `.../actions/jobs/<id>/logs`) and checked the same test lines. Not a deviation of substance.

No other deviations.

## Checkpoints auto-resolved (D-14)

None. The plan has no checkpoint tasks; its OQ-4 reversibility note was resolved by taking RESEARCH's recommendation (above).

## Pending

Nothing for Harry beyond the already-listed OQ-4 review item. No host evidence is needed by this plan.

## Known Stubs

None.

## Threat Flags

None beyond the plan's register. T-04-13 (veto rolls back) and T-04-14 (name clash refused) are covered by `extensions.test.ts`; T-04-15 (one tenant per transaction) by `migrate-data.test.ts`; T-04-16 (session connection destroyed on error) by `create.test.ts`.

## Self-Check: PASSED

- extensions.ts, session.ts, migrate-data.ts and the three test files are on chassis main at 6184f54.
- PR 37 merged; CI run 46604667596 success.
