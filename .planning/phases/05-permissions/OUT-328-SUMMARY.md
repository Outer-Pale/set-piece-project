---
phase: 05-permissions
plan: OUT-328
subsystem: chassis-authz
tags: [bugfix, chassis-authz, release, 0.1.8, OUT-328]
requires: ["05-13", "05-14", "05-15", "05-28"]
provides:
  - "@outer-pale/chassis-*@0.1.8 on GitHub Packages: the direct grant and authz.revoke send the service token in x-chassis-internal-token"
  - "Setpiece on chassis 0.1.8 (catalog, services.yml checks, re-exported chassisVersion)"
affects: ["05-29", "05-31", "05-33", "05-35"]
key-files:
  modified:
    - "chassis:packages/chassis-authz/src/grant.ts"
    - "chassis:packages/chassis-authz/src/revoke.ts"
    - "chassis:packages/chassis-authz/test/grant-stubs.ts"
    - "chassis:packages/chassis-authz/test/{grant,grant-direct,revoke-precheck}.test.ts"
    - "chassis:packages/*/package.json and CHANGELOG.md (0.1.8)"
    - pnpm-workspace.yaml
    - .github/workflows/services.yml
    - contracts/{sample,sample-sink,permissions,edge-auth}/declarations.json
    - .planning/phases/05-permissions/HARRY-ACTIONS.md
decisions:
  - "chassis-authz imports INTERNAL_TOKEN_HEADER from chassis-http (already a dependency) rather than repeating the string"
  - "Patch release 0.1.8 (D-35: 0.1.x); the blocked release plan 05-35 becomes 0.1.9 if AUTHZ-05 goes ahead"
status: complete
completed: 2026-12-01
actuals:
  tasks: 6
  commits: 2
---

# OUT-328: chassis-authz sends the service token in the chassis header Summary

chassis-authz 0.1.7 put sample's service token in `authorization: Bearer` when it called permissions, and chassis-http on permissions reads only `x-chassis-internal-token`, so every direct grant and every revoke was refused with 401. Chassis 0.1.8 sends the chassis header, is published, and Setpiece is on it. Locally, the creator-owns flow now gets 204 from permissions where 05-28 saw 401.

## What was wrong

- `packages/chassis-authz/src/grant.ts:117` (direct grant, `POST /v1/grants`) and `src/revoke.ts:200` (`authz.revoke`, `POST /v1/revokes`) sent `authorization: Bearer <token>`.
- chassis-http's `internalTokenHook` reads only `INTERNAL_TOKEN_HEADER` = `x-chassis-internal-token` (`packages/chassis-http/src/auth/verify.ts:18`).
- The tests did not catch it: the stub permissions in `test/grant-stubs.ts` accepted any header, and three tests asserted the Bearer header.
- The OpenFGA call in `openfga-http.ts` uses Bearer with the preshared key, which is OpenFGA's own auth. It is unchanged.

## The failing check (written first)

- `test/grant-stubs.ts`: the stub permissions now answers 401 `unauthorized` unless `x-chassis-internal-token` carries the token and no `authorization` header is sent. That is what chassis-http does in front of permissions.
- The header assertions in `grant.test.ts`, `grant-direct.test.ts` and `revoke-precheck.test.ts` now expect the chassis header and no `authorization`.
- Red on the old code: `vitest run test/grant-direct.test.ts test/revoke-precheck.test.ts` gave `Tests 6 failed | 17 passed (23)` (grant-direct, grant-direct-failure-still-2xx, grant-direct-waits-at-most-2s, grant-direct-budget-cap, revoke-sends-n-plus-1, revoke-503-and-403-local).

## The fix

- Both calls send `{ [INTERNAL_TOKEN_HEADER]: token, ... }`, with the constant imported from `@outer-pale/chassis-http`. chassis-authz already depended on it, and revoke.ts already imported from it. Nothing else changed.
- Green locally: every container-free file passed (`Tests 58 passed | 21 skipped`; the four Docker files cannot start without a container runtime here). `api-extractor` passed with no API report change.
- Patch changeset `.changeset/out-328-authz-token-header.md` for chassis-authz.

## Chassis PRs and runs (read through REST, not `gh run`)

| Step | Ref | Result |
|------|-----|--------|
| Fix PR #69, branch `claude/out-328-authz-token-header` | ci run 46704820441 | success. chassis-authz `Tests 79 passed (79)`, including `revoke.test.ts (10 tests)` and `grant.test.ts (4 tests)` on Postgres in Docker |
| Fix squash merge | `a5e5a1a6752a4ed9f274707e7ef1e45c4337ae66` | publish run 46706388913 skipped 0.1.7 (already published), as expected |
| Release PR #70, branch `claude/out-328-release-0.1.8` | ci run 46706510859 | success |
| Release squash merge | `17549568d9ffa9119a9beb463033c968d529c1b7` | publish run 46707708721 success |

- Release check, as in 05-15: there was one pending changeset, a patch (no minor or major). `changeset version` moved all eight packages to 0.1.8, and chassis-http's optional chassis-db peer range moved to `>=0.1.8 <0.2.0`. `pnpm install --frozen-lockfile` and `pnpm -r build` passed, and `chassisVersion` printed `0.1.8`.
- verify-published job of run 46707708721:

```
published-check @outer-pale/chassis-authz@0.1.8 ok
published-check @outer-pale/chassis-core@0.1.8 ok
published-check @outer-pale/chassis-db@0.1.8 ok
published-check @outer-pale/chassis-eslint-config@0.1.8 ok
published-check @outer-pale/chassis-events@0.1.8 ok
published-check @outer-pale/chassis-http@0.1.8 ok
published-check @outer-pale/chassis-testing@0.1.8 ok
published-check @outer-pale/chassis-tsconfig@0.1.8 ok
```

