---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 20
subsystem: ci
tags: [github-actions, github-packages, reusable-workflow, lockfile, conformance]
requires: ["02-03", "02-14", "02-17", "02-19", "02-26", "02-30"]
provides:
  - ".github/workflows/services.yml (jobs install, changed, checks, contract-gates, release)"
  - ".github/workflows/lockfile.yml (resolves pnpm-lock.yaml from GitHub Packages and commits it)"
affects: ["02-24", "02-31"]
key-files:
  created:
    - .github/workflows/services.yml
    - .github/workflows/lockfile.yml
  modified: []
status: complete
actuals:
  tokens: 6000
  tasks: 1
  commits: 2
plan_head_before: 54cc3a67a7cf6b20e1ea28fd7d49f6cf4db0777a
plan_head_after: fa96e606b45c7489a110186761d0b63126fc46fb
completed: 2026-12-01
---

# Phase 2 Plan 20: Setpiece CI installs the chassis with GITHUB_TOKEN Summary

Task 1 is done and pushed: `services.yml` and `lockfile.yml` exist, pass `actionlint` 1.7.12, and fail only for the two reasons expected before Harry's steps (no D-13 grant, no chassis tag). Status is **partial**: Task 2 (the D-13 grant, `checkpoint:human-action`) is waiting on Harry, and Task 3 (green run and three red proofs) cannot start until then.

## What was built

- `services.yml` (push on any branch, pull_request; top-level `permissions: contents: read`; third-party actions pinned by SHA, same pins as `release.yml`):
  - `install` (`packages: read`, only `GITHUB_TOKEN` as `NODE_AUTH_TOKEN`): `pnpm install --frozen-lockfile`; `npm view @outer-pale/chassis-<p>@0.1.3` for all eight packages (this is the proof of the D-13 grant, because the workspace depends on only five of them); the five catalog packages are asserted in `pnpm-lock.yaml`; `turbo run build --dry-run`; a grep that fails on the old `@setpiece/permissions-contract` name in code paths; an expected-failure `pnpm install` under Node 25.
  - `changed`: lists services touched in the PR or push (all on main, on an unknown base, or when the lockfile, workspace file, `.npmrc`, vendored schema or this workflow changes).
  - `checks` (matrix): `pnpm --filter <svc> check`, `test --reporter=verbose`, `chassis declarations export` and `chassis openapi export --routes src/routes/index.ts --out ../../contracts` then `git diff --exit-code`, `cmp` of the vendored declarations schema against the installed chassis-core's, and `pnpm --filter platform-e2e test` (02-30).
  - `contract-gates` (matrix, every event): calls `Outer-Pale/chassis/.github/workflows/release.yml@v0.1.3` with `publish: false`.
  - `release` (matrix): same call with `publish: true`, `if: push && refs/heads/main`.
- `lockfile.yml`: `contents: write` and `packages: read` only; runs `pnpm install --lockfile-only` and commits only `pnpm-lock.yaml` with `ci(02): resolve workspace lockfile from GitHub Packages (OUT-195)`.

## Commits

- `7934ffc` ci(02): services workflow and lockfile resolver for the chassis packages (OUT-195)
- `fa96e60` ci(02): start the lockfile resolver by push on a branch (OUT-195)

## Verification run

- `actionlint` 1.7.12 on both files: no findings.
- `grep -n "secrets\." ` lists only `secrets.GITHUB_TOKEN` (5 lines).
- Pre-grant baseline, `lockfile` run 46577531553 on `fa96e60`, failed as expected. Error line:
  `Failed to resolve dependency tree: GET https://npm.pkg.github.com/@outer-pale%2Fchassis-testing: Forbidden - 403` (`ERR_PNPM_FETCH_403`, "Failed to resolve @outer-pale/chassis-testing@0.1.3").
  The plan's automated regex `E40[34]|40[34] (Forbidden|Not Found)` would not match this text (it reads `Forbidden - 403`, and the code is `ERR_PNPM_FETCH_403`); the failure is the 403 the plan expects.
- `services` run 46577461540 on `7934ffc` ended as "workflow file issue" with no jobs. Cause inferred, not read from an annotation (the API returned 404 for them): `Outer-Pale/chassis` has no tags (`git/matching-refs/tags` is empty), so `release.yml@v0.1.3` cannot resolve.

## Checkpoints auto-resolved (D-14)

- Tracer gate after Task 1: the end-to-end re-run cannot happen (no tag, no grant). Not resolved; it is the reason for status partial.
- Package legitimacy: no new package.

## Deviations from Plan

**1. [Rule 3 - Blocking] `packages: write` in every calling job (orchestrator note, 02-03).** The plan says only the publish job gets `packages: write`, `id-token: write` and `attestations: write`. `release.yml`'s `image` job asks for them, so a caller that grants less fails at startup even with `publish: false`. Both `contract-gates` and `release` grant all three. The acceptance line "`packages: write` appears only in that job" therefore does not hold. Job-level scope still limits it to those two jobs; the others stay at `contents: read` / `packages: read`.

**2. [Rule 3 - Blocking] `release.yml@v0.1.3` does not exist.** No tags can be created from this environment. The workflow pins `v0.1.3` as the plan says, so every `services` run fails at workflow resolution until Harry pushes the tag. Added to "Needs Harry: tags".

**3. `grep -c "release.yml@v0.1.3"` prints 2, not 1.** Two jobs call it (`contract-gates` and `release`), as the plan describes.

