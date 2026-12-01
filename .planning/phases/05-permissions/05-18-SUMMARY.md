---
phase: 05-permissions
plan: 18
subsystem: platform
tags: [openfga, fga-cli, init-image, cosign, bash]
requires: []
provides:
  - fga-init.sh: idempotent OpenFGA store and model initialiser, writes generated/fga.env
  - init image with the fga CLI v0.9.0 and fga-init, rebuilt, signed and pinned
  - HARRY-ACTIONS.md for Phase 5
affects: [05-21, 05-23, 05-31, 05-32]
tech-stack:
  added: ["fga CLI v0.9.0 (release tarball, sha256-checked)"]
  patterns: ["bash script tested against a node stub and a fake CLI on PATH"]
key-files:
  created:
    - platform/images/init/fga-init.sh
    - platform/images/init/test/fga-init.test.mjs
    - platform/images/init/test/stub-openfga.mjs
    - platform/images/init/test/fake-fga.mjs
    - .planning/phases/05-permissions/HARRY-ACTIONS.md
  modified:
    - platform/images/init/Dockerfile
    - platform/images/init/pin.env
    - .gitignore
    - .github/workflows/init-image.yml
key-decisions:
  - "Store name setpiece (D-30); comparison base is fga/model.json normalised with jq -S; exit codes 3 (two stores) and 4 (drift)"
  - "The preshared key reaches curl through a stdin config, so it is never in an argument list"
requirements-completed: [AUTHZ-01]
status: complete
commits: 4
plan_head_before: befaf74
plan_head_after: 9b79184
actuals:
  tokens: 14000
  tasks: 3
  commits: 4
duration: 25min
completed: 2026-12-01
---

# Phase 5 Plan 18: fga-init in the platform init image Summary

fga-init finds or creates the `setpiece` OpenFGA store, writes the model with `fga model write --file fga.mod` only when `fga/model.json` differs, and writes `generated/fga.env`; the init image carries the checksum-pinned fga CLI v0.9.0, rebuilt, signed and pinned by digest.

## Tasks and commits

| Task | Commit | What |
|------|--------|------|
| 1 (tracer) | 7e71f83 | `fga-init.sh`, stub OpenFGA, fake `fga`, `/generated/` in `.gitignore`, shellcheck and branch trigger in `init-image.yml` |
| 2 | 980e8f8 | six cases: twice-same, changed-model, two-stores-refused (paged), drift-refused, clean-dir, no-key-in-output |
| 3 | 1010ab7, 9b79184 | Dockerfile with `ADD --checksum` for fga v0.9.0 and `COPY fga-init.sh`; pin.env and HARRY-ACTIONS.md |

## Evidence

- `node --test platform/images/init/test/` prints `tests 15, pass 15, fail 0` (7 connector-up, 1 jit connector-up, 7 fga-init). `shellcheck` and `bash -n` clean on `fga-init.sh`.
- `git check-ignore -q generated/fga.env` exits 0.
- init-image run 46654094701 (branch `claude/out-198-phase-5`, sha 1010ab7): jobs `test` and `image` green. Log lines: `PASS cosign verify: identity .../init-image.yml@refs/heads/claude/out-198-phase-5`, `PASS cosign verify refused identity .../other.yml@...`, and `IMAGE_INIT=ghcr.io/outer-pale/setpiece-init@sha256:093728b996583b886c861f41df4dedf01378ccf637d831ceb4301e11644bbfea`. The log shows the `ADD --checksum=sha256:c09b7e84...` step passing, so the tarball matched.
- pin.env holds that digest (old Phase 4 digest count 0). `scripts/test/env-dev-init-image.test.mjs` still passes.
- Tarball downloaded in the session: sha256 equals c09b7e84...; it holds `fga` among docs and completions.
- The plan's gh-based verify was read through `gh api` (runs, jobs, job logs), as the brief allows.

## Deviations from Plan

**1. [Rule 3 - Blocking] `init-image.yml` did not run on this branch.** Its push trigger listed only `main` and `claude/out-197-phase-4`, and the verify needs a green run on the branch. Added `claude/out-198-phase-5`, and added `fga-init.sh` to the shellcheck step. File: `.github/workflows/init-image.yml` (commit 7e71f83). The branch name must come out before merge to main only if the project wants; Phase 4 left its own in place.

**2. Test helper detail.** `fake-fga.mjs` does nothing when run with no arguments, because `node --test <dir>` also executes every `.mjs` in the directory.

No other deviations. No checkpoints were reached, so there is nothing under "Checkpoints auto-resolved (D-14)".

## Pending / not proven here

- The built image was not run: no Docker daemon here, and CI does not execute `fga version` in the image. The fga binary is a static Go build on alpine, so it should run, but plan 05-23 (real OpenFGA and the real CLI in CI) is the first proof. The real CLI's flags `--api-url`, `--api-token`, `--store-id`, `--file` come from the plan and RESEARCH, and are also unrun until then.
- The Compose entry for `fga-init` (05-23) must make `/generated` writable by user 65532 and provide a writable `/tmp`; noted in HARRY-ACTIONS.md "Reconcile with Phase 1".
- The model JSON normalisation assumes the generator's `fga/model.json` (05-21) uses OpenFGA's API shape (`schema_version`, `type_definitions`, optional `conditions`); the real API may add fields, such as per-type `metadata`, that would show as drift (exit 4). 05-23 proves this against a real OpenFGA.
- Needs Harry: nothing new from this plan beyond the seeded HARRY-ACTIONS.md. No tags.

## Known Stubs

None.

## Threat Flags

None. T-05-44 (checksum, signed image), T-05-45 (clean directory, explicit flags), T-05-46 (no key in output) and T-05-47 (refuse on two stores) are mitigated and tested as listed in the plan.

## Self-Check: PASSED

Files exist (fga-init.sh, the three test files, HARRY-ACTIONS.md, Dockerfile, pin.env); commits 7e71f83, 980e8f8, 1010ab7 and 9b79184 are ancestors of HEAD.
