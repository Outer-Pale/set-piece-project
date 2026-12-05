---
phase: 05-permissions
plan: 23
subsystem: platform-ci
tags: [openfga, fga-init, fga-cli, ci, init-image]
requires: ["05-18", "05-21"]
provides:
  - openfga and fga-init in the CI stand-in (platform/chain/ci/compose.chain.yaml)
  - fga workflow: fga-init twice, one store, same ids
  - generator copies model modules to fga/modules/<svc>.fga (the real CLI refuses ../ paths)
  - init image rebuilt with a comparison fix, new digest pinned
affects: [05-24, 05-26, 05-28, 05-31]
key-files:
  created: [.github/workflows/fga.yml, platform/chain/ci/fga-tree.sh]
  modified:
    - platform/chain/ci/compose.chain.yaml
    - platform/chain/ci/secrets-init.sh
    - platform/images/init/fga-init.sh
    - platform/images/init/pin.env
    - platform/generate/fga.ts
    - platform/generate/main.ts
    - platform/generate/test/fga.test.ts
    - platform/generate/test/golden/fga.mod
    - platform/generate/test/golden/model.json
    - .gitignore
    - .planning/phases/05-permissions/HARRY-ACTIONS.md
key-decisions:
  - "fga.mod lists base.fga and modules/<svc>.fga; the generator writes the copies and --check covers them"
  - "fga-init drops the server's protobuf defaults (empty strings, nulls, empty metadata.relations) from both models before comparing"
requirements-completed: [AUTHZ-01]
status: complete
commits: 7
plan_head_before: eb7249781fbc0edbe5a8a0f92ae5bc994552d735
plan_head_after: 91c5faa
actuals:
  tokens: 30000
  tasks: 2
  commits: 7
duration: 55min
completed: 2026-12-01
---

# Phase 5 Plan 23: fga-init against a real OpenFGA in CI Summary

`fga-init` from the signed init image, run twice against a real OpenFGA v1.23.0 (memory datastore) in the `fga` workflow, creates one store `setpiece` and writes identical `fga.env` both times; the real `fga` CLI composed the generator's `fga.mod`, after two fixes the first real run exposed.

## Evidence

`fga` run 46658778359 on 91c5faa, conclusion success (earlier green run for Task 1: 46658586098 on b474448). Log lines:

- First run: `fga-init: created store setpiece (01M8RXBTNC6YMA6CT6G3JVBXAN)`, `fga-init: writing the model`, `FGA-ENV-1 AUTHZ__STORE_ID=01M8RXBTNC6YMA6CT6G3JVBXAN AUTHZ__MODEL_ID=01M8RXBTPYGNX64T496FPVST0P`
- Second run: `fga-init: found store setpiece (...)`, `fga-init: model unchanged`, `FGA-ENV-2 AUTHZ__STORE_ID=01M8RXBTNC6YMA6CT6G3JVBXAN AUTHZ__MODEL_ID=01M8RXBTPYGNX64T496FPVST0P`, then `FGA-SAME-IDS ok` (byte-identical files, `cmp`).
- `FGA-ONE-STORE ok`: `GET /stores` with the key shows exactly one store named `setpiece`.
- The model the real CLI wrote equals `fga/model.json` after normalisation, so A3 holds with the fixes below. `platform/generate` `pnpm test`: 20 files, 214 tests pass; `node platform/generate/main.ts --check` prints "Generated files are current (11)". `node --test platform/images/init/test/`: 15 pass.
- Read through `gh api` (runs, jobs, job logs) instead of `gh run`.

## OQ-5: did `..` paths work as written? No.

The real fga CLI (v0.9.0) stops with `invalid contents item ../services/sample/src/authz/model.fga` (it refuses `../` and absolute paths in `fga.mod`). Resolved with the fallback RESEARCH OQ-5 and 05-21's plan named: the generator copies each module to `fga/modules/<service>.fga`, `fga.mod` lists `base.fga` then `modules/<service>.fga`, and `--check` fails if a copy is stale. `authz.model` is still a path relative to `services/<svc>/`; only `fga.mod` and the golden `source_info.file` values changed. 05-22's `moduleTypes` uses the same path function and still passes.

