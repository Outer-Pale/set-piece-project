---
phase: 05-permissions
plan: 14
subsystem: chassis-authz
tags: [authz, revoke, write-entry, AUTHZ-03, AUTHZ-04, D-14, D-15, D-19, D-21]
requires: ["05-13"]
provides:
  - "authz.revoke(request, { aggregate, id }, { relation, user }): Idempotency-Key and If-Match required, stored version read for the caller's tenant, POST /v1/revokes at n+1 with the derived key, all before db.tx"
  - "authz().extension fails a transaction at commit (RevokeUntouchedError) when it did not change or delete the revoked aggregate"
  - "schemas/bodies/revokes.v1.json (closed), shipped under PERMISSIONS_SCHEMAS_DIR"
  - "@outer-pale/chassis-authz/write: writeRelationship({ outbound, settings, key }, { op, tuple, remainingMs? })"
affects: [05-16, 05-17, 05-24, 05-25, 05-27, 05-29]
status: complete
completed: 2026-12-01
key-files:
  created:
    - chassis:packages/chassis-authz/src/revoke.ts
    - chassis:packages/chassis-authz/src/write.ts
    - chassis:packages/chassis-authz/schemas/bodies/revokes.v1.json
    - chassis:packages/chassis-authz/test/revoke.test.ts
    - chassis:packages/chassis-authz/test/revoke-precheck.test.ts
    - chassis:packages/chassis-authz/test/write.test.ts
    - chassis:.changeset/05-14-authz-revoke.md
  modified:
    - chassis:packages/chassis-authz/src/{authz,index}.ts
    - chassis:packages/chassis-authz/{package.json,etc/chassis-authz.api.md}
    - chassis:packages/chassis-authz/test/grant-stubs.ts
key-decisions:
  - "A missing Idempotency-Key on a revoke is 400 idempotency-key-required (the published Phase 3 code and status), not 428"
  - "A failed revoke (5xx, 401, network, breaker open) is 503 authz-unavailable retryable; a 4xx refusal keeps permissions' status and code; a spent budget is 504 deadline-exceeded"
  - "The revoke body carries actor and, for a person actor with a UUID id, onBehalfOf, as the grant body does (05-13)"
  - "The touched check lives in authz().extension's beforeCommit (the same extension as trx.grant); create results do not count"
  - "revokeKey uses JSON.stringify with the four keys in sorted order, which equals chassis-http's canonicalJson for four strings (canonicalJson is not exported)"
actuals:
  tokens: 16000
  tasks: 3
  commits: 1
---

# Phase 5 Plan 14: chassis-authz, part 4: the revoke before the change, and the write entry point for permissions Summary

`authz.revoke` checks Idempotency-Key and `If-Match` against the stored version before any call. It then sends the revoke to permissions at n+1 with a key derived from the request's key, and fails the request when the revoke fails. A transaction that does not change the revoked aggregate fails at commit. `@outer-pale/chassis-authz/write` is the write path for `permissions`.

## Result

- Chassis PR #65 (Outer-Pale/chassis; Linear OUT-304) was squash-merged as **`8f8dcfaff8831c19f23c78c6a5d2e18dc501dde4`** at 2026-12-01T15:07:20Z. Branch commits: 2e8ea28 (feature) and 42921f4 (test fix). Main had not moved since e9103a8, so no merge of main was needed.
- PR CI `ci` run 46674070469 passed. These log lines were read through `gh api .../jobs/<id>/logs`:
  - `✓ test/revoke.test.ts (10 tests)` (Postgres)
  - `✓ test/revoke-precheck.test.ts (10 tests)`
  - `✓ test/write.test.ts (3 tests)`
  - `Tests  79 passed (79)` for chassis-authz
- Local checks:
  - `vitest run test/revoke-precheck.test.ts test/write.test.ts`: 13 passed.
  - `pnpm check` for chassis-authz exited 0 after the API report was refreshed.
  - `jq -e '.additionalProperties == false'` on `revokes.v1.json` exited 0.
  - `jq -e '.exports["./write"].default == "./dist/write.js"'` exited 0.
