---
phase: 05-permissions
plan: 17
subsystem: chassis-template
tags: [template, authz, openfga, fga-cli, share, unshare, revoke, conformance, AUTHZ-01, AUTHZ-03]
requires: ["05-12", "05-14", "05-16", "05-21"]
provides:
  - "template v5 complete: the model test (fga CLI v0.9.0 in template-check, cross-tenant denial), share and unshare on the example, and the authz conformance group"
affects: [05-24, 05-26]
key-files:
  created:
    - "chassis:template/services/{{name}}/src/authz/model.test.fga.yaml.jinja"
    - "chassis:template/services/{{name}}/test/authz/base.fga"
    - "chassis:template/services/{{name}}/test/authz/fga.mod.jinja"
    - "chassis:template/services/{{name}}/test/share.test.ts.jinja"
  modified:
    - "chassis:template/services/{{name}}/src/routes/{example,index}.ts"
    - "chassis:template/services/{{name}}/test/{authz-rig,conformance.test}.ts.jinja"
    - "chassis:template/contracts/{{name}}/declarations.json.jinja"
    - "chassis:.github/workflows/template-check.yml"
    - ".planning/phases/05-permissions/HARRY-ACTIONS.md"
decisions:
  - "The fga CLI refuses `..` in an fga.mod AND in a test file's model_file (A3), so template-check copies the test, fga.mod, base.fga and the module (as <name_underscore>.fga) into one fresh directory; model_file is `fga.mod`"
  - "Unshare runs require(can_share) on the caller's tenant before authz.revoke, since no transaction may be opened before the revoke on an idempotent route; a missing or foreign id then answers 403, not 404"
  - "Share reads the row inside db.tx and checks can_share on it (404 for a missing or foreign row), then trx.change with an empty patch, one changed event, trx.grant viewer"
status: complete
commits: 2
plan_head_before: a3dd4dc
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 14000
  tasks: 3
  commits: 2
chassis_pr: "Outer-Pale/chassis#68"
chassis_merge_sha: a8f1d7956cf4377fa54e072c173147534eb5fe37
template_check_run_id: 46683122987
requirements-completed: [AUTHZ-01, AUTHZ-03]
---

# Phase 5 Plan 17: Service template v5, part 2 Summary

Template v5 is complete. template-check now runs the service's OpenFGA model test with the pinned fga CLI, including a cross-tenant denial. The example has share and unshare routes. On unshare the revoke goes to permissions before the change, so a failed revoke fails the request. The template's conformance test runs the authz group.

## Delivery

- Chassis PR #68 (Linear OUT-307) was squash-merged to main as **`a8f1d7956cf4377fa54e072c173147534eb5fe37`** at 2026-12-01T15:52:35Z. The branch commits were 50f3514 (model test, task 1) and c19adef (routes, tests and conformance, tasks 2 and 3). Main had not moved from 24f922d.
- Every check passed on the first run: `template-check` 46683122987, `ci` 46683122984 and `lint-workflows` 46683122701. I read the log through REST `gh api .../jobs/<id>/logs` (not `gh run`). It shows:
  - `/home/runner/work/_temp/fga.tar.gz: OK` (the sha256 check), `Tests 3/3 passing`, `Checks 9/9 passing`, `ListObjects 1/1 passing` and `FGA-MODEL-TEST-OK probe`
  - seven `✓ test/share.test.ts > share > ...` lines, one per behaviour bullet
  - `✓ ... authz: relations declare sensitivity`, `authz: one refusal audit per minute`, `authz: cross-tenant check makes no OpenFGA call`, `authz: person route refuses a service`; `↓ authz: service route refuses a person (skipped: no route declared callers "service" was given)`
  - `Test Files 7 passed (7)`, `Tests 45 passed | 1 skipped (46)`, and the image still reaching `healthy`
- The plan's checks:
  - Task 1 verify: the plan's command (a green template-check on the branch whose log contains `FGA-MODEL-TEST-OK`) passed. `cmp` of the template's `test/authz/base.fga` (from origin/main) against Setpiece `fga/base.fga` printed BASE-SAME.
  - `grep -c c09b7e84...a1e9 .github/workflows/template-check.yml` printed 1.
  - Task 2: the plan's regex looks for vitest's per-file summary line, but template-check uses the verbose reporter, which prints one line per test (the same thing 05-16 found). Seven per-test `✓` lines prove the same thing, and the workflow's required-name loop now includes all seven names.
  - Task 3: the PR's `merged_at` is set, and `grep -Eq "git tag template-v5 [0-9a-f]{40}"` HARRY-ACTIONS.md passed.
- Local checks before the push used a scratch copy named `probe-svc` in `.work/p5-17/` (git-ignored). It installed the 0.1.7 tarballs and used a local Postgres 16 stand-in for `@testcontainers/postgresql`, with a `uuidv7()` stub. `tsc` and `eslint` were clean, and 45 tests passed with 1 skipped. Mutation checks:
  - Removing the `can_share` check on share failed `share-needs-can-share`.
  - Swallowing the revoke failure (`.catch`) failed `unshare-revoke-fails-request` and `unshare-retry-identical`.
  - A leaking cross-tenant tuple (bob of tenant b as a viewer) made `fga model test` exit 1 (Tests 2/3, ListObjects 0/1).
- The worktree `/home/user/chassis-p5-17` and its local branch were removed. Deleting the remote branch was refused ("remote end hung up"), so `claude/05-17-template-v5-part-2` stays on origin. It is merged and Harry can delete it.
- JiT was skipped with `jit.js skip`, because the executor has no subagent tool (D-37). The PR body says so.