## Deviations from Plan

**1. [Rule 1 - Bug] fga.mod `../services/...` paths refused by the real CLI.** Found in the first run (run 46657447532). Fix in `platform/generate/fga.ts` (`modPath`, `buildFga` returns the module copies), `main.ts` writes them, goldens regenerated, test asserts no `..` in `fga.mod` and a byte-equal copy. `fga-tree.sh` lays out `fga/modules/`. Commit 8caf130. For 05-24/05-26/05-27: when a service declares `authz`, `pnpm platform:generate` produces and you must commit `fga/modules/<svc>.fga` next to `fga/fga.mod` and `fga/model.json`.

**2. [Rule 1 - Bug] fga-init compared the real server's model as drift (exit 4).** OpenFGA v1.23.0 returns protobuf defaults (`"condition": ""`, `"module": ""`, `"object": ""`, `"source_info": null`, an empty `metadata.relations`) that `fga/model.json` omits. `fga-init.sh`'s `normalise` now drops empty strings and nulls on both sides, and an empty `metadata.relations`; meaningful empty objects (`this: {}`) stay. It also prints a diff to stderr when it still refuses (models carry no secrets). The test was not weakened: the six fga-init tests still pass (drift is still refused). Commit f4b5a3a. The init image was rebuilt and signed (init-image run 46658326396, cosign verify identity `.../init-image.yml@refs/heads/claude/out-198-phase-5` and the refused-identity check both PASS). New pin: `ghcr.io/outer-pale/setpiece-init@sha256:159102efa0572203d184dbe0adbf509f7ec766697f00a63b66aff82e960bd243` (supersedes 05-18's `093728b9...`), in `platform/images/init/pin.env`, commit b474448.

**3. [Rule 3 - Blocking] The `fga` workflow needs Node and the generator's dependencies** because `secrets-init.sh` runs `scripts/db-secrets.mjs`. Added the pnpm and Node setup and `pnpm --dir platform/generate install` (ad97791).

**4. Stand-in shape.** The tree is mounted as `./.fga/tree:/w:ro` (git-ignored `platform/chain/ci/.fga/`), so the entry sets `FGA_MOD=/w/fga/fga.mod`; Phase 1's file would mount `./fga:/fga:ro` and use the defaults (recorded in HARRY-ACTIONS "Reconcile with Phase 1"). OpenFGA's healthcheck is `grpc_health_probe` on 8081, since the image has no curl. A failure-only workflow step diffs the stored model against `model.json` for future debugging.

No checkpoints were reached, so there is nothing under "Checkpoints auto-resolved (D-14)".

## Pending / not proven here

- Phase 1's Postgres-backed OpenFGA and `openfga-migrate` (host, 05-31). The memory datastore is enough for every Phase 5 CI clause (T-05-60, accepted).
- 05-28 re-runs the job on the real service modules.
- The `services` workflow still fails at startup (known: chassis tags and the D-13 grant). Workflows `generate`, `chain` and `realm` were still running at the last read of commit 91c5faa; `chain` pulls the new init digest, so check it.
- Needs Harry: nothing new. No tags.

## Known Stubs

None.

## Threat Flags

None. T-05-59 mitigated: the key is only in git-ignored `platform/chain/ci/.secrets/` (`openfga-key`, `openfga.env`); `compose.chain.yaml` and `fga.yml` hold no key value. The one-store and no-key-in-output tests from 05-18 still pass.

## Self-Check: PASSED

Files exist (fga.yml, fga-tree.sh, compose.chain.yaml, this summary); commits 676d8f7, ad97791, 8caf130, 2efa850, f4b5a3a, b474448 and 91c5faa are ancestors of HEAD.
