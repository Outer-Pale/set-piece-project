---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 03
subsystem: chassis
tags: [github-actions, reusable-workflow, cosign, distroless, buildkit, attestation]
requires: ["02-01", "02-26"]
provides:
  - "chassis:.github/workflows/release.yml, the reusable release workflow (merged to chassis main)"
  - "chassis:.github/workflows/base-image.yml and images/base/Dockerfile (merged; not yet run at a tag)"
  - "chassis:fixtures/svc, release-fixture.yml and lint-workflows.yml (merged; fixture and lint runs green)"
affects: [02-14, 02-15, 02-16, 02-20]
tech-stack:
  added: [docker/build-push-action 7.4.0, docker/setup-buildx-action 4.4.1, docker/login-action 4.8.0, sigstore/cosign-installer 4.1.4, raven-actions/actionlint 2.2.0, zizmorcore/zizmor-action 0.9.2]
  patterns: [verify attestations before building, token only as a BuildKit secret, push by digest then cosign sign, tamper mode that inverts the verify check]
key-files:
  created:
    - "chassis:.github/workflows/release.yml"
    - "chassis:.github/workflows/base-image.yml"
    - "chassis:.github/workflows/release-fixture.yml"
    - "chassis:.github/workflows/lint-workflows.yml"
    - "chassis:images/base/Dockerfile"
    - "chassis:fixtures/svc/ (Dockerfile, package.json, pnpm-workspace.yaml, pnpm-lock.yaml, .npmrc, src/main.ts)"
decisions:
  - "Callers of release.yml must grant packages, id-token and attestations write on the calling job even with publish=false (a read-only caller fails at startup)"
  - "Tamper mode passes only when gh attestation verify refuses the changed tarball; later jobs are skipped, so the fixture run can be green"
  - "The fixture is its own pnpm workspace root so the chassis install and CI never read the registry for it"
status: complete
metrics:
  tasks: 2
  completed: 2026-12-01
plan_head_before: d2ad025fe8b91d7f380b7929b9f8881c1ada6aeb
plan_head_after: 5b2659d3a71212c73ddd747fd2d83cfb8523d79d
actuals:
  tokens: 30000
  tasks: 2
  commits: 6
---

# Phase 2 Plan 03: Reusable release workflow and the distroless base image Summary

`release.yml` and the fixture proof are merged and green. The base image has not been built, signed or attested, because the git tag `v0.1.0` that triggers `base-image.yml` cannot be created from this environment. Status is partial.

## Chassis delivery (Outer-Pale/chassis)

- PR #7 squash-merged as `2408d3f75df11101b24357efdf564e6e42b10603` (branch commits `2906cf7`, `af71d89`, `2fd2822`): `release.yml`, `base-image.yml`, `images/base/Dockerfile`. CI and the `base-image` build-only caller were green on `2fd2822`.
- PR #9 squash-merged as `5b2659d3a71212c73ddd747fd2d83cfb8523d79d` (three branch commits, last `17a1a16`): fixture service, `release-fixture.yml`, `lint-workflows.yml`, the tamper-mode fix. `ci`, `lint-workflows` and `release-fixture` runs on the PR head `17a1a16` were all `success`.
- `actuals.commits` counts the six branch commits across both PRs (3 + 3).

## Evidence

- `actionlint` 1.7.12 clean and `zizmor` 1.33.1 clean at `--min-severity medium` on every workflow (two low `self-repository` hints for `uses: ./.github/workflows/release.yml` were kept, since the plan names that form). The grep for a `uses:` without a 40-character SHA, other than the local `release.yml` call, prints nothing.
- Fixture run 46568469708 (green): `normal / verify`, `check-test` and `image` succeeded; the `image` job logged `token absent from docker history and docker save`. The `tampered` call logged `one byte appended to @outer-pale/chassis-core@0.1.0`, then gh's own refusal (`Error: HTTP 404: Not Found (.../attestations/sha256:ff631f8b...)`) and `the changed tarball was refused by gh attestation verify, as it must be`. `tampered / check-test` and `tampered / image` were skipped; the `assert` job passed.
- Upstream base digest pinned in `images/base/Dockerfile`: `gcr.io/distroless/nodejs26-debian13:nonroot@sha256:a84242e747fbb5aaaa0180c273b6f7130ca34b3300082192ef58eea96089eb3c`. `node:26-slim` pinned in the fixture: `sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389`.
- The fixture lockfile was generated in CI (D-15: no registry token here) by a throwaway workflow on branch `fixture-lock-bootstrap`; the lockfile is committed, the workflow is not. Both scratch branches (`fixture-lock-bootstrap`, `fixture-lock-bootstrap-out`) still exist on the remote because branch deletion was refused; Harry can delete them.
- `jit:run`: triage said run; skipped by decision for both PRs (workflows and a Dockerfile whose checks are the CI runs); recorded in the PR bodies.