## What template v5 part 2 adds (05-24 and 05-26 build on it)

- `src/authz/model.test.fga.yaml`: anne owns `<u>_example:1` in tenant a, and vic is a viewer there. Bob is a member of tenant b. The test checks:
  - the owner can read, change and share
  - the viewer can read but cannot change or share
  - bob gets false on all three, and list-objects `can_read` is empty for him (the cross-tenant denial)
- `test/authz/fga.mod`: `schema: '1.2'`, contents `base.fga` and `<name_underscore>.fga`. `test/authz/base.fga` is a byte copy of Setpiece's `fga/base.fga`, and 05-22's generator check fails if a service's copy drifts.
- template-check step "The model test passes with the pinned fga CLI":
  - It downloads v0.9.0, runs `sha256sum -c` against `c09b7e84...a1e9`, and extracts only `fga`.
  - It copies the four files flat into `mktemp -d`, then runs `fga model test --tests <abs>/model.test.fga.yaml`.
  - It prints the marker only on exit 0, because the step runs under `set -e`.
- Routes:
  - `POST /v1/examples/{id}/viewers` takes body `{ user: uuid }` and returns 200 with the example.
  - `DELETE /v1/examples/{id}/viewers/{user}` returns 200 with the example.
  - Both are `callers: "person"` and `idempotent: "required"`, and both require If-Match.
  - Share runs in one `db.tx`: select, then `require(can_share)` on the row, then `trx.change(…, () => ({}))`, then publish `changed`, then `trx.grant(changed, { relation: "viewer", user: "user:<id>" })`.
  - Unshare runs `require(can_share)` with the caller's tenant, then `access().revoke(request, { aggregate: examples, id }, { relation: "viewer", user })`, then one `db.tx` with `trx.change` and publish `changed`. The new version equals the version the revoke named (n+1).
- `test/authz-rig.ts`: the stub permissions now also answers `POST /v1/revokes`. It records every body in `rig.revokes`, and `rig.revokeStatus` (default 204) makes revokes fail. A 204 removes the computed tuples from the fake.
- `test/conformance.test.ts` passes `authz: { declaration: registration.declaration, fakeOpenFga: () => rig.fake, refusedRoute, crossTenantRoute, personRoute }`, all set to `GET /v1/examples/{id}`. There is no serviceRoute, so that check is skipped by name.
- `contracts/<name>/declarations.json` gains the two routes. A fresh render matched the export byte for byte, with the chassis version aside.

## Deviations from Plan

**1. [Rule 3 - Blocking, A3] The flat staging directory, and `model_file: fga.mod`.** The plan's `fga.mod` lists `../../src/authz/model.fga`, and the test's `model_file` is `../../test/authz/fga.mod`. The CLI refuses both ("path escapes from parent"; 05-23 had already found the fga.mod case). The plan allowed for this ("copy the module next to the stand-in"). The committed files describe the staged layout, so they do not resolve in place, and a comment in each says so.

**2. Unshare's `can_share` check uses the caller's tenant.** No transaction may run before the revoke on an idempotent route (one `db.tx` per request), so the row's tenant cannot be read first. A missing or other-tenant id gets 403 (audited) instead of 404. That leaks nothing, and the revoke's own tenant-scoped read would answer 404 if the check passed.

**3. The model test adds `can_share` assertions and a list-objects denial** on top of the plan's list. These are extra checks, not a change.

**4. [Process] Tracer gate.** Chassis CI runs only on PRs. The tracer (task 1) was proven locally first, with the real fga v0.9.0 binary on the rendered files (3/3 passing) and a mutation that turned it red. CI then proved it in the same run as tasks 2 and 3, before the merge.

**5. The `share.test.ts` and conformance grep forms** are covered by vitest's verbose output and the workflow's name loop (see Delivery).

## Checkpoints auto-resolved (D-14)

None. The plan has no checkpoint. The fga CLI v0.9.0 tarball is the one the RESEARCH audit lists (sha256 `c09b7e84...a1e9`, also used by 05-18 and 05-23), and it is not a package install.

## Needs Harry: tags

- `template-v5`: `git tag template-v5 a8f1d7956cf4377fa54e072c173147534eb5fe37 && git push origin template-v5` on `Outer-Pale/chassis`. This is recorded in HARRY-ACTIONS.md ("Tags"), commit c86d275. Nothing in Phase 5 depends on the tag (D-34).

## Pending

- Host evidence: none in this plan (D-15).
- 05-24 and 05-26 copy or recopy from template v5 at a8f1d79. Each service must commit `test/authz/base.fga` equal to `fga/base.fga`, as well as its `fga/modules/<svc>.fga`, `fga/fga.mod` and `fga/model.json`.
- The remote branch `claude/05-17-template-v5-part-2` is still on origin. It is merged.

## Known Stubs

None.

## Threat Flags

None beyond the register:
- T-05-41: the CLI is sha256-pinned, runs from a clean directory, and the paths are explicit.
- T-05-42: both routes require `can_share` (`share-needs-can-share`, plus the mutation check).
- T-05-43: the cross-tenant denial is in the model test, and a leaking tuple turns it red.

## Self-Check: PASSED

- PR #68 merged (`merged_at` 2026-12-01T15:52:35Z), and `a8f1d79` is the squash commit on chassis main.
- template-check 46683122987 succeeded with the marker, the seven share tests and the authz conformance lines.
- HARRY-ACTIONS.md has the template-v5 line with a 40-character SHA (c86d275, pushed).
