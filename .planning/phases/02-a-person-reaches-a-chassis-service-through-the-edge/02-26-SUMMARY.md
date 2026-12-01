---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 26
subsystem: chassis
tags: [changesets, github-packages, attestation, provenance, renovate, scorecard]
requires: ["02-01"]
provides:
  - "All eight @outer-pale/chassis-* packages published to GitHub Packages at 0.1.0"
  - "chassis:.changeset/config.json, one fixed group of the eight packages"
  - "chassis:.github/workflows/publish.yml with a build attestation per tarball and a verify-published job"
  - "chassis:default.json, the Renovate preset Setpiece extends"
affects: [02-20, 02-03]
tech-stack:
  added: ["@changesets/cli 3.1.0", "actions/attest-build-provenance v4.2.2"]
  patterns: [pack once then attest then publish that file, registry read inside CI]
key-files:
  created:
    - "chassis:packages/chassis-{http,db,events,authz,testing}/"
    - "chassis:.changeset/config.json"
    - "chassis:.changeset/README.md"
    - "chassis:.github/workflows/publish.yml"
    - "chassis:.github/workflows/scorecard.yml"
    - "chassis:default.json"
    - "chassis:vitest.config.ts"
  modified:
    - "chassis:.github/workflows/ci.yml"
    - "chassis:packages/chassis-{tsconfig,eslint-config,core}/package.json"
    - "chassis:packages/chassis-core/src/index.ts"
    - "chassis:pnpm-workspace.yaml"
    - "chassis:pnpm-lock.yaml"
decisions:
  - "Versions are bumped in the release PR with changeset version; publish.yml runs on every push to main and publishes any version missing from the registry"
  - "Provenance is the GitHub build attestation over the exact tarball that is then published (GitHub Packages has no npm --provenance)"
status: complete
metrics:
  tasks: 2
  completed: 2026-12-01
plan_head_before: a16dd96ff3e56c911fe34aaa3f173ad6d0d79184
plan_head_after: 61cf45cd7e111e3fde88e98225104c025bec1b4f
actuals:
  tokens: 15000
  tasks: 2
  commits: 2
---

# Phase 2 Plan 26: The other seven chassis packages, published at 0.1.0 with provenance Summary

All eight `@outer-pale/chassis-*` packages are on GitHub Packages at 0.1.0 from one fixed changesets group. Each tarball was attested and then published as the same file, and CI read the registry back and confirmed every package (REQ-2.1, REQ-2.9 attesting half, REQ-2.12 chassis side).

## Chassis delivery (Outer-Pale/chassis)

