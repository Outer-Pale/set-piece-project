---
phase: 04-events-through-the-outbox
plan: 23
subsystem: services
tags: [sample, template-v4, copier, chassis-0.1.6, events, contracts, generator, ci]
requires: ["04-35", "04-21", "04-14", "04-12", "04-09"]
provides:
  - "sample on template v4 (events/example.ts, POST/PATCH/DELETE publishing three state events, redrive-wiring, empty subscriptions) on chassis 0.1.6"
  - "contracts/sample: declarations with events, three event schemas, discard audit schema, asyncapi.yaml, openapi.yaml with DELETE"
  - "connect/sample.json, kafka/init.sh, sample-connector and the DELETE route generated and committed"
  - "services.yml: chassis 0.1.6 (events in the lockfile check), SCHEMAS_BASE_REF, export step fails on untracked contract files"
affects: [04-24, 04-25, 04-26]
key-files:
  modified:
    - pnpm-workspace.yaml
    - .copier-answers.sample.yml
    - .github/workflows/services.yml
    - services/sample/ (package.json, src/db.ts, src/main.ts, src/routes, test/conformance.test.ts, test/fixtures/main.ts)
    - contracts/sample/{declarations.json,openapi.yaml}
    - contracts/edge-auth/declarations.json
    - compose.services.yaml, edge-auth/clients.json, kong/kong.yaml
  created:
    - services/sample/src/events/example.ts, src/redrive-wiring.ts, src/subscriptions.ts
    - services/sample/test/events.test.ts, test/schemas.test.ts
    - contracts/sample/asyncapi.yaml, contracts/sample/schemas/ (4 revision files)
    - connect/sample.json, kafka/init.sh
decisions:
  - "pnpm-lock.yaml not touched: lockfile.yml (02-20) resolves it from GitHub Packages after the D-13 grant"
  - "release.yml stays pinned @v0.1.3 (02-20 owns it); the tag does not exist yet"
status: complete
completed: 2026-12-01
plan_head_before: a4b2d2c44d1f66cf6437f689cfbeda966f46ab3a
plan_head_after: c89afbcd69ad16183cacbac305a24907fa364da3
actuals:
  tokens: 30000
  tasks: 3
  commits: 2
---

# Phase 4 Plan 23: sample on template v4 and chassis 0.1.6 Summary

`sample` now carries template v4 on chassis 0.1.6: three state events published through the outbox, a DELETE route, the redrive wiring and an empty subscriptions file. Its event contracts are committed and the generator emits its connector. Status is **partial**: the `services` workflow cannot start (no chassis tags, no D-13 grant), so sample's events, schema and conformance tests are not yet proven in Setpiece CI.

## Commits (branch claude/out-197-phase-4, pushed)

- `7ef935f` feat(04): move sample to template v4 on chassis 0.1.6 with its event contracts (Task 2)
- `c89afbc` feat(04): regenerate platform files for sample's events and check contracts in CI (Task 3)

## Checkpoints auto-resolved (D-14)

- **Task 1, package legitimacy of @platformatic/kafka (T-04-SC).** `npm view @platformatic/kafka@2.19.0 version license repository.url scripts.postinstall` printed `version = '2.19.0'`, `license = 'Apache-2.0'`, `repository.url = 'git+https://github.com/platformatic/kafka.git'`, and no `scripts.postinstall`. That matches 04-03's recorded output (same fields, 2.19.0 published 2026-11-24, no postinstall). Installed copy: with the 0.1.6 tarballs, chassis-events brings in 2.19.0 exactly (`allowBuilds` unchanged; ssh2 and cpu-features still denied; `strictDepBuilds` install ran without a build-script error). Approved.
- **Tracer gate after Task 2.** The end-to-end verify (events, schema and conformance tests by name in a green `services` run) cannot run here: see Pending. Expansion went ahead because the container-free tests pass locally and the same checks passed in chassis template-check (04-22 run, 04-35 run); recorded as pending, not as proven.

## Checks run

- Local, with 0.1.6 tarballs (`.work/chassis-tarballs-016`, packages unchanged on chassis main since 7f48c71, verified with `git diff 7f48c71 HEAD -- packages`): `tsc --noEmit` clean and `eslint .` clean for sample; `vitest run auth-config reports schemas` 3 files, 6 tests passed; edge-auth `tsc` clean, `vitest run` 44 passed, 6 skipped; `platform/generate` vitest 177 passed, 9 skipped (only `pg-init.test.ts` failed: no container runtime, CI-only as before).
- Task 2 automated checks: events file, three schema revisions, discard schema and `asyncapi.yaml` all exist; `jq '.events.types | length' contracts/sample/declarations.json` printed 3; `grep -c '"@outer-pale/chassis-events": 0.1.6' pnpm-workspace.yaml` printed 1; `git status --porcelain` showed nothing under `.work/` and no `pnpm-lock.yaml`.
- Task 3: `cmp` of the vendored declarations schema against the installed chassis-core's: identical. `node platform/generate/main.ts --check`: "Generated files are current (10)". `jq '."slot.name"' connect/sample.json` printed `cdc_sample`. `grep -c "sample-connector:" compose.services.yaml` printed 1; `grep -c SCHEMAS_BASE_REF .github/workflows/services.yml` printed 1.
- CI on `c89afbc`: `generate` 46626557872, `compose` 46626557612, `kong` 46626557672, `realm` 46626557804, `repo-checks` 46626557983, `edge-check-lint` 46626557699, `data-check-lint` 46626557852, `slot-recovery-lint` 46626557813: all success. `services` 46626557899: failure at workflow resolution with 0 jobs (known: `release.yml@v0.1.3` tag missing).
- The plan's `gh run list` verify was replaced with REST (`actions/runs?head_sha=`).

