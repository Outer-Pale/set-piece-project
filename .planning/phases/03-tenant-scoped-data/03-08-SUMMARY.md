---
phase: 03-tenant-scoped-data
plan: 08
subsystem: chassis-db
tags: [aggregate, versioning, etag, postgres, kysely]
requires: ["03-01", "03-05", "03-06"]
provides:
  - "chassis-db: defineAggregate, trx.change, trx.delete, trx.afterCommit, VersionConflictError, NotFoundError, SecondAggregateError"
affects: [03-12, 03-15, 03-19, 03-20]
key-files:
  created:
    - chassis:packages/chassis-db/src/aggregate.ts
    - chassis:packages/chassis-db/src/change.ts
    - chassis:packages/chassis-db/test/change.test.ts
    - chassis:.changeset/03-08-trx-change.md
  modified:
    - chassis:packages/chassis-db/src/tx.ts
    - chassis:packages/chassis-db/src/index.ts
    - chassis:packages/chassis-db/test/db-tx.test.ts
    - chassis:packages/chassis-db/etc/chassis-db.api.md
decisions:
  - "trx.change returns { version, row }; trx.delete returns { version: n + 1 }"
  - "afterCommit callbacks run after the Kysely transaction resolves; an error in one rejects db.tx although the commit has happened"
status: complete
duration: ~40m
completed: 2026-12-01
actuals:
  tokens: 14000
  tasks: 2
  commits: 1
chassis_pr: "Outer-Pale/chassis#22"
chassis_merge_sha: bb0bf62c4e7fa4724ed30f8fecab1d716e41ccc5
ci_run_id: 46583177017
---

# Phase 3 Plan 08: trx.change Summary

`db.tx`'s transaction now has `change`, `delete` and `afterCommit`: the version is checked and incremented in one `UPDATE ... WHERE tenant_id = current_setting(...) AND id = $id AND version = $n RETURNING *`, proven against postgres:18 in chassis CI.

## Delivery

- Chassis PR Outer-Pale/chassis#22, squash-merged to main as `bb0bf62c4e7fa4724ed30f8fecab1d716e41ccc5` (feature commit `913989d`).
- CI run 46583177017 green. Its log shows `✓ test/change.test.ts (13 tests)` and `✓ test/db-tx.test.ts (15 tests)`. `pnpm check` (publint, attw, API Extractor) was green locally and the API report is in the merge.
- Also run locally on a PG16 stand-in with a `uuidv7()` shim: 28 pass.
- `jit:run`: skipped, reason recorded. The change's own suites, including a two-connection concurrency case, pin each behaviour, and no Docker is available here for generated database tests.

## Final signatures (plans 03-12 and 03-19 use these)

```ts
const examples = defineAggregate({ type: "example", table: "examples" });

trx.change(agg: Aggregate, id: string, version: number,
           fn: () => Record<string, unknown> | Promise<Record<string, unknown>>,
           options?: { reason?: string }): Promise<{ version: number; row: Record<string, unknown> }>
trx.delete(agg, id, version, options?): Promise<{ version: number }>   // version + 1
trx.afterCommit(fn: () => void | Promise<void>): void
```

- A stale version throws `VersionConflictError` (marker `{ status: 412, code: "precondition-failed", retryable: true }`). A missing row, or another tenant's, throws `NotFoundError` (marker `{ status: 404, code: "not-found" }`). Both carry `Symbol.for("chassis.problem")`, as 03-06 requires, so chassis-http answers them as Problems without a report. Postgres error `40001` also maps to `VersionConflictError`.
- `fn` may not return `version`, `id` or `tenant_id` (throws). The table must have `tenant_id`, `id` and `version` columns and a row-level policy on `chassis.tenant_id`.
- A second aggregate (different type or id) in one transaction throws `SecondAggregateError` naming both, unless `{ reason }` is non-empty. An empty reason throws. No event check (D-15); the data-migration helper is not built (D-16).
- `Trx` is now `Transaction<DB> & TrxExtras`; the methods are attached to the Kysely transaction, so queries are unchanged.

## Checks

`change.test.ts` (13): tracer v1 to v2; reserved keys refused; new row has version 1 and a version-7 id (DB-5); stale version 412 and row untouched; concurrent changes on two real connections with a `pg_stat_activity` lock-wait barrier (one wins v2, the other a retryable 412); another tenant's id gives 404 for change and delete with the row unchanged; unknown id 404; delete at v2 reports v3 and removes the row; stale delete 412; second aggregate refused naming both ids; allowed with a reason, empty reason refused; same aggregate twice allowed; a change with no publish commits (D-15). `db-tx.test.ts` gains 3: order `body, after, resolved`; the commit is visible to another connection inside the callback; never runs on rollback.

## Deviations from Plan

**1. [Rule 3 - Blocking] No TypeScript parameter properties.** The package builds with `erasableSyntaxOnly`, so the error classes declare their fields explicitly. No behaviour change.

Task 1 (tracer) and Task 2 landed in one commit; the tracer gate was the same CI run.

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing needed `harry-msi-server`. Chassis packages are unreleased; 0.1.4 is plan 03-18. Template, sample and the 412 mapping through Kong are checked in 03-19, 03-20 and 03-21.

## Needs Harry: tags

None.

## Known Stubs

None.

## Self-Check: PASSED

Merge SHA `bb0bf62` is the chassis main squash commit; CI green on postgres:18 with 13 and 15 tests; changeset and API report in the merge.