- Branch `claude/02-26-publish-0-1-0`, PR #3, squash-merged as `61cf45cd7e111e3fde88e98225104c025bec1b4f` after the `ci` run on head `9c92c5a` succeeded.
- Branch commits (the `actuals.commits` count): `1446ed0` (Task 1, tracer: fixed group, publish workflow, vitest config) and `9c92c5a` (Task 2: five packages, Scorecard, preset, 0.1.0 bump, star-export CI step).
- Publish run [46563877027](https://github.com/Outer-Pale/chassis/actions/runs/46563877027) on `main`: conclusion `success`, with both jobs (`publish`, `verify-published`) green.

## Evidence (publish run log, `verify-published` job)

`published-check <pkg>@0.1.0 ok` appeared once for each of the eight packages (saved in `.work/published.txt`, not committed):

```
published-check @outer-pale/chassis-authz@0.1.0 ok
published-check @outer-pale/chassis-core@0.1.0 ok
published-check @outer-pale/chassis-db@0.1.0 ok
published-check @outer-pale/chassis-eslint-config@0.1.0 ok
published-check @outer-pale/chassis-events@0.1.0 ok
published-check @outer-pale/chassis-http@0.1.0 ok
published-check @outer-pale/chassis-testing@0.1.0 ok
published-check @outer-pale/chassis-tsconfig@0.1.0 ok
```

Each line is printed only after `npm view`, a passing `gh attestation verify` of the registry tarball, and a failing `gh attestation verify` of the same tarball with one byte appended. The log shows `Attestation created for 8 subjects` in the `publish` job, then eight `HTTP 404` errors from the one-byte-changed tarballs (the expected failures: no attestation exists for the changed digest).

Local checks before the PR: `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm check` (publint, attw, API Extractor on all eight; five new API reports committed), `pnpm test` (16 passed), root `vitest run` (16 passed), `jq -e '.fixed[0] | length == 8' .changeset/config.json` printed `true`, `pnpm pack` of `chassis-http` listed only `dist/` and `package.json` with `workspace:*` rewritten to `0.1.0`. Plan verify commands, run after the publish: `gh run list ... --workflow publish.yml --branch main` printed `success`, and the grep of the log found 8 unique lines.

## Checkpoints auto-resolved (D-14)

- Tracer gate after Task 1 (`type="tracer"`, auto mode): the `<verify>` (`jq` on the fixed group) re-run green, the workflow YAML parsed, and the root vitest config ran, before Task 2 began. The end-to-end proof of the slice is the publish run above.
- Package legitimacy: `npm view @changesets/cli` returned `changesets/changesets` 3.1.0, the entry plan 02-01 cleared. Install passed under `strictDepBuilds` with empty `allowBuilds` ("Lockfile passes supply-chain policies").
- `jit:run`: triage said run; skipped by decision (release scaffolding whose checks are the CI jobs and the verify-published job); recorded in the PR body.

## Deviations from Plan

**1. [Rule 1 - Bug] Publish by tarball, not `changeset publish`.** The plan asked for `changeset version` and `changeset publish` in the workflow, then attesting each packed tarball. A separately packed tarball is not guaranteed to be byte-identical to the one `changeset publish` uploads, which would make the attestation check on the registry file unsound. The workflow packs once with `pnpm pack`, attests those files, and publishes the same files with `npm publish <tgz>`. Packages already on the registry are skipped, so a re-run is safe.

**2. [Rule 1 - Bug] Version bump lives in the PR.** Running `changeset version` in CI without committing would recompute from the old version on every push. `changeset version` was run in the PR (versions 0.1.0, CHANGELOGs, the changeset consumed) and `publish.yml` triggers on every push to `main` and publishes whatever is missing from the registry. Later releases follow the same pattern. The plan's wording "with pending changesets" is not implemented.

**3. [Rule 1] No npm `--provenance`.** GitHub Packages does not support it, so provenance is the build attestation; recorded in the workflow header.

**4. [Rule 2] Publish job permissions.** `contents: read` instead of the plan's `contents: write`: no tag push is made. `packages: write`, `id-token: write` and `attestations: write` are on the publish job only; `verify-published` has `packages: read`, `attestations: read`, `contents: read`.

**5. [Rule 3] Extra changes.** `@changesets/cli` and root `vitest` added (catalog and root devDependencies, plus a `changeset` script); `repository` and `publishConfig` added and `private` removed on all eight packages (needed for the registry to link and accept them); `chassisVersion` in `chassis-core` set to `0.1.0` with its API report; a no-star-re-export step added to `ci.yml` (plan 02-01 had none).

**6. Renovate preset kept minimal.** `default.json` holds only `minimumReleaseAge: "3 days"`; the existing Setpiece `renovate.json` already extends `github>Outer-Pale/chassis`.

## Pending

- Package visibility was not touched (A9). Whether the new packages are readable by Setpiece Actions is the D-13 grant in plan 02-20, which Harry must do; nothing here read GitHub Packages locally (D-15).
- Nothing needs the host.

## Known Stubs

The five new packages each export one placeholder constant (`chassisHttp`, `chassisDb`, `chassisEvents`, `chassisAuthz`, `chassisTesting`), by plan design; later plans (02-11 to 02-14, 02-16 and Phases 3 to 5) add the real exports.

## Threat Flags

None. T-02-02 is mitigated and shown by the attest-then-tamper checks; T-02-75 by scoping `packages: write` to the publish job.

## Self-Check: PASSED

Chassis commits `1446ed0` and `9c92c5a` are on the PR branch, `61cf45c` is on chassis `main`, the publish run is green, and all eight `published-check` lines are in the run log.
