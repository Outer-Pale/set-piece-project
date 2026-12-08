---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 17
subsystem: services
tags: [sample, template, conformance, pnpm-workspace, generator, dockerfile]
requires: ["02-15", "02-16", "02-08"]
provides:
  - "services/sample and contracts/sample (@outer-pale/sample-contract) from the chassis template, on chassis 0.1.3"
  - "Setpiece pnpm workspace (services/*, contracts/*, platform/e2e), catalog, intake settings, turbo"
  - "Committed contracts/sample/declarations.json and openapi.yaml; regenerated kong.yaml, clients.json, compose.services.yaml with sample"
  - "Test-only fixture routes and a Dockerfile `test` target"
affects: [02-18, 02-19, 02-20, 02-22, 02-24, 02-30]
tech-stack:
  added: [turbo 2.11.13]
  patterns: [dev-only tarball wiring through a git-ignored pnpmfile, fixtures only in the test Docker stage]
key-files:
  created:
    - "pnpm-workspace.yaml, .npmrc, turbo.json, .copier-answers.sample.yml"
    - "services/sample/ (src, config, test, Dockerfile, package.json, tsconfig.json, eslint.config.js)"
    - "services/sample/test/fixtures/{routes.ts,main.ts}, test/reports.test.ts, test/auth-config.test.ts"
    - "contracts/sample/{package.json,declarations.json,openapi.yaml}"
  modified:
    - "package.json (turbo, test script), .gitignore (.turbo/)"
    - "kong/kong.yaml, edge-auth/clients.json, compose.services.yaml (generated)"
    - "platform/generate/compose.ts, test/compose.test.ts, test/golden/compose.services.yaml"
decisions:
  - "Workspace catalog pins every @outer-pale/chassis-* to exactly 0.1.3 plus typebox, vitest, jose, typescript, eslint, @types/node (the contract in chassis:template/copier.yml)"
  - "Fixture routes: /v1/fixtures/{throw,forbidden,unprocessable,slow}. The Dockerfile has stages build, base, test, final; the last stage (default) never mentions the fixtures, and the build stage removes /out/test from the deployed package"
  - "contracts/sample/declarations.json carries chassisVersion 0.1.0, exactly what the registry's 0.1.3 exports (known bug fixed on chassis main); a later export on a newer chassis will change that one line"
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
plan_head_before: 76d8dbffec074f1df3b369748ee5b2eeee344c51
plan_head_after: b9721ef470878a21ef617748657f87afaed5809a
actuals:
  tokens: 35000
  tasks: 2
  commits: 3
---

# Phase 2 Plan 17: sample from the template, with its contract and conformance suite Summary

`services/sample` and `contracts/sample` come from the chassis template (v2 content, local checkout) on chassis 0.1.3. `sample`'s 13 inject-level tests pass, including the six named conformance checks, GET /v1/examples/42 and the report checks, and the generated platform files now route to it.

## Commits (Setpiece, branch claude/out-195-phase-2, pushed)

- `8b71332` feat(02): generate sample from template v2 on chassis 0.1.3 (Task 1, tracer)
- `8e5fdf7` feat(02): sample contract, fixture routes and regenerated platform files (Task 2)
- `b9721ef` chore(02): ignore turbo's cache

`actuals.commits` is 3 (the ledger range also holds the orchestrator's `docs(03)` commit `8f01362`, which is not this plan's).

## Evidence

