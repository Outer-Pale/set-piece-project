---
phase: 05-permissions
plan: 25
subsystem: services
tags: [permissions, authz, versioned-store, openfga, AUTHZ-04, AUTHZ-02, AUTHZ-03]
requires: ["05-24", "05-14", "05-13", "05-07"]
provides:
  - "POST /v1/grants and POST /v1/revokes in permissions: service callers only, idempotent none, acceptsOnBehalfOf, bodies from chassis-authz bodies/*.json, 204 on success"
  - "ownsType(index, caller, object): exact ownedTypes lookup by the token's svc:<name>"
  - "storeRelationship: version-guarded upsert on relationship_version plus, only when it changed a row, trx.create/trx.change of the relationship aggregate and one granted/revoked event"
  - "applyStored: after commit, reads the stored (version, op) and applies that op through @outer-pale/chassis-authz/write; failure is a 503 retryable Problem"
  - "readStored, versionUpsert, relationshipId (UUID v5 of object|relation|subject) for 05-27's cmd.permissions subscriber"
affects: [05-26, 05-27, 05-28, 05-29]
tech-stack:
  added: []
  patterns:
    - "module-level setters (usePlatformIndex, useApply) next to db(): routes are declared before start-up and look their dependencies up per request"
key-files:
  created:
    - services/permissions/src/store.ts
    - services/permissions/src/apply.ts
    - services/permissions/src/ownership.ts
    - services/permissions/src/routes/grants.ts
    - services/permissions/src/routes/revokes.ts
    - services/permissions/test/routes.test.ts
    - services/permissions/test/store.test.ts
    - services/permissions/test/apply.test.ts
    - services/permissions/test/ownership.test.ts
  modified:
    - services/permissions/src/routes/index.ts
    - services/permissions/src/main.ts
    - contracts/permissions/declarations.json
    - contracts/permissions/openapi.yaml
decisions:
  - "Both routes answer 204 whether the write stored a newer version or was already as new or newer; the stored op is applied in both cases, so a retry after a failed apply converges"
  - "The relationship aggregate id is UUID v5 of `object|relation|subject` in the fixed namespace 0b6f2f0e-6c1d-4b8e-9a51-3c7e5d2a9f40 (permanent)"
  - "applyStored passes a 503 or 504 Problem from writeRelationship through and turns anything else into 503 authz-unavailable, retryable"
  - "permissions refuses to start without the platform index: with no index every write would be refused"
status: complete
completed: 2026-12-01
commits: 7
plan_head_before: a7aa1c283798d89405850c434e9f91b45b3e2fbe
plan_head_after: 79e1243dae3460d1ae27d2046639b2e1ca9176c5
actuals:
  tokens: 11000
  tasks: 3
  commits: 4
requirements-completed: []
---

# Phase 5 Plan 25: permissions' write path Summary