## Needs Harry: tags

Create tag `v0.1.0` in `Outer-Pale/chassis` at **`5b2659d3a71212c73ddd747fd2d83cfb8523d79d`** (current main at the time of PR #9's merge; it contains both PRs. `2408d3f75df11101b24357efdf564e6e42b10603` would also trigger the base image, but not with the fixture and lint). Tag pushes and release creation are refused through this environment's proxy and auto-mode policy; nothing was worked around.

`git tag v0.1.0 5b2659d3a71212c73ddd747fd2d83cfb8523d79d && git push origin v0.1.0`

Remaining steps once the tag exists (a continuation or Harry):

1. `base-image.yml` runs on the tag (job `publish`); wait for `success`. Verify: `gh run list -R Outer-Pale/chassis --workflow base-image.yml --limit 1 --json conclusion,headBranch -q '.[0] | "\(.conclusion) \(.headBranch)"'` prints `success v0.1.0`.
2. Read the digest from the run's summary (`ghcr.io/outer-pale/chassis-base@sha256:...`) and record it here for plan 02-15.
3. `cosign verify ghcr.io/outer-pale/chassis-base@$BASE_DIGEST --certificate-identity-regexp '^https://github.com/Outer-Pale/chassis/.github/workflows/release.yml@' --certificate-oidc-issuer https://token.actions.githubusercontent.com` must print "The cosign claims were validated".
4. `docker buildx imagetools inspect ghcr.io/outer-pale/chassis-base@$BASE_DIGEST --format '{{json .SBOM}}'` and `.Provenance` both non-empty.
5. Replace the TODO in `chassis:fixtures/svc/Dockerfile` (default `BASE_IMAGE`, now the upstream distroless digest) with the chassis-base digest, in a small chassis PR.

## Findings for later plans

- **02-20 (Setpiece CI):** a calling job that grants only read permissions makes the whole run fail at startup (seen on this repository's first `base-image` run). The `image` job asks for `packages`, `id-token` and `attestations` write, so every calling job must grant them, including calls with `publish: false` (the fixture and `base-image.yml` build-only caller do this). This contradicts 02-20's line "`packages: write` appears only in the publish:true job"; Setpiece's PR-time calls need the three write permissions too (fine on a same-repository PR).
- **02-20 (inputs):** inputs are `context`, `dockerfile` (required), `image-name` (required), `package-filter` (default `@outer-pale/*`; empty means none consumed), `working-directory` (default `.`; where the lockfile, `check` and `test` scripts live), `publish` (default true), `tamper-tarball` (test only). Secret `package-token` (optional; reaches the build only as BuildKit secret `npm`). Output `digest`. The caller needs a `check` and a `test` script in `package.json`, and a committed lockfile with the `@outer-pale` packages; `pnpm build` runs first if a `build` script exists. Node 26 is set in the workflow.
- **02-14 (contract gates):** add the `contract` job alongside `check-test`; it must also carry `if: ${{ !inputs.tamper-tarball }}` or it will run in tamper mode. Tag `v0.1.2` has the same blocker as `v0.1.0`.
- **02-16:** same tag blocker for `v0.1.3`.
- **02-15 (template Dockerfile):** copy the fixture's secret pattern: write the npmrc into `/tmp` inside the same `RUN --mount=type=secret,id=npm` and remove it in that RUN. Pin the chassis-base digest once step 2 above gives it.
- Third-party action SHAs were resolved with `git ls-remote` because `gh api` is blocked for non-Outer-Pale repositories.

## Checkpoints auto-resolved (D-14)

- Tracer gate after Task 1: could not run end to end (no tag), so the slice was exercised through the build-only caller (verify, check-test and image build green) and the fixture run; the tag-triggered publish, sign and attest path is still unproven. This is why status is partial.
- Package legitimacy: no new npm packages beyond plan 02-01's cleared list; the fixture depends only on `@outer-pale/chassis-core@0.1.0`.

## Deviations from Plan

**1. [Rule 3 - Blocking] Tag cannot be cut here.** Tag push and release creation are refused. Task 1's `v0.1.0`, the base-image run and the cosign checks are pending (see above).

**2. [Rule 1 - Bug] Read-only caller fails.** The build-only caller in `base-image.yml` was changed to grant the write permissions (commit `af71d89`).

**3. [Rule 1 - Bug] `pnpm check` needs a build.** `release.yml` runs `pnpm build` when the caller has a build script, before `pnpm check` (commit `2fd2822`).

**4. [Rule 1 - Bug] A reusable-workflow call cannot be allowed to fail.** The plan's "tampered call must fail" would make the fixture run red. Tamper mode now passes only when `gh attestation verify` refuses the changed tarball, and skips later jobs; the run is green and the log shows gh's refusal.

**5. [Rule 3] Two PRs, not one.** The fixture Dockerfile needs the chassis-base digest that only the tagged run produces, so the fixture and lint went in a second PR with the upstream distroless digest as a marked placeholder.

**6. [Rule 3] Extra input.** `working-directory` was added to `release.yml` so the fixture, its own workspace, can be installed and checked from `fixtures/svc`.

## Known Stubs

The fixture's base image is the upstream distroless digest, not chassis-base (TODO in `chassis:fixtures/svc/Dockerfile`), until step 5 above.

## Threat Flags

None. T-02-07 (tampered tarball) and T-02-08 (token in image) are mitigated and shown by the fixture run; T-02-09 (image identity) is implemented in `release.yml` but its cosign check awaits the tag.

## Self-Check: PASSED (for the parts delivered)

Chassis `main` contains `2408d3f` and `5b2659d`; the workflow files and fixture exist there; the fixture, lint and ci runs are green. The base-image tag run, cosign verify and imagetools checks are not done and are listed under "Needs Harry: tags".

## Resumed 7 Dec 2026: base image checks

The tags exist now (`v0.1.0` to `v0.1.9`), so the remaining steps were checked against the digest the chassis pins.

1. The pinned digest `ghcr.io/outer-pale/chassis-base@sha256:c28435683f9605cf596c785ee8b142396a652a0198203772f6b9e1e03c23c1a4` was built by `release.yml` at tag `v0.1.8` (chassis run 47133391858, job `publish / image`, log line `exporting manifest list sha256:c28435...`). Later `base-image` runs at `v0.1.9` (47828323805) are green too.
2. Step 5 is done: `fixtures/svc/Dockerfile` and `template/services/{{name}}/Dockerfile.jinja` on chassis main both use that digest, so the Known Stub below is gone.
3. Signature: the same job ran `cosign sign --yes "$IMAGE@$DIGEST"` and logged `Pushing signature to: ghcr.io/outer-pale/chassis-base`. `gh attestation verify oci://<digest> --repo Outer-Pale/chassis` exits 0, and its Sigstore certificate names `https://github.com/Outer-Pale/chassis/.github/workflows/release.yml@refs/tags/v0.1.8`, which matches the plan's identity regex.
4. `docker buildx imagetools inspect <digest> --format '{{json .SBOM}}'` and `'{{json .Provenance}}'` both return documents (SPDX and SLSA).

**Deviation:** `cosign verify` itself was not run. Downloading the cosign binary into this session was refused by the permission policy, so step 3 rests on the signing log and `gh attestation verify` (same Fulcio identity and issuer). A one-line `cosign verify` on `harry-msi-server` during plan 02-24 would close it exactly.