- `pnpm --filter sample test --reporter=verbose` (Task 1): 8 passed, with `identity: forged header ignored`, `identity: ID token refused`, `identity: wrong aud refused`, `identity: HS256 refused`, `problem: shape`, `deadline: 504`, and `GET /v1/examples/42 returns 200 with the id and the caller's tenant`. After Task 2: 4 files, 13 tests passed (adds reports and auth-config tests); `pnpm test` (turbo) 1 task successful; `tsc --noEmit` and `eslint .` print nothing.
- `cmp platform/generate/schema/declarations.v1.json services/sample/node_modules/@outer-pale/chassis-core/schema/declarations.v1.json`: identical.
- `jq -r .name contracts/sample/package.json`: `@outer-pale/sample-contract`. `jq -r '.routes | keys[]' edge-auth/clients.json`: `GET /v1/examples/{id}`. `grep -c IMAGE_SAMPLE compose.services.yaml`: 1.
- `pnpm platform:generate --check`: "Generated files are current (5)". `pnpm --dir platform/generate test`: 97 passed. Re-running `chassis declarations export` and `openapi export` leaves `git diff` on contracts/sample empty.
- Setpiece workflows on `b9721ef`: generate, compose, kong, repo-checks, realm all completed with success.
- REQ-4.15 in `sample`: a thrown error gives a 500 `application/problem+json` without `detail` or the error text and exactly one `chassis.http.unhandled_error` record; a 403 and a 422 Problem give none.
- Auth settings: with no env, `auth.jwksUrl` is `http://edge-auth:8080/.well-known/jwks.json` and `auth.issuer` `http://edge-auth:8080`; `AUTH__JWKS_URL` and `AUTH__ISSUER` override them (names from 02-12, not the plan's `CHASSIS_AUTH_*`).

## Dev-only chassis wiring (D-15, nothing committed)

- A git worktree of the chassis checkout at `30c33b2` (the 0.1.3 commit; no tag exists) lives at `/home/user/chassis-v0.1.3`, outside both repositories and tracked by neither. Remove it with `git -C /home/user/chassis worktree remove /home/user/chassis-v0.1.3`.
- `.work/chassis-tarballs/` (packed 0.1.3 tarballs) and `.work/chassis-local.pnpmfile.cjs` are git-ignored. Install: `pnpm install --no-lockfile --config.pnpmfile=.work/chassis-local.pnpmfile.cjs` (pnpm 12 has no `--pnpmfile` flag). No `pnpm-lock.yaml` change; the root `pnpm-lock.yaml` is the pre-existing one with only the pnpm entry.
- `pnpm` commands that run its pre-run install check print an ERR_PNPM_FETCH_401 for the registry-resolved chassis packages and then run the script anyway; `npm_config_verify_deps_before_run=false` is the same without the noise. CI (plan 02-20) installs from GitHub Packages after the D-13 grant.

## Checkpoints auto-resolved (D-14)

- Tracer gate after Task 1: re-ran the verify (conformance tests green); expanded.
- Package legitimacy: `turbo` 2.11.13 is on the RESEARCH audit list (`too-new` seam only). `npm view turbo@2.11.13` shows version published 2026-11-18, older than the 3-day `minimumReleaseAge`; installed with no install script outside `allowBuilds`.
- Irreversibility of `@outer-pale/sample-contract` (D-11): settled in CONTEXT; nothing published here.

## Deviations from Plan

**1. [Rule 3 - Blocking] Template from a local checkout, not `--vcs-ref template-v2`.** The tags are not created (no tag creation here) and 02-15 found Copier cannot take a Git URL for the `template/` subfolder. Ran `uvx copier==9.19.1 copy --defaults --data name=sample --data target=platform /home/user/chassis/template .` (chassis main `11544be` content). The answers file is `.copier-answers.sample.yml` at the repo root (02-15 decision), with `_src_path: /home/user/chassis/template`, not `.copier-answers.yml` naming `template-v2`. The acceptance line "answers file names template-v2" is therefore not met; fix by `copier recopy`/`update` once `template-v2` exists (needs the checkout path form anyway).

**2. [Rule 1 - Bug] Compose health check used `node`.** The generated `compose.services.yaml` health test was `CMD node health.js`, but the distroless image has no `node` on PATH (02-15 deviation 5). Changed `platform/generate/compose.ts` to `/nodejs/bin/node`, updated its test and golden file, regenerated. Affects edge-auth's entry too. Plan 02-24's host run now has the right command.

**3. [Rule 3] `declarations.json` carries `chassisVersion` "0.1.0".** The template copy said 0.1.2; the 0.1.3 export writes 0.1.0 (known, fixed on chassis main, ships next release). Committed what the export prints so the CI drift check (`export` then `git diff --exit-code`) passes.

**4. [Rule 2] `.turbo/` added to `.gitignore`** so turbo's cache is never left untracked.

**5. Dockerfile layout.** The plan asked for a `test` target and a default target without fixtures. Stages are `build`, `base`, `test`, `final` (default, last). The template's `pnpm deploy` would have copied `test/` into the image, so the build stage now ends with `rm -rf /out/test`. The Docker build itself could not be run here (no Docker daemon); the grep acceptance is met (`test/fixtures` appears only on line 28, after `FROM base AS test` on line 27, plus a comment line after it).

## Pending (needs Docker or Harry)

- Building and running the `test` and default images, the 10 s slow route, and SIGTERM drain: host plan 02-24.
- GitHub Packages install of `@outer-pale/chassis-*@0.1.3` and a registry-resolved `pnpm-lock.yaml`: plan 02-20 after the D-13 grant.
- Tags `template-v1`, `template-v2`, `v0.1.0` to `v0.1.3` (listed under "Needs Harry: tags" in earlier summaries). No tags created here.
- The Dockerfile base-image `TODO(02-15)` stays until `v0.1.0` builds `chassis-base`.

## Known Stubs

None.

## Threat Flags

None. T-02-79: `git status --porcelain` before each commit showed no `pnpm-lock.yaml` change and nothing under `.work/`. T-02-48: the identity checks run in `sample`'s own suite. T-02-49: fixtures exist only under `test/fixtures`, the `test` stage and the test entry.

## Self-Check: PASSED

Commits `8b71332`, `8e5fdf7`, `b9721ef` are on `origin/claude/out-195-phase-2`; `services/sample/src/routes/example.ts`, `contracts/sample/declarations.json`, `contracts/sample/openapi.yaml` and `pnpm-workspace.yaml` exist.