permissions now has its write path. `POST /v1/grants` and `POST /v1/revokes` take service tokens only. A write on a type the caller does not own gets 403 and stores nothing. Otherwise one transaction runs the version-guarded upsert, and only when that changed a row does it bump the relationship aggregate and publish one event. After commit, permissions reads back the stored op and applies that op (not the request's) to OpenFGA. All 13 permissions tests pass locally against a real Postgres (PG16 stand-in, see below). The `services` workflow still cannot start, which is the known wait on the tags and Harry's D-13 grant.

## Commits (branch claude/out-198-phase-5, pushed)

- `c26a11c` feat(05): permissions' direct grant: ownership, versioned store, apply after commit (Task 1, tracer)
- `abe9b62` test(05): permissions' ownership, version, revoke, apply and onBehalfOf cases (Task 2, RED: both revoke cases failed with 404)
- `b1b38d9` feat(05): permissions' POST /v1/revokes on the same versioned store (Task 2, GREEN)
- `79e1243` feat(05): permissions grants and revokes (Task 3, contract)

`commits: 7` in the frontmatter is `git rev-list --count a7aa1c2..HEAD`. It includes three 05-26 commits (`4fa7ef9`, `ea48bae`, `02b7d87`), because both plans share one branch and ran at the same time. This plan's own commits are the four above (`actuals.commits: 4`).

## Route shapes as built

| | `POST /v1/grants` | `POST /v1/revokes` |
|---|---|---|
| auth / callers | `internal`, `callers: "service"` (a person's token gets 403 from chassis-http) | same |
| idempotent | `none` (allowed only in `permissions`) | same |
| acceptsOnBehalfOf | true: chassis-http moves `onBehalfOf` to `ON_BEHALF_OF`, and the event's actor becomes the person with `ce_authclaims {"via":"<caller>"}` | same |
| body | chassis-authz `schemas/bodies/grants.v1.json`, used as shipped except `$schema` | `bodies/revokes.v1.json` (closed; `key` required, version ≥ 2) |
| 204 | stored, or already as new or newer (the stored op is applied either way) | same |
| 403 `forbidden` | the object's type is not in `platform/index.json` `ownedTypes[<caller>]`; nothing stored | same |
| 503 `authz-unavailable`, `retryable: true` | the apply after commit failed (the version is stored; a retry applies again) | same |
| 504 | the request's time ran out during the apply | same |

`subject` in the store is the body's `user`. The body's `key` and `actor` are validated but not stored. A repeated revoke is identical because of its version, and the event's actor comes from the token or from `onBehalfOf`.

## Store and apply (D-21)

- `versionUpsert`: `insert into relationship_version (... tenant_id = current_setting('chassis.tenant_id') ...) on conflict (tenant_id, object, relation, subject) do update set version = excluded.version, op = excluded.op where relationship_version.version < excluded.version returning version`. RLS applies because the tenant comes from the transaction.
- If no row comes back, nothing is newer: it returns `{ changed: false }`, with no aggregate change and no event.
- If a row comes back, the aggregate is `trx.create`d (first time) or `trx.change`d with no columns (a version bump), and one `trx.publish` of `permissions.relationship.granted.v1` / `.revoked.v1` is made with `{object, relation, subject, version}`. `version` is the relationship's version; `ce_aggregateversion` is the aggregate's.
- A 23505 from two first writes racing on the aggregate insert retries the whole transaction once.
- `applyStored` runs after `db.tx` has returned. It reads `(version, op)` in its own short transaction and calls `writeRelationship`: a grant writes with `on_duplicate: "ignore"`, a revoke deletes with `on_missing: "ignore"`. OpenFGA is never called inside a transaction (the prohibition holds).
- No advisory lock, lock pool or pg_locks check (D-27: those are blocked plans 05-34 to 05-37).

## main.ts wiring

- `started.platformIndex()` goes to `usePlatformIndex`. Start-up stops if the index is missing.
- `createOutbound` has one `openfga` target (`authz.url`, `outbound` settings, breaker report logged).
- The key is read from `/run/secrets/chassis/openfga-key`, which the generator already mounts for permissions (05-22).
- `useApply({ readStored, openfga: { outbound, settings: authz, key } })`.

## Checks run

- `tsc --noEmit -p tsconfig.json` and `eslint .` in services/permissions: clean after each task. Run from `node_modules/.bin`: the plan's `pnpm --filter permissions exec` triggers pnpm's install check, which needs the registry token (401). This is the same as 04-36.
- Task 2 verify (local): `vitest run test/ownership.test.ts test/apply.test.ts` gave 2 files and 3 tests passed. `vitest run test/store.test.ts -t store-upsert-guard-sql` gave 1 passed and 2 skipped. The skipped Postgres suite's `beforeAll` did not run.
- **The Postgres cases, run locally** with a scratch vitest config in `.work/p5-25/` (not committed). It aliases `@outer-pale/chassis-testing` to the real package, with only `startTestPostgres` replaced by a local Postgres 16 cluster. Roles, database and default privileges match the real helper exactly, plus a PG16 `uuidv7()` stand-in, because 0002_events uses Postgres 18's built-in. The run printed `Tests 13 passed (13)`. That covers every named case: the tracer, routes-foreign-type-403, routes-person-token-403, routes-revoke-repeat-identical, routes-on-behalf-of-actor, store-older-version-noop, store-newer-version-applies, store-upsert-guard-sql, apply-uses-stored-op, apply-failure-503 and ownership-exact, plus the migrations and schemas gates.
- RED: before revokes.ts was registered, `routes-person-token-403` and `routes-revoke-repeat-identical` failed (404 on /v1/revokes). The other 11 passed.
- Mutation: with the `where relationship_version.version < excluded.version` clause removed, both `store-upsert-guard-sql` and `store-older-version-noop` failed. The file was then restored.
- Task 3: `node platform/generate/main.ts --check` printed `Generated files are current (15).` The plan's `jq -e` printed `true`. `grep -c "/v1/grants" kong/kong.yaml` printed `0`. Both routes export `"public": false`. No generated platform file changed, and none was run or committed (the 05-25/05-26 rule).
- Tracer feedback gate: the tracer's Postgres verify was re-run locally and passed before expansion.

## CI (read through REST `actions/runs?head_sha=`, not `gh run`)

On HEAD `79e1243`:

- **services: pending on the D-13 grant (run 46689735768).** It failed at workflow resolution with 0 jobs. That is the known start-up failure (the `release.yml@v0.1.3` tag is missing), and it was the same on `c26a11c` (run 46689562823, 0 jobs). The plan's second verify command cannot reach its install-step branch, because no job exists to fail at that step. Once the tags and D-13 exist, the permissions job's `Test` step must list routes.test.ts, store.test.ts, apply.test.ts and ownership.test.ts as passing.
- Success: `generate` 46689735429, `compose` 46689735343, `kong` 46689735562, `fga` 46689735256, `realm` 46689735392, `repo-checks` 46689735412, `chain` 46689735681, `edge-check-lint` 46689735421, `data-check-lint` 46689735550 and `slot-recovery-lint` 46689735771.

## Deviations from Plan

**1. [Rule 3] `src/main.ts` changed** (not in the plan's file list, but inside services/permissions). Without it the routes have no platform index and no OpenFGA writer. It adds the index check, the `openfga` outbound target and the key read.

**2. [Rule 3] Local tools run from `node_modules/.bin`**, not `pnpm --filter permissions exec`, because pnpm's pre-run install needs the registry token. The commands are the same.

**3. Body schema `$schema` removed at load.** Fastify's validator would treat the 2020-12 `$schema` URI as a reference. Everything else is chassis-authz's file as shipped, so the two cannot drift, and `authz-contract-check.mjs` still compares Setpiece's copy byte for byte.

**4. Test file split for TDD.** Task 1's commit carried only the tracer case. Task 2's RED commit added the rest, and the ownership, apply and store cases passed at RED because their code landed with the tracer, as the plan orders it. Only the revoke cases were truly red.

## Checkpoints auto-resolved (D-14)

- Tracer feedback gate after Task 1: automated verify, re-run locally, passed. There were no other checkpoints and no packages were added.

## Pending

- `services` evidence for permissions (`check`, the 13 tests in the CI log, the export diff, `AUTHZ-CONTRACT-OK`) waits on the chassis tags and Harry's D-13 grant (HARRY-ACTIONS.md). The Postgres cases have only run locally, against PG16 with a `uuidv7()` stand-in, not Postgres 18.
- Conformance for permissions is still absent. `conformance()` needs a read route that answers 200 with an ETag, and permissions has only the two POST routes, so it cannot run the tenancy probes as written. Whoever adds it needs a read route or a chassis option for write-only services. Recorded, not added here.
- 05-26 owns the generated platform files. Nothing changes for these routes: they are service-only and not public, and `--check` was current.
- 05-27 reuses `storeRelationship`, `applyStored` and `ownsType` for `cmd.permissions`. A refusal there must use chassis-events' final-refusal marker. The 05-11 known gap (the retry timer and redrive not honouring it) still applies.

## Known Stubs

None. `src/subscriptions.ts` is still empty, which is intended: the subscriber is 05-27.

## Threat Flags

None beyond the register:
- T-05-64: `routes-foreign-type-403`.
- T-05-65: `store-older-version-noop` and `store-upsert-guard-sql`, both mutation-proven.
- T-05-66: `routes-person-token-403`; the routes are not in kong.yaml.
- T-05-67: the apply happens after `db.tx` returns.

## Self-Check: PASSED