- The worktree `/home/user/chassis-p5-14` and the local branch were removed. Deleting the remote branch was refused ("remote end hung up"), so `claude/05-14-authz-revoke` stays on origin, already merged.
- JiT was skipped (D-37). `jit.js skip` was recorded, and the PR body says so.

## API as merged (05-16, 05-24, 05-25 and 05-27 read this)

```ts
// in a route that revokes (declare idempotent: "required"), before db.tx:
await az.revoke(request, { aggregate: examples, id }, { relation: "can_read", user: "user:<id>" });
return db.tx(request, async (trx) => {
  const changed = await trx.change(examples, id, ifMatch(request), ...);   // must change (or delete) that aggregate
  await trx.publish(changed, ...);
});
```

- Order in `revoke`, with no network call and nothing stored until the last step:
  1. The relation must be declared and `tokens` must be set (both are programming errors).
  2. The caller needs a tenant.
  3. `Idempotency-Key` is required: missing gives 400 `idempotency-key-required`, malformed gives 400 `bad-request`.
  4. `If-Match` is checked with chassis-http's `ifMatch`: missing gives 428, a malformed value gives 412.
  5. The stored version is read on its own pool connection: `begin read only`, `set_config('chassis.tenant_id', tenant, true)` plus a statement timeout from the budget, then `select version ... where tenant_id = current_setting(...) and id::text = $1`. No row, including another tenant's row under RLS, gives 404 `not-found`.
  6. The stored version must equal `If-Match`, or the call gives 412 `precondition-failed`.
  7. `tokens.get("permissions", tenant)`, then `POST /v1/revokes` on outbound target `permissions`, with remaining budget minus 50 ms, or 3 s (`REVOKE_WAIT_MS`) when there is no budget.
- Body: `{ object: "<svc>_<aggregate>:<id>", relation, user, version: n + 1, key, actor: { type, id }, onBehalfOf? }`. `key = sha256('{"key":<idem>,"object":…,"relation":…,"subject":<user>}')` as hex (`revokeKey`).
- Answers:
  - 2xx: the request is marked written-to (`markWrite`), and `{ aggregate, id }` is pushed to `request[PENDING_REVOKES]` (`Symbol.for("chassis.authz.revokes")`).
  - 5xx, 401, or a network error, open breaker or token failure: 503 `authz-unavailable`, `retryable: true`.
  - Another 4xx: permissions' own status and `code`. The fallback code is `revoke-refused`, and `retryable` comes from the body.
  - `OutboundDeadline`: 504 `deadline-exceeded`.
- At commit, `authz().extension.beforeCommit` throws `RevokeUntouchedError` (Problem 500 `internal-error`) for each pending revoke that has no `change` or `delete` result for the same aggregate and id. The transaction rolls back, including its idempotency key row. The revoke stands (D-15).
- A completed request is replayed by chassis-http's idempotency short read before the handler runs, so a replay sends no revoke. This is proven by `revoke-replay-sends-none`.
- `@outer-pale/chassis-authz/write`: `writeRelationship({ outbound, settings, key }, { op: "grant" | "revoke", tuple: { user, relation, object }, remainingMs? })`. It sends one OpenFGA `write`, with `writes` and `on_duplicate: "ignore"` for a grant, or `deletes` and `on_missing: "ignore"` for a revoke. It throws 503 `authz-unavailable` retryable on any failure and 504 when no time is left. It also exports `WRITE_WAIT_MS` (3 s default) and the `TupleKey` type. It is not in the main entry. API Extractor covers only the main entry, so `./write` is reported by its own `dist/write.d.ts`, which `attw` checks.
- New main-entry exports: `PENDING_REVOKES`, `REVOKE_WAIT_MS`, `RevokeUntouchedError`, `revokeKey`, and the types `Revoke`, `RevokeBody`, `RevokeOptions` and `RevokeTarget`. `Authz` gains `revoke`.

## Tests (one per behaviour bullet)

