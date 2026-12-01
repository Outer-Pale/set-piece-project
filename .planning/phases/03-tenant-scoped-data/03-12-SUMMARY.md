---
phase: 03-tenant-scoped-data
plan: 12
subsystem: chassis-http
tags: [idempotency, replay, chassis-db, seam]
requires: ["03-02", "03-05", "03-06", "03-08"]
provides:
  - "chassis-http: http({ db }) idempotency preHandler, IdempotencyStore (type), IDEMPOTENCY_KEY_PATTERN, CHASSIS_TX_HOOKS"
  - "chassis-db: createIdempotencyStore(db), db.tx runs the request's chassis.tx.hooks after() before commit"
affects: [03-15, 03-16, 03-19, 03-20]
key-files:
  created:
    - chassis:packages/chassis-http/src/idempotency.ts
    - chassis:packages/chassis-db/src/idempotency.ts
    - chassis:packages/chassis-http/test/idempotency-read.test.ts
    - chassis:packages/chassis-http/test/no-db.test.ts
    - chassis:packages/chassis-http/test/fixtures/idempotency-db/migrations/0001_things.sql
    - chassis:.changeset/03-12-idempotency-read.md
  modified:
    - chassis:packages/chassis-http/src/http.ts
    - chassis:packages/chassis-http/src/index.ts
    - chassis:packages/chassis-http/package.json
    - chassis:packages/chassis-db/src/tx.ts
    - chassis:packages/chassis-db/src/index.ts
    - chassis:packages/chassis-*/etc/*.api.md
    - chassis:pnpm-lock.yaml
decisions:
  - "The value a db.tx callback returns is the stored response body; the handler must send that same value"
  - "Without http({ db }) the Idempotency-Key header is not looked at (edge-auth and other db-less services unchanged)"
status: complete
commits: 1
actuals:
  tasks: 3
  commits: 1
chassis_pr: "Outer-Pale/chassis#23"
chassis_merge_sha: ab2b25f34c4ecddb23bb93ff77a312808ab45888
ci_run_id: 46584116607
---

# Phase 3 Plan 12: Idempotency, part 1 Summary

A `required` or `optional` change route with an `Idempotency-Key` now replays its stored 2xx (status, body, `ETag`, `Location`, `Content-Type`) without running the handler, answers 422 `idempotency-key-reused` for a different request, and stores a first 2xx in the handler's own transaction.

## Delivery

- Chassis PR Outer-Pale/chassis#23, squash-merged to main as `ab2b25f34c4ecddb23bb93ff77a312808ab45888` (two branch commits). CI run `46584116607` green; its log shows `✓ test/idempotency-read.test.ts (19 tests)` and `✓ test/no-db.test.ts (3 tests)` on postgres:18. `pnpm check` (publint, attw, API Extractor) green; API reports are in the merge.
- Also run locally against a PG16 stand-in (19 of 19 passed); the rest of chassis-http passed locally, and only the testcontainers suites need Docker.
- `jit:run`: skipped, reason recorded (the 19 tests pin each scope column and rule; generated DB tests need Docker).

## Final seam shape (plans 03-15, 03-19 and 03-20 use it)

```ts
// chassis-http
http({ routes, logger, auth, db?: IdempotencyStore })   // option name is `db`; it takes the STORE, not the Db
interface IdempotencyStore {
  read(scope: IdempotencyScope): Promise<StoredResponse | undefined>;   // plain pooled read
  insert(trx: unknown, record: IdempotencyRecord): Promise<void>;       // runs in db.tx's transaction
}
// chassis-db
createIdempotencyStore(db: { pool }): IdempotencyStore                  // db = createDb(...)
// service wiring:  http({ ..., db: createIdempotencyStore(db) })
```

- The seam is `request[Symbol.for("chassis.tx.hooks")] = { after(trx, result) }`, set by the preHandler on a first request. `db.tx` calls `after(handle, value)` after the callback returns and inside the transaction, so a throw rolls everything back. Only 2xx (by `reply.statusCode`) is inserted.
- Handler convention: set status and headers (`reply.code(201).header("location", ...)`, `setEtag`) inside the `db.tx` callback and return the response body from it; that value is stored (jsonb, so a replay is equal JSON, not the same bytes) and the handler sends the same value. Use one `db.tx` per such route. `Content-Type` defaults to `application/json; charset=utf-8` when the handler set none.
- Scope: `tenant_id`, `caller_sub`, `client_id` from `request.caller` (a service context token already carries `svc:<name>` in `sub` and `client_id`), `route` = `METHOD /declared/{template}`. Hash = SHA-256 of canonical JSON of `{ method, route, params, query, body }`.
- Key rules: `^[A-Za-z0-9_-]{16,128}$` else 400 `bad-request` (detail names the header); absent on `required` gives 400 `idempotency-key-required`; absent on `optional` runs and stores nothing; GET routes never get the hook.
- Package graph: `@outer-pale/chassis-db` is an optional peer (`>=0.1.3 <0.2.0`) plus workspace dev dependency of chassis-http; no import of it in `src/` and none in `dist` (`no-db.test.ts` scans dist).
- Left for 03-15: a stored row with a null `response_status` is answered 409 `idempotency-in-progress` as a guard only; the real running-twin path (lock timeout, `23505` re-read, rollback frees the key) is not built.

## Deviations from Plan

**1. [Rule 3 - Blocking] The tracer, 422/400 cases and exports landed in two commits, not three.** Tasks 1 and 2 share one test file, so they went in one commit and Task 3 (exports, `no-db.test.ts`, API reports, changeset) in a second. No behaviour change.

**2. [Rule 3 - Blocking] `pnpm-lock.yaml` edited by hand.** `pnpm install` here also rewrote unrelated `jiti` entries, so only the three-line importer entry for the new dev dependency was added; `pnpm install --frozen-lockfile` accepts it.

**3. Plan said the store checks `reply.statusCode` in chassis-db's `tx.ts`.** `db.tx` has no reply, so the hook closure created in chassis-http checks the status and `tx.ts` only calls `after`.

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing needed `harry-msi-server`. The packages are unreleased; 0.1.4 is plan 03-18. Replay through Kong is checked in 03-20 and 03-21.

## Needs Harry: tags

None.

## Known Stubs

None.

## Self-Check: PASSED

Merge SHA `ab2b25f` returned by the squash-merge API; CI log lines for both test files seen; changeset and API reports in the merge.
