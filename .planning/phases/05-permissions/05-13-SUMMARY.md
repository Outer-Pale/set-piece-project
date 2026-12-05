---
phase: 05-permissions
plan: 13
subsystem: chassis-authz
tags: [authz, grant, outbox, AUTHZ-02, D-13, D-16, D-17]
requires: ["05-08", "05-11"]
provides:
  - "trx.grant(result, { relation, user? }): permissions.grant.v1 on cmd.permissions in the transaction, then a direct POST /v1/grants after commit"
  - "authz({ tokens, logger? }) returns extension (pass to createDb with the events extension); eventsOptions.commandTargets.permissions"
  - "PERMISSIONS_SCHEMAS_DIR with schemas/permissions.grant.v1/1.json and schemas/bodies/grants.v1.json in the package files"
  - "Stable log code chassis.authz.grant_direct_failed"
affects: [05-14, 05-16, 05-24, 05-25, 05-26, 05-27]
status: complete
completed: 2026-12-01
key-files:
  created:
    - chassis:packages/chassis-authz/src/grant.ts
    - chassis:packages/chassis-authz/schemas/permissions.grant.v1/1.json
    - chassis:packages/chassis-authz/schemas/bodies/grants.v1.json
    - chassis:packages/chassis-authz/test/grant.test.ts
    - chassis:packages/chassis-authz/test/grant-direct.test.ts
    - chassis:packages/chassis-authz/test/grant-stubs.ts
    - chassis:.changeset/05-13-authz-grant.md
  modified:
    - chassis:packages/chassis-authz/src/{authz,index}.ts
    - chassis:packages/chassis-authz/{package.json,etc/chassis-authz.api.md}
key-decisions:
  - "The grant command schema is open at the top level (no additionalProperties: false), as 05-11's refusal schema: the declarations export and schemaGates refuse it (ADR 0025)"
  - "Object type is <service>_<aggregate> in underscore form (D-20); the relation must be declared in authz({ relations })"
  - "authz() takes tokens (serviceTokens) and an optional logger; trx.grant without tokens throws before writing"
  - "The direct body adds onBehalfOf = the person id when the actor is a person with a UUID id (05-07 reads it on permissions); the token never carries the person"
  - "Failure log code chassis.authz.grant_direct_failed, fields code, target, reason (status N, timeout, no budget, no tenant or an error name), object, relation; never the token"
actuals:
  tokens: 9000
  tasks: 3
  commits: 1
---

# Phase 5 Plan 13: chassis-authz, part 3, trx.grant with the outbox fallback Summary

`trx.grant` always writes a `permissions.grant.v1` command on `cmd.permissions` inside the transaction. After commit it also sends `POST /v1/grants` directly with a service-context token. It waits at most 2 s, capped by the budget, and a failed direct call never fails the request.

## Result

- Chassis PR #64 (Outer-Pale/chassis; Linear OUT-303) was squash-merged as **`e9103a826661973228ddd7afc52dc0ceea8406a3`** at 2026-12-01T14:45:16Z. Branch commits: 0c45624 (feature), 212f4ef (merge of main at dee8c62, which carried 05-12), 528444d (fix). PR CI `ci` run 46669859702 passed.
- CI log lines, read with `gh api .../jobs/<id>/logs`:
  - `✓ test/grant-direct.test.ts (13 tests)`
  - `✓ test/grant.test.ts (4 tests)` (Postgres)
  - `Tests  56 passed (56)` for chassis-authz.
- Locally, `vitest run test/grant-direct.test.ts` gave 13 passed. Check, lists, refusal-window and grant-direct together gave 45 passed, four runs in a row. `pnpm check` for chassis-authz exited 0 after the API report was refreshed. `npm pack --dry-run` lists both schema files.
- The worktree `/home/user/chassis-p5-13` was removed and the local branch deleted. JiT was skipped (D-37): `jit.js skip` was recorded and the PR body says so.

## Payload schema as merged (`schemas/permissions.grant.v1/1.json`)

```json
{ "$schema": "https://json-schema.org/draft/2020-12/schema", "type": "object",
  "required": ["object", "relation", "user", "version"],
  "properties": {
    "object":   { "type": "string", "minLength": 3, "maxLength": 256, "pattern": "^[^:#@\\s]+:[^#@\\s]+$" },
    "relation": { "type": "string", "minLength": 1, "maxLength": 50,  "pattern": "^[^:#@\\s]+$" },
    "user":     { "type": "string", "minLength": 3, "maxLength": 512, "pattern": "^[^:#\\s]+:[^#\\s]+$" },
    "version":  { "type": "integer", "minimum": 1 },
    "actor":    { "type": "object", "required": ["type", "id"],
                  "properties": { "type": { "type": "string", "minLength": 1, "maxLength": 64 },
                                  "id":   { "type": "string", "minLength": 1, "maxLength": 512 } } } } }
```

`schemas/bodies/grants.v1.json` has the same fields plus optional `onBehalfOf` (`format: uuid`). On a route that declares `acceptsOnBehalfOf`, chassis-http strips `onBehalfOf` before validation (05-07).

## API for later plans (05-14, 05-16, 05-24 to 05-27)