**4. "All eight chassis packages resolve" is checked by `npm view`, not by the lockfile.** The workspace catalog has five chassis packages (`tsconfig`, `eslint-config`, `core`, `http`, `testing`); `db`, `events` and `authz` are in no `package.json`, so they never appear in `pnpm-lock.yaml`. The install job asserts the five in the lockfile and reads all eight from the registry with the token, which also proves the grant for every package.

**5. [Rule 3 - Blocking] `workflow_dispatch` returns 404 on a feature branch.** A workflow file that is not on the default branch cannot be dispatched through the API. `lockfile.yml` also triggers on `push` (not main) when `.github/workflows/lockfile.yml` changes; the commit it makes does not retrigger it. That is how the baseline above was obtained. Once the file reaches main (plan 02-31's PR), "Run workflow" works too.

## Risks seen but not tested

- `release.yml` was written for a standalone package: its `verify` job reads `pnpm-lock.yaml` and its `check-test` job runs `pnpm check` and `pnpm test` in `working-directory`, and its contract gate globs `contracts/*/openapi.yaml`. Setpiece is a pnpm workspace with the root lockfile, and the root `package.json` has `test` (turbo) but no `check` script. With `working-directory: .` the `check-test` job will probably stop at "needs both a check and a test script". Options once the tag exists: add a root `check` script (turbo or `pnpm -r check`), or point `working-directory` at a service (then the lockfile awk and the `contracts` glob need the workspace root). This was not run, so it is unconfirmed; the first real run decides it.
- `pnpm exec chassis ...` in a service directory and `--out ../../contracts` follow the CLI usage text; they ran locally only through the 0.1.3 tarballs (02-17 and 02-19).

## Needs Harry: tags

- `Outer-Pale/chassis` tag `v0.1.3` is needed by `services.yml` (and `v0.1.0` to `v0.1.2` are on the same list from plans 02-03, 02-14 and 02-16). The commit for `v0.1.3` is `30c33b2` per 02-17 (the 0.1.3 commit); check 02-16's SUMMARY for the exact SHA before tagging. Until it exists, `services` and any run of `release.yml` fail at workflow resolution.

## Needs Harry: D-13 grant (task 2, `checkpoint:human-action`)

For each of `@outer-pale/chassis-tsconfig`, `-eslint-config`, `-core`, `-http`, `-db`, `-events`, `-authz`, `-testing`: package settings on GitHub (`https://github.com/orgs/Outer-Pale/packages`), "Manage Actions access", "Add repository", `Outer-Pale/set-piece-project`, role Read. Do not change package visibility.

Resume (Task 3): trigger `lockfile.yml` on `claude/out-195-phase-2` (push a one-line change to the file, or "Run workflow" once it is on main); it commits `pnpm-lock.yaml`; pull it; confirm the `services` run is green (needs the `v0.1.3` tag too); then push the three throwaway-branch red proofs (stale `contracts/sample/openapi.yaml`, stale `contracts/sample/declarations.json`, one changed byte in `platform/generate/schema/declarations.v1.json`) and record their run URLs here.

## Pending

- Task 2 (grant) and Task 3 (green run, three red proofs): not done. Plans after this one should treat `services` as red on the branch until the grant, the lockfile commit and the tag are in. `pnpm-lock.yaml` is still the old one with only the pnpm entry.

## Known Stubs

None.

## Self-Check: PASSED

`.github/workflows/services.yml` and `.github/workflows/lockfile.yml` exist; commits `7934ffc` and `fa96e60` are on `origin/claude/out-195-phase-2`.

## Resumed 7 Dec 2026: Task 3 done

The D-13 grant, the chassis tags and the move to chassis 0.1.11 are in, so Task 3 ran.

- Green run: `services` run 47931238578 (push) and 47931254526 (pull_request) on `68d8b30` are `success`. Jobs `install`, `changed`, `checks (sample)`, `checks (edge-auth)` and `contract-gates (sample|edge-auth)` (`verify`, `check-test`, `contract`, `image`) all passed; `release` was skipped as expected off main. The workflow now pins `release.yml@v0.1.9` and the eight packages at 0.1.11 (commits `0ae11b3`, `966f4e2`), not `v0.1.3` as Task 1 wrote.
- `pnpm-lock.yaml` is resolved from GitHub Packages by `lockfile.yml` (commits `24e0241`, `a2c8709`, `f1d52c8`, `aedd7e5`).
- Red proofs, pushed one commit at a time to the throwaway branch `claude/project-thread-1zgiq1` (never merged; the branch was reset to the phase head afterwards instead of deleted):
  1. `version` in `contracts/sample/openapi.yaml` changed (`cfa9dde`): https://github.com/Outer-Pale/set-piece-project/actions/runs/47932729823 failed at `checks (sample)` step "Committed declarations.json and openapi.yaml are what the service exports", and at the chassis gate "Gate 1, export and diff".
  2. `timeoutMs` in `contracts/sample/declarations.json` changed (`18dee0b`): https://github.com/Outer-Pale/set-piece-project/actions/runs/47932746352 failed at the same two steps.
  3. One byte of `platform/generate/schema/declarations.v1.json` changed, a space to a tab, still valid JSON (`1109479`): https://github.com/Outer-Pale/set-piece-project/actions/runs/47932780288 failed at "Vendored declarations schema equals the installed chassis-core's" in both `checks` jobs, and nowhere else.
- The risk seen in Task 1 (`release.yml` needing a root `check` script) was resolved by calling `release.yml@v0.1.9` with the service's directory (`966f4e2`).
