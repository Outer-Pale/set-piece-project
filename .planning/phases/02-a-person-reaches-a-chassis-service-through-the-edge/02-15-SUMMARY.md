---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 15
subsystem: chassis
tags: [copier, template, dockerfile, distroless, buildkit, conformance]
requires: ["02-14", "02-03"]
provides:
  - "chassis:template/ (Copier template, platform target, v1 and v2) merged to chassis main"
  - "chassis:.github/workflows/template-check.yml"
  - "chassis-core chassisVersion read from package.json (ships in the next chassis release)"
affects: [02-17, 02-20]
tech-stack:
  added: [copier 9.19.1 (pipx, pinned in the workflow)]
  patterns: [one answers file per service at the workspace root, base image by digest with a TODO, token only as a BuildKit secret]
key-files:
  created:
    - "chassis:template/copier.yml"
    - "chassis:template/{{ _copier_conf.answers_file }}.jinja"
    - "chassis:template/services/{{name}}/ (package.json, tsconfig.json, eslint.config.js, Dockerfile, config/config.yaml, src/main.ts, src/config.ts, src/routes/index.ts, src/routes/example.ts, test/example.test.ts, test/conformance.test.ts)"
    - "chassis:template/contracts/{{name}}/ (package.json, declarations.json)"
    - "chassis:.github/workflows/template-check.yml"
    - "chassis:packages/chassis-core/test/version.test.ts"
    - "chassis:.changeset/chassis-version-from-package.md"
  modified:
    - "chassis:packages/chassis-core/src/version.ts, etc/chassis-core.api.md, test/declarations-export.test.ts"
decisions:
  - "Template files that need the service name carry the `.jinja` suffix; the rendered paths are exactly the design-checkpoint 3.4 list (minus openapi.yaml and asyncapi.yaml, see below)"
  - "The workspace catalog contract: the scratch and real workspace must define @outer-pale/chassis-core, -http, -testing, -tsconfig, -eslint-config, typebox, vitest, typescript, eslint and @types/node (written at the top of copier.yml). 02-17 must define them in Setpiece's pnpm-workspace.yaml"
  - "Answers file is `.copier-answers.<name>.yml` at the workspace root (`_answers_file` is rendered with the name), not inside services/<name>/: Copier only writes the answers file at the destination root, and one shared file would be overwritten by the second service"
  - "`/nodejs/bin/node` is written out in the exec-form HEALTHCHECK, because the distroless image has no node on PATH"
  - "The service listens on 8080 on 0.0.0.0 (declarations port default); health.js reads PORT, default 8080"
  - "`contracts/<name>/declarations.json` is a rendered copy of what `chassis declarations export` writes; template-check compares them ignoring `service.chassisVersion` (the committed value is 0.1.2; the registry's 0.1.2 exports 0.1.0 because of the bug fixed here)"
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
plan_head_before: 486c36ae93a1978fcc6a4a198db818d625923b3d
plan_head_after: 11544be2eab2290bfb5572cf4df098ce2702a406
actuals:
  tokens: 30000
  tasks: 2
  commits: 2
---

# Phase 2 Plan 15: Service template v1 and v2 Summary

A Copier template (platform target) produces `services/<name>/` and `contracts/<name>/` for a chassis service, with a two-stage distroless Dockerfile, health routes and the example route, and `template-check.yml` proves in chassis CI that a fresh copy checks, tests (conformance included), builds and starts healthy on Node 26. Only the two tags `template-v1` and `template-v2` are pending.

## Chassis delivery (Outer-Pale/chassis)