- JiT was skipped on both PRs with `jit.js skip`, because this executor has no subagent tool, and both PR bodies say so. Phase-level JiT runs in 05-33.
- I removed the local worktrees and branches. The remote branches remain, because deleting them is refused by the proxy, as in 05-15.

## Setpiece (branch claude/out-198-phase-5)

- `982b835` chore(05): move Setpiece to chassis 0.1.8 for the service token header fix (OUT-198)
  - `pnpm-workspace.yaml` catalog: all eight chassis packages at 0.1.8.
  - `.github/workflows/services.yml`: the registry check and the lockfile check name 0.1.8.
  - `contracts/{sample,sample-sink,permissions,edge-auth}/declarations.json`: `chassisVersion` 0.1.8, from `chassis declarations export` on the installed 0.1.8. `openapi export` changed nothing.
  - `authz.yml` names no chassis version, so it is unchanged.
- The SUMMARY commit follows this file (HARRY-ACTIONS.md and this SUMMARY).
- The dev tarballs are in `.work/chassis-tarballs-018/`, packed from chassis main 1754956 and not committed. `dist/grant.js` imports `INTERNAL_TOKEN_HEADER`. Pnpmfiles: `.work/chassis-local-018.pnpmfile.cjs` (plain) and `.work/out-328/pnpmfile.cjs` (with 05-26's local `@testcontainers/postgresql` stand-in).

### Local checks on 0.1.8 (not CI evidence)

- Install: `pnpm install --no-lockfile --filter sample --filter permissions --filter sample-sink --filter edge-auth --config.pnpmfile=.work/out-328/pnpmfile.cjs`. Tools ran from `node_modules/.bin` with `npm_config_verify_deps_before_run=false`.
- `node platform/generate/main.ts --check` printed `Generated files are current (15).` `node scripts/authz-contract-check.mjs` printed `AUTHZ-CONTRACT-OK`.
- The vendored `declarations.v1.json` equals the installed 0.1.8 chassis-core's for all four services (`cmp`).
- sample: `tsc` and `eslint` were clean. `vitest run` gave `Test Files 10 passed (10)` and `Tests 65 passed | 1 skipped (66)`, the same as 05-26.
- permissions: `tsc` and `eslint` were clean. `vitest run` gave `Test Files 1 failed | 7 passed (8)` and `Tests 15 passed | 5 skipped (20)`, the same as 05-27's baseline. The failed file is `subscriber.test.ts`, whose `startTestKafka()` needs `testcontainers` and Docker (known, deferred-items.md).
- sample-sink: 5 files and 32 tests passed. edge-auth: 7 files passed and 1 skipped, with 59 tests passed and 6 skipped.

### 05-28's harness, creator-owns (local)

I ran `.work/out-328/creator-owns-smoke.ts`, which is not committed. It uses 05-28's `startStack()` from `platform/e2e/authz/harness.ts` on 05-28's local Postgres 16 (`.work/p5-28/pg`), with chassis-testing's fake OpenFGA forwarded to 127.0.0.1:18080 and a temporary `generated/fga.env`, which I removed afterwards. There was no Kafka. Output (`.work/out-328/smoke.out`):

- `create 201`
- permissions: `POST /v1/grants`, then `request completed` with `"statusCode":204`. 05-28 saw 401 at this step.
- `sample grant_direct_failed lines: 0`. 05-28 logged `reason: "status 401"`.
- The fake OpenFGA received the write `{"user":"user:<anne>","relation":"owner","object":"sample_example:<id>"}`.
- Anne's read with the fake as is: 403. The fake answers checks from direct tuples only and has no model, so `owner` does not imply `can_read`.
- After I expanded the written owner tuple as sample's model does (`can_read: owner or viewer`; the same as `test/authz-rig.ts`'s COMPUTED), anne read 200 and bob read 403.

So the direct grant path is proven locally from sample through permissions to an OpenFGA write. `creator-owns` against a real OpenFGA is still the CI `authz` job's to prove.

## Pending

- **Tag `v0.1.8`** on `17549568d9ffa9119a9beb463033c968d529c1b7`. It is listed for Harry in HARRY-ACTIONS.md under Tags. I did not create a tag.
- **CI proofs** in Setpiece `services` and `authz` (creator-owns, lost grant, cross-tenant, refusal audit, and 05-29's revoke clauses) still wait for Harry's D-13 grant and a registry-resolved lockfile, as before.
- **The template still uses 0.1.7.** `template-check.yml`, `pages.yml` and `template/contracts/{{name}}/declarations.json.jinja` still name 0.1.7. Also, the template's `test/authz-rig.ts.jinja` stub permissions accepts any header, so a template-generated service's tests would not catch this bug. Not changed here: the brief limited the chassis change to the fix and the release. A later template change should move the template to 0.1.8 and make its stub require the header. Setpiece's `services/sample/test/authz-rig.ts` has the same lenient stub.
- **Release numbering:** the blocked release plan 05-35 becomes 0.1.9 if AUTHZ-05 goes ahead.

## Checkpoints auto-resolved (D-14)

None.

## Deviations

- The release ran as a second PR off the fix's merge, the same way as 05-15. The publish run on the fix's merge (46706388913) only re-verified 0.1.7.
- I read run state and logs through REST (`actions/runs`, `runs/<id>/jobs`, `jobs/<id>/logs`), not `gh run`.

## Self-Check: PASSED

- Chassis main has a5e5a1a (fix) and 1754956 (release). Publish run 46707708721 shows eight `0.1.8 ok` lines.
- Setpiece commit 982b835 is on `claude/out-198-phase-5`. The `v0.1.8` line with the 40-character SHA is in HARRY-ACTIONS.md.