## Copier

`copier recopy --answers-file .copier-answers.sample.yml --defaults --overwrite --data schema_base=https://outer-pale.github.io/set-piece-project` from `/home/user/chassis/template` at main d19ee71 (run through `uvx --from copier==9.19.1`; no pipx here). The answers file gained `schema_base`. Conflicts resolved:

- `services/sample/Dockerfile`: restored from HEAD (02-17's `test` stage and `rm -rf /out/test`).
- `test/fixtures/main.ts`: recopy does not touch it; given `events: ev.declaration` and `startEvents(...)` so the test image matches the real entry.
- `test/conformance.test.ts` is the template's v4 (adds the `events` probes); `auth-config.test.ts` and `reports.test.ts` kept.
- `src/subscriptions.ts` is in `_skip_if_exists`; it was new here, so it came out empty.

## Deviations from Plan

**1. [Rule 3] `services.yml` bumped from 0.1.5 to 0.1.6.** It still named 0.1.5 in the readability and lockfile checks; the lockfile check now includes `events`.

**2. [Rule 1] `contracts/edge-auth/declarations.json` re-exported.** Its `chassisVersion` is 0.1.5 and the 0.1.6 export differs, so CI's export-and-diff step would fail for edge-auth. Only that one field changed.

**3. Generated files beyond the plan's list.** `kong/kong.yaml` and `edge-auth/clients.json` changed because sample gained `DELETE /v1/examples/{id}`; `kafka/init.sh` was created (not only changed) and committed, since `generate --check` and CI read the committed files. `platform/index.json` was already current and is unchanged.

**4. [Rule 3] pnpm scripts need `npm_config_verify_deps_before_run=false`** locally, because the pre-run dependency check tries the registry without a token. Binaries were run from `node_modules/.bin`.

## Closed in CI (7 Dec 2026)

The pending items below were blocked only on the `services` workflow, which now runs. Status moved from partial to complete; the host proofs were never this plan's and stay with 04-28 and 04-29.

Every workflow on `8531bca` (chassis 0.1.11) is green: `services` run [47921823644](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921823644), `generate` [47921822958](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921822958), `compose` [47921822986](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921822986), `chain` [47921822960](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921822960). Read from the job logs on 7 Dec 2026 by REST (`actions/jobs/<id>/logs`).

- `checks (sample)`: Test Files 8 passed (8), Tests 52 passed (52), including `events.test.ts` (6 cases), `schemas.test.ts` "schema revision gates (EVT-04) > schema revisions unchanged (EVT-04)", `example.test.ts` (6), `migrations.test.ts` and the 18 `conformance: sample` checks with the five `events:` checks.
- `kysely-types` job: success.
- `contract-gates (sample) / image`: the sample image with template v4 built in Docker (`ghcr.io/outer-pale/sample@sha256:0ec93ee1017d2a4dae26efcc0127e542edb3bde890cd50d2beb84e8a4700cf49`, not published).
- Still host-only, owned by 04-29: sample on the real stack.

## Pending (as written on 1 Dec)

- Named-check evidence (sample's `events`, `schemas`, `conformance` events checks, `example` and `migrations` tests by name in Setpiece CI) and `kysely-types`: pending on **02-20** (Harry's D-13 grant, the `lockfile` run, and the chassis tags), exactly as 03-20 recorded. The plan's green `services` run cannot happen until then.
- Database and Kafka tests (`example`, `conformance`, `events` files) were not run locally: no Docker. Host proof is later in the phase.
- The Docker build of the sample image with v4 was not run.

## Dev-only chassis wiring (nothing committed)

- `/home/user/chassis` main fast-forwarded to d19ee71 for Copier's source path. No chassis worktree was created by this plan.
- `.work/chassis-tarballs-016/` and `.work/chassis-local-016.pnpmfile.cjs` (git-ignored, made by 04-22). Install: `pnpm install --no-lockfile --config.pnpmfile=.work/chassis-local-016.pnpmfile.cjs`. Remove with `rm -rf .work/chassis-tarballs-016 .work/chassis-local-016.pnpmfile.cjs`. Nothing under `.work/` and no `pnpm-lock.yaml` change was staged (T-04-68).

## Needs Harry: tags

No new tags from this plan. Still needed for `services` to start: `v0.1.3` (the `release.yml` pin), plus the tags already listed in HARRY-ACTIONS.md (`v0.1.6`, `template-v4`, and the earlier ones).

## Known Stubs

`services/sample/src/subscriptions.ts` is an intentionally empty array; sample's own subscription is plan 04-24.

## Threat Flags

None. T-04-68: nothing under `.work/` or in `pnpm-lock.yaml` staged. T-04-69: the export step now fails on untracked or changed files under `contracts/<svc>`. T-04-SC: legitimacy check above.

## Self-Check: PASSED

Commits `7ef935f` and `c89afbc` are on `origin/claude/out-197-phase-4`; `contracts/sample/schemas/sample.example.created.v1/1.json`, `contracts/sample/asyncapi.yaml`, `connect/sample.json` exist.