- Two PRs instead of one (deviation 1). PR #14 (v1 plus the `chassisVersion` fix) squash-merged as `2fdc8264b66fb55eff58e01cc6e39a52a56cb160`; PR #15 (v2) squash-merged as `11544be2eab2290bfb5572cf4df098ce2702a406`. In between, plan 02-16's #13 (`30c33b2`) merged; PR #15 was branched from main after it and GitHub reported it clean. `actuals.commits` is 2, the squash commits on main (branch commits were 2 for #14 and 1 for #15).
- CI green on both heads before merge: `ci`, `lint-workflows`, `template-check` (runs 46574278652, 46574278664, 46574278763 for #14; 46574557502, 46574557584, 46574557543 for #15).

## Evidence

- v1 `template-check` log: the copy's file list equals the expected list (`diff` empty), `pnpm --filter probe check` and `test` pass, the declarations export matches the committed file, the image builds with `--secret id=npm,env=NPM_TOKEN`, `docker history --no-trunc` does not contain the token, `.Config.Healthcheck.Test` is `["CMD","/nodejs/bin/node","/app/node_modules/@outer-pale/chassis-core/bin/health.js"]`, user is `nonroot`, health goes `starting`, `starting`, `healthy` (about 7 s), `/nodejs/bin/node -v` prints `v26.`, and `docker exec probe sh -c true` fails ("no shell in the container: ok").
- v2 `template-check` log: `GET /v1/examples/42 returns 200 with the id and the caller's tenant` passes, and the six conformance tests pass by name (`identity: forged header ignored`, `identity: ID token refused`, `identity: wrong aud refused`, `identity: HS256 refused`, `problem: shape`, `deadline: 504`), against chassis packages `0.1.2` installed from GitHub Packages with `GITHUB_TOKEN`; `chassis openapi export --routes src/routes/index.ts` lists the route.
- Before CI, the same steps ran locally against the chassis workspace with `link:` catalog entries (copy, install, check, test, a real start with `/readyz` 200, declarations diff). Docker steps could only run in CI.
- `chassisVersion`: `pnpm test` in chassis-core passes (34 tests, one new: version equals package.json), API Extractor report updated (`string` instead of the literal `"0.1.0"`), and the golden-file declarations test substitutes the current version so it does not break at each release.
- The retired-name and no-auth-switch greps in `ci` still print nothing.
- `jit:run`: triage run; skipped by decision on both PRs (the template is exercised end to end by `template-check`, and the version fix has its own test; no generator agent in this run). Recorded in the PR bodies.

## Needs Harry: tags

This session cannot create tags. Create both in `Outer-Pale/chassis`:

- `template-v1` at **`2fdc8264b66fb55eff58e01cc6e39a52a56cb160`** (PR #14: v1 template, `template-check` for v1)
- `template-v2` at **`11544be2eab2290bfb5572cf4df098ce2702a406`** (PR #15: v2, current main for the template)

`git tag template-v1 2fdc8264b66fb55eff58e01cc6e39a52a56cb160 && git tag template-v2 11544be2eab2290bfb5572cf4df098ce2702a406 && git push origin template-v1 template-v2`

Also still pending from earlier plans and relevant here:

- `v0.1.0` (02-03) builds `ghcr.io/outer-pale/chassis-base`. Until it exists the template's final stage is the upstream distroless digest `gcr.io/distroless/nodejs26-debian13:nonroot@sha256:a84242e747fbb5aaaa0180c273b6f7130ca34b3300082192ef58eea96089eb3c`, marked `TODO(02-15)` in `chassis:template/services/{{name}}/Dockerfile.jinja`. After the tag, replace that line with `ghcr.io/outer-pale/chassis-base@sha256:<digest>` in a small chassis PR (same step as the fixture's TODO in 02-03).
- `v0.1.2` (02-14), which the template's caller pins as `release.yml@v0.1.2`. The template does not itself contain the workflow caller (Setpiece's CI does, plan 02-20); the pin is pending the tag. The `chassisVersion` fix will ship in chassis 0.1.3, whose version PR consumes the queued changeset `.changeset/chassis-version-from-package.md` (the plan 02-16 release should include it; check that `changeset version` picks it up).

## Checkpoints auto-resolved (D-14)

- Tracer gate after Task 1: re-ran `<verify>` end to end (template-check green on the PR head, container healthy); expanded.
- Package legitimacy: no new npm package. `copier` 9.19.1 comes from PyPI via `pipx run --spec copier==9.19.1`; it is on plan 02-02's clearance list and the version is pinned in the workflow (`uvx` ran the same version locally).

## Deviations from Plan

**1. [Rule 3 - Blocking] Two PRs, not one.** Squash-merge gives one commit per PR, and the two tags need two different commits on main (one for v1, one for v2). Same reason as 02-03's two PRs.

**2. [Rule 3 - Blocking] No `_subdirectory`.** The plan names `_subdirectory` but also puts files at `template/services/...` next to `template/copier.yml`, which needs none. The template root is `template/` itself; the render works with the local path `copier copy <chassis>/template <workspace>`. `--vcs-ref HEAD` is not used, because `template/` is a subfolder of the chassis repository, not a Git root, so Copier cannot resolve a ref in it and treats it as a plain folder. Consequence: Copier cannot install the template from a Git URL (it needs `copier.yml` at the repo root); callers must use a checkout path. Plan 02-17 and Phase 7's `copier update` should plan for that.

**3. [Rule 3 - Blocking] Answers file location.** See decisions: `.copier-answers.<name>.yml` at the workspace root.

**4. [Rule 3] `pipx run` instead of `uvx` in CI.** `pipx` is on the runner, `uvx` is not; the Copier version is pinned either way.

**5. [Rule 1] `/nodejs/bin/node` in HEALTHCHECK and in the checks.** The plan's `node ...` and `docker exec <c> node -v` assume `node` on PATH, which the distroless image does not provide.

**6. `openapi.yaml` and `asyncapi.yaml` are not in the template.** Plan files for v1 and v2 name only `package.json` and `declarations.json` for `contracts/<name>/`. The OpenAPI export works (template-check runs it), but a committed `openapi.yaml` is generated per service; 02-17 should run `chassis openapi export --routes src/routes/index.ts --out ../../contracts` for `sample`. Events (and asyncapi) come in Phase 4.

**7. Test script flag.** v1's `test` is `vitest run --passWithNoTests` (no tests exist in v1); v2 removes the flag.

## Issues noticed, not fixed

- Services have no `contracts` npm script; the commands are `chassis declarations export --out ../../contracts` and the openapi export above, run from `services/<name>/`.
- `chassis-core` 0.1.2 on the registry still exports `chassisVersion` "0.1.0"; fixed on main, ships in the next release.

## Known Stubs

None. The `TODO(02-15)` base-image line is tracked above and pending the `v0.1.0` tag.

## Threat Flags

None. T-02-43 (token in layers): BuildKit secret only, `docker history` grep in template-check passes. T-02-44 (container user and shell): `nonroot`, `docker exec sh` fails, both asserted. T-02-SC: copier pinned at 9.19.1.

## Self-Check: PASSED

Chassis `main` contains `2fdc826` and `11544be` and the template files; both `template-check` runs are green. The tags `template-v1` and `template-v2` are not done (listed under "Needs Harry: tags").
