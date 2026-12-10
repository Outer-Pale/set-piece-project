---
phase: 05-permissions
plan: 10
subsystem: chassis-authz
tags: [authz, openfga, fail-closed, RES-04, AUTHZ-01]
requires: ["05-02", "05-03", "05-07", "05-08"]
provides:
  - "authz({ service, outbound, settings, key, relations, model, serviceDir?, modelSource? }) -> { can, allowed, which, markWrite, declaration }"
  - "AuthzSettings (authz.url, authz.storeId, authz.modelId) and OPENFGA_KEY_SECRET"
affects: [05-11, 05-13, 05-14, 05-16, 05-12]
status: complete
completed: 2026-12-01
key-files:
  created:
    - chassis:packages/chassis-authz/src/{authz,settings,openfga-http,check,model-module}.ts
    - chassis:packages/chassis-authz/test/{check,lists,rig}.test.ts (rig.ts is the shared helper)
    - chassis:packages/chassis-authz/tsconfig.test.json
    - chassis:.changeset/05-10-authz-checks.md
  modified:
    - chassis:packages/chassis-authz/{package.json,tsconfig.json,src/index.ts,etc/chassis-authz.api.md}
    - chassis:pnpm-lock.yaml
key-decisions:
  - "No @openfga/sdk: plain HTTP over outbound.request('openfga', ...), every answer TypeBox-checked (D-09, RESEARCH OQ-1)"
  - "Problem code for every check that cannot be made: authz-unavailable, 503, retryable true (any non-200, network error, open breaker, bad body). A spent budget is deadline-exceeded 504"
  - "The service passes the OpenFGA key as a string (read from OPENFGA_KEY_SECRET = openfga-key); chassis-core does not export readSecret"
actuals:
  tasks: 3
  commits: 2
---

# Phase 5 Plan 10: chassis-authz, part 1 Summary

`@outer-pale/chassis-authz` now has real code: `can`, `allowed` and `which` over OpenFGA's HTTP API through the outbound client, subject from the token only, tenant compared first, and fail closed on anything that is not a valid answer.

## Result

- Chassis PR #60 (Outer-Pale/chassis; Linear OUT-300), squash-merged as `ca283e2c95c36868a7959c209030fb0c4dd2b0d5`. PR CI run 46661759457 (`ci`): success, on the branch after merging main at b0d12a4 (05-05). Main then moved to b32502d (05-09, #61) before the merge; the squash applied cleanly. Post-merge `ci` 46663014888 and `publish` 46663014889 were still queued when I finished; I did not read their result.
- Tests: 19 local cases, all green (`pnpm --filter @outer-pale/chassis-authz test`): 14 in `check.test.ts` (tracer, subject, cross-tenant, consistency-sensitive, consistency-after-write, memo, fail-closed-503, fail-closed-shape, fail-closed-breaker, undeclared-relation-startup, undeclared-relation-call, message-subject, no-caller, write) and 5 in `lists.test.ts` (allowed-one-batch, allowed-chunks-of-50, allowed-cross-tenant-filtered, which-one-call, lists-fail-closed). `pnpm check` (publint, attw, api-extractor) green with the API report refreshed. No `ERR_PNPM_TASK_CYCLE`; `@openfga/sdk` is not a dependency.
- Verify commands in the plan use `pnpm -C ../chassis`; I ran the same commands inside the worktree `/home/user/chassis-p5-10` (now removed). CI and the merge were read and done through `gh api`. JiT skipped (D-37); the PR body says phase-level JiT runs in 05-33.

## `authz()` as merged (05-11, 05-13, 05-14, 05-16 read this)

```ts
authz({
  service: string,
  outbound: Outbound,            // must have an "openfga" target
  settings: { url, storeId, modelId },   // AuthzSettingsType
  key: string,                   // preshared key; service reads /run/secrets/chassis/openfga-key
  relations: { type, relation, sensitive }[],
  model: string,                 // declared path, e.g. "src/authz/model.fga"
  serviceDir?: string,           // base for `model`; default process.cwd()
  modelSource?: string,          // module text, replaces reading the file
}): Authz
Authz = {
  can(ctx: object, relation, { type, id, tenant }): Promise<boolean>,
  allowed(ctx, relation, ObjectRef[]): Promise<Map<id, boolean>>,   // keyed by object id
  which(ctx, relation, type): Promise<string[]>,                    // ids, type prefix stripped
  markWrite(ctx): void,          // grant/revoke call this; later checks use HIGHER_CONSISTENCY, memo cleared
  declaration: AuthzInput,       // { calls: ["permissions"], model, relations } for defineService({ authz })
}
```

- `ctx` is the Fastify request (or a message context). Subject: `user:<caller.sub>`; in a message context `user:<ce_authid>` for `app_user`, deny with no call otherwise. Tenant from `ctx.caller.tenant`. Time left: `request[Symbol.for("chassis.deadline")]`, else `request.budgetMs`, capped at 3 s.
- `can` throws a plain Error for a `(type, relation)` not in `relations`. A relation or object that does not fit OpenFGA's limits, or contains whitespace, `#` or `@`, is denied.
- Start-up: the module's `define` lines must equal `relations` (type#relation) exactly, or `authz()` throws listing each. Types are read from `type X` and `extend type X` lines.
- Not done here, by plan: the refusal audit (05-11), `PERMISSIONS_SCHEMAS_DIR` and the events-options fragment (`commandTargets.permissions`, audit type) which 05-11 and 05-13 add to what `authz()` returns, `trx.grant` (05-13), the revoke and the write entry point (05-14). `openFgaHttp(...).write` exists internally (not exported from the package index) for those plans.

## Notes for later plans

- 05-16 (template v5): `authz()` reads the `.fga` file at start-up from `serviceDir`/`model`. The distroless image must carry that file (copy `src/authz/model.fga` into the image) or the service passes `modelSource`. A missing file stops start-up.
- 05-11: the denial paths that make no call (other tenant, service actor in a message, no caller) return `false` and are where the refusal audit hooks in.
- Problem code `authz-unavailable` is new; no published code list exists in the chassis, so nothing else was updated.

## Checkpoints auto-resolved (D-14)

None. No new third-party package was added (typebox and vitest are already in the catalog).

## Pending

- Chassis-authz package grant for Setpiece (part of D-13): `@outer-pale/chassis-authz` is a package that Setpiece CI will install for the first time in 05-16 and later. When Harry gives this repository Actions read access to chassis packages (D-13), the grant must cover `chassis-authz` as well as the eight earlier packages. Nothing else needs Harry for this plan.
- The `publish` run on main for ca283e2 (46663014889): chassis-authz's package.json version is unchanged (0.1.6, set when the placeholder was published), so the real code is published only at the 0.1.7 release (05-15). If publish reports "version already exists" for this package, that is expected until then.

## Deviations from Plan

None in behaviour. Small points: `typebox` and the four chassis packages are dependencies as the plan says, but `chassis-db` and `chassis-events` are imported only for `MESSAGE_CONTEXT` (events); `chassis-db` is unused until 05-13. The commit trailer uses the harness's attribution line (Sonnet 5.5), not the brief's Opus line.

## Known Stubs

None.

## Threat Flags

None. T-05-23 (outage becoming an allow) is covered by `fail-closed-503`, `fail-closed-shape` and `fail-closed-breaker`; T-05-24 (spoofed subject) by `subject` and `message-subject`; T-05-25 (cross-tenant) by `cross-tenant` and `allowed-cross-tenant-filtered`.

## Self-Check: PASSED

Merge commit `ca283e2` is on Outer-Pale/chassis main (PR 60 merged); the chassis worktree and branch were removed after the merge.