- `revoke.test.ts` (Postgres, CI, 10 tests):
  - tracer `revoke: sent at n+1 before the change commits`: row at 3, permissions sees version 4 and the derived key while the row is still at 3, and the row ends at 4
  - `revoke-no-if-match-428`
  - `revoke-forged-if-match-412`
  - `revoke-no-idempotency-key`
  - `revoke-failed-fails-request` (503 retryable, the transaction callback never ran)
  - `revoke-refused-fails-request` (403)
  - `revoke-retry-identical`
  - `revoke-replay-sends-none`
  - `revoke-untouched-commit-fails` (500, revoke recorded, row and idempotency table unchanged)
  - `revoke-cross-tenant-404`
- `revoke-precheck.test.ts` (local, injected version reader, 10 tests): 428, 412, missing key, malformed key, missing row 404, undeclared relation, the key recipe, n+1 with token and onBehalfOf, 503 and 403 mapping, and the touched check as a unit.
- `write.test.ts` (local, fake OpenFGA): `write-grant-ignore-duplicate`, `write-revoke-ignore-missing`, `write-failure-throws`.

## Deviations from Plan

**1. [Rule 1 - Contract conflict] Missing Idempotency-Key is 400, not 428.** The plan's bullet says "428 with the published code for a missing key". The published code `idempotency-key-required` is fixed at 400 (Phase 3 D-18, chassis-http's preHandler), and a code must not carry two statuses. The test is named `revoke-no-idempotency-key` and asserts 400 with that code. On a route that declares `idempotent: "required"`, the preHandler already gives the same 400 before the handler runs.

**2. [Rule 2] The revoke body carries `actor` and an optional `onBehalfOf`.** The plan's schema lists `object, relation, user, version, key`, optional `actor`, closed. `onBehalfOf` (a UUID) is added as an optional property for parity with 05-13's grant body and D-23 (permissions' revoked event names the person). chassis-http strips it before validation on a route that declares `acceptsOnBehalfOf`. The schema is still closed, as the plan's jq check requires. Unlike the grant command schema, a body schema is not a ce_type, so the declarations export does not touch it. `version` has `minimum: 2`, because n is at least 1.

**3. [Rule 3 - Blocking] The test helper `test/grant-stubs.ts` gains `/v1/revokes`** (`revokeMode` "ok" | "503" | "403" and an awaited `onRevoke` hook). It is not in the plan's file list. Both revoke test files share it.

**4. [Rule 1 - Bug, found in CI] The tracer's read raced the commit.** In the first PR run (46672552053), the hook started the read but the stub answered before the read finished, so the read saw 4. The stub now awaits the hook before it answers (42921f4).

**5. `canonicalJson` is not exported by chassis-http.** `revokeKey` writes the four string fields in sorted key order with `JSON.stringify`, which gives the same text. A test pins the exact canonical string. Exporting `canonicalJson` would have meant changing a second package.

**6. Verify commands use `pnpm -C ../chassis`.** I ran the same commands in the worktree `/home/user/chassis-p5-14`, and read CI through REST `gh api`.

## Pending / known limits

- No tie rule (D-15, A-2 stays with OUT-5).
- No host evidence in this plan. Template v5 (05-16, 05-17) and permissions (05-24 to 05-27) use these APIs. The `services` and `authz` proofs in Setpiece still wait on Harry's D-13 grant.
- 05-24 / D-16: Setpiece's `contracts/permissions` must carry `bodies/revokes.v1.json` next to `bodies/grants.v1.json`, outside the folder `schemaGates` checks. The parity check compares both files.
- The remote branch `claude/05-14-authz-revoke` could not be deleted from here, so Harry can delete it. It is merged.

## Checkpoints auto-resolved (D-14)

None. The plan has no checkpoint and adds no package.

## Known Stubs

None.

## Threat Flags

None new.
- T-05-34: the version comes from the stored row, and 412 is returned before any call (`revoke-forged-if-match-412`, local and Postgres).
- T-05-35: a failed revoke fails the request before `db.tx` (`revoke-failed-fails-request`, where the transaction callback count is 0).
- T-05-36: the tenant-scoped read under RLS (`revoke-cross-tenant-404`).

## Self-Check: PASSED

- PR #65 merged (`merged_at` 2026-12-01T15:07:20Z), and `8f8dcfa` is on Outer-Pale/chassis main.
- CI run 46674070469 passed with all three new test files listed.
- The worktree is removed.