```ts
const tokens = serviceTokens({ outbound, service, secret });           // outbound needs edgeAuth and permissions targets
const az = authz({ ..., tokens, logger? });                            // logger: pino-style warn(fields, msg); default chassis logger
const ev = events({ ..., ...az.eventsOptions /* merge your own audits and commandTargets */ });
const db = createDb({ ..., extensions: [ev.extension, az.extension] });
az.useDb(db);
// in a create or change transaction, after the publish:
await (trx as EventsTrx & GrantTrxExtras).grant(created, { relation: "owner" });  // user defaults to user:<actor id>
```

- Command: `trx.command("permissions", "permissions.grant.v1", <aggregate id>, { object: "<svc>_<aggregate>:<id>", relation, user, version, actor: { type: ce_authtype, id: ce_authid } })`. `version` is the last version this transaction recorded for that aggregate and id when the call runs: 1 on create, and n+2 after a change that published twice (Pitfall 4, documented on `trx.grant`).
- The call is refused with `NotAResultOfThisTransactionError` for a foreign result. It also throws for a delete result, an undeclared `type#relation`, missing `tokens`, no `user` with a non-person actor, or a database built without the events extension.
- Direct call: `afterCommit`. It gets a token with `tokens.get("permissions", caller.tenant)`, then sends `POST /v1/grants` on outbound target `permissions` with `Authorization: Bearer <token>` and the body. It waits `min(2000, remaining - 50)` ms. `remaining` comes from the request deadline, else `budgetMs`, else no limit. Every failure is logged once and the call resolves.
- Exports: `PERMISSIONS_SCHEMAS_DIR`, `GRANT_COMMAND`, `GRANT_DIRECT_FAILED`, `GRANT_WAIT_MS`, `objectType`, and the types `GrantBody`, `GrantLogger`, `GrantOptions`, `GrantTrxExtras`. `Authz` gains `extension`. `AuthzEventsOptions` gains `commandTargets`.

## Stable log code

`chassis.authz.grant_direct_failed` is one `warn` line with `{ code, target: "permissions", reason, object, relation }` and the message "direct grant failed; the cmd.permissions command carries it". `reason` is `status <n>` (also read from `UpstreamError.status`), `timeout`, `no budget`, `no tenant`, or an error name such as `OutboundUnavailable`. It never contains the token or the upstream message.

## Deviations from Plan

**1. [Rule 1 - ADR conflict] The command schema is open, not `additionalProperties: false`.** The plan's first verify `jq` expects a closed schema. chassis-core's `declarations export` refuses a closed top level, and `schemaGates` (schema-compat) treats any `additionalProperties` other than `true` as an unknown keyword at every level. `permissions` exports this command type from its contract (05-24, 05-25), so a closed schema would break its export and its schema gate. This follows 05-11's precedent. The payload is built in code from five fixed fields. Check run: `jq -e '(.required | index("version")) and (has("additionalProperties") | not)'`.

**2. [Rule 3 - Blocking] `authz()` gains `tokens` and `logger` options.** The plan named the token source and a log line, but `authz()` had no way to receive either. Both are optional, so existing callers (05-12's conformance fixtures, the rig) still compile. `trx.grant` refuses to run without `tokens`.

**3. [Rule 2] The direct body carries `onBehalfOf`** (the person's id, only when the actor is a person with a UUID id). 05-25 and 05-27's `envelope-parity` expect the direct path to name the person through 05-07's `onBehalfOf`. The token still carries only `svc:<name>`.

**4. [Rule 1 - Bug, found in CI] The failure reason read `UpstreamError` for a 503.** The outbound client throws on 502, 503 and 504, so the reason now reads the error's `status`. Fixed in 528444d.

**5. [Scope] The extra file `test/grant-stubs.ts`** holds the stub edge-auth and permissions on `node:http`, shared by both grant test files. The wait-cap tests allow the outbound client's own per-call timeout, which uses the same budget, to end the call up to about 250 ms before the wait timer.

**6. CI flake, not ours.** The first PR run (46667412335) failed in `chassis-events` `parking.test.ts` on a Docker "port is already allocated" error before chassis-authz ran. I cancelled it and continued with the merge of main.

## Pending / known limits

- 05-24 must decide where Setpiece's copy of `bodies/grants.v1.json` goes. Under `contracts/permissions/schemas/`, `schemaGates` would treat `bodies` as a ce_type folder (`file-name` gate). The D-16 parity check should compare it from a separate folder.
- The type name `permissions.grant.v1` is one-way. Harry confirms it in 05-32 (D-17).
- No host evidence in this plan.

## Checkpoints auto-resolved (D-14)

None. The plan has no checkpoint and adds no package.

## Known Stubs

None.

## Threat Flags

None new. T-05-31: `grant-foreign-result-refused` (local and Postgres). T-05-32: 2 s cap and budget cap (`grant-direct-waits-at-most-2s`, `grant-direct-budget-cap`), and the failure is swallowed (`grant-direct-failure-still-2xx`). T-05-33: the log line holds the code, target, reason and ids only, and a test asserts the token is absent.

## Self-Check: PASSED

PR #64 merged (`merged_at` 2026-12-01T14:45:16Z), and `e9103a8` is on Outer-Pale/chassis main. CI run 46669859702 passed with both grant test files listed. The worktree is removed.
