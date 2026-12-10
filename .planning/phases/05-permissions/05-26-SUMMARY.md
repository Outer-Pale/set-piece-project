---
phase: 05-permissions
plan: 26
subsystem: services
tags: [sample, sample-sink, template-v5, copier, chassis-0.1.7, chassis-authz, generator, fga, AUTHZ-01, AUTHZ-02, AUTHZ-03, RES-04]
requires: ["05-24", "05-17", "05-22", "05-20", "05-23"]
provides:
  - "sample on template v5 (chassis a8f1d79) and chassis 0.1.7: authz registration and openAuthz, the owner grant on create, can_read on read and list, share and unshare, src/authz/model.fga (sample_example), with every Phase 4 local diff kept"
  - "contracts/sample: calls [permissions], uses [edge-auth, permissions], the authz block, permissions among commandTargets, sample.audit.refusal.v1, share and unshare in openapi.yaml"
  - "sample-sink on 0.1.7 with no forEvents cast"
  - "Generated: edge-auth/clients.json calls.sample, fga/fga.mod + fga/model.json + fga/modules/sample.fga, platform/index.json ownedTypes.sample, connect/sample.json with cmd.permissions, Compose mounts and kong routes"
affects: [05-27, 05-28, 05-29, 05-31]
key-files:
  created:
    - services/sample/src/authz.ts
    - services/sample/src/authz/model.fga
    - services/sample/src/authz/model.test.fga.yaml
    - services/sample/test/authz-rig.ts
    - services/sample/test/authz.test.ts
    - services/sample/test/share.test.ts
    - services/sample/test/authz/base.fga
    - services/sample/test/authz/fga.mod
    - contracts/sample/schemas/sample.audit.refusal.v1/1.json
    - fga/fga.mod
    - fga/model.json
    - fga/modules/sample.fga
  modified:
    - services/sample/ (package.json, src/config.ts, src/db.ts, src/events/example.ts, src/main.ts, src/redrive-wiring.ts, src/routes/example.ts, src/routes/index.ts, test/auth-config.test.ts, test/conformance.test.ts, test/events.test.ts, test/example.test.ts, test/faults.test.ts, test/fixtures/main.ts)
    - contracts/sample/{declarations.json,asyncapi.yaml,openapi.yaml}
    - services/sample-sink/src/{db.ts,main.ts,redrive-wiring.ts}
    - compose.services.yaml, connect/sample.json, edge-auth/clients.json, kong/kong.yaml, platform/index.json
    - platform/generate/test/jit-command-path.test.ts
decisions:
  - "sample's own audit (fixture) and command target (sample-sink) are merged with authz's eventsOptions in events({...}): audits spread then fixtureAudit, commandTargets spread then sample-sink"
  - "The JiT command-path test holds permissions as AWAITING_SUBSCRIBER until 05-27: the subscription and svc-permissions ACL checks are replaced by an inverse check that fails once the subscriber lands"
status: complete
completed: 2026-12-01
commits: 3
plan_head_before: a7aa1c283798d89405850c434e9f91b45b3e2fbe
plan_head_after: 02b7d87e1d5be141fae6313cf234a16c3d7af13f
actuals:
  tokens: 26000
  tasks: 3
  commits: 3
requirements-completed: []
---

# Phase 5 Plan 26: sample on template v5 and chassis 0.1.7, sample-sink on 0.1.7, and the generated platform files Summary

`sample` now checks every read through OpenFGA, owns what it creates through a grant to `permissions`, and shares and unshares examples, with all of its Phase 4 test behaviour kept. `sample-sink` takes chassis 0.1.7 without the `forEvents` cast. The generated platform files now carry sample's authz: its model module, its call to `permissions`, its owned type and its secrets. Every container-free check and the generator are green locally and in CI. The `services` workflow still cannot start (known: chassis tags and the D-13 grant), so sample's suite has not run in Setpiece CI. It ran locally in full against a Postgres 16 stand-in.

`commits: 3` counts this plan's three code commits from `plan_head_before` to `plan_head_after`. 05-25's commits landed on the branch in between, and the SUMMARY commit comes after.

## Commits (branch claude/out-198-phase-5, pushed)

- `4fa7ef9` feat(05): sample on template v5 with authz, share and unshare (Task 1)
- `ea48bae` feat(05): sample's authz contract, and sample-sink without the forEvents cast (Task 2)
- `02b7d87` feat(05): sample on template v5 and the generated authz files (Task 3)

## Copier

I ran `uvx --from copier==9.19.1 copier recopy --answers-file .copier-answers.sample.yml --defaults --overwrite` from `/home/user/chassis/template` at main a8f1d79 (template v5). The answers file was left unchanged ("identical"). With `--overwrite`, copier reports each conflict and then overwrites. So every local diff listed in 04-24 and 04-36 was restored by hand:

- `Dockerfile` and `config/config.yaml`: restored from HEAD. That brings back the `test` stage, `rm -rf /out/test`, the two schema COPY lines and `testing.faults: false`. Template v5 changed nothing else in them, and `pnpm deploy` already carries `src/authz/model.fga`.
- `package.json`: the template's `@outer-pale/chassis-authz` was taken, and `@outer-pale/sample-sink-contract: workspace:*` was put back.
- `src/config.ts`: the template's `authz`, `outbound` and `uses` were taken, and `testing: TestingSettings` was put back.
- `src/events/example.ts`: the template's `...registration.eventsOptions` was taken. The subscription `sample.example` was put back. `audits` became `[...registration.eventsOptions.audits, fixtureAudit]`, and `commandTargets` became `{...registration.eventsOptions.commandTargets, "sample-sink": {...}}`.
- `src/main.ts`: the template's authz wiring was taken, and `configureFaults(settings.testing)` was put back before `openDb`.
- `src/routes/example.ts`: the template's authz checks, owner grant, share and unshare were taken. `undeclaredFault<DB>` (after `trx.create`) and `threeKindsFault<DB>` (after the publish, before the grant) were put back. Both now give the explicit type argument, because inference fails on the `EventsTrx & GrantTrxExtras` intersection.
- `src/db.ts`, `src/redrive-wiring.ts`, `src/routes/index.ts`, `test/{conformance,events,example}.test.ts`: taken from the template. sample had no local diffs in them.
- Not touched by copier, so updated to match:
  - `test/fixtures/main.ts` (the test image entry) now mirrors `src/main.ts`: `uses`, `authz`, `openAuthz` and no cast.
  - `test/faults.test.ts` opens the database with the authz rig. Its outbox counts leave out the `cmd.permissions` grant command that every create now writes.
  - `test/auth-config.test.ts` supplies `AUTHZ__STORE_ID` and `AUTHZ__MODEL_ID`, because those settings have no default.
- `test/authz/base.fga` is byte-identical to `fga/base.fga` (`cmp` printed BASE-SAME).

Local diffs from template v5 in sample, to keep on the next recopy: all of the above, plus every earlier 04-24 and 04-36 diff.

## Checks run

- **Task 1 verify:**
  - `tsc --noEmit` and `eslint .` for sample were clean. I ran them from `node_modules/.bin`, because `pnpm --filter sample exec` first runs an install check that gets a 401 from GitHub Packages (no token).
  - The forEvents grep printed 0. `faults.ts` and `fixture.ts` exist.
  - The `.work/`/`pnpm-lock.yaml` guard printed 0 before each commit.
- **Full sample suite, locally:** I ran `vitest run` on the 0.1.7 tarballs, with 05-17's Postgres 16 stand-in for `@testcontainers/postgresql` copied to `.work/p5-26/`.
  - Result: **Test Files 10 passed (10), Tests 65 passed | 1 skipped (66)**.
  - That includes `authz.test.ts`, all seven `share.test.ts` cases, the conformance authz group, and every `faults.test.ts` database case, including "three kinds in one transaction".
  - The skipped test is the conformance service-route check, skipped by name ("no route declared callers "service"").
- **fga model test:** fga v0.9.0 ran on sample's files staged flat, as template-check does. It printed `Tests 3/3 passing`, `Checks 9/9 passing` and `ListObjects 1/1 passing`.
- **Tracer gate after Task 1:** the verify is automated, I re-ran it and it passed, so I expanded.
- **Task 2 verify:**
  - The `jq -e` printed `true`, and the refusal schema exists.
  - sample-sink `tsc` and `eslint` were clean, and its `vitest run` gave 5 files and 32 tests passed.
  - The forEvents grep printed 0.
  - Re-exporting sample-sink's contract changed nothing.
- **Task 3 verify:**
  - `node platform/generate/main.ts --check` printed "Generated files are current (15)".
  - The `ownedTypes`/`senders` jq printed `true`, and the `calls.sample` jq printed `true`.
  - The fga.mod grep passed on `modules/sample.fga` (see deviation 2).
  - The platform/generate suite gave 215 passed and 9 skipped. Only `pg-init.test.ts` failed, because it needs Docker and runs in CI only.
- **After 05-25 landed** (b1b38d9..79e1243, pulled before the SUMMARY commit): `--check` printed "Generated files are current (15)", the generator wrote no change, and the generator suite was unchanged. permissions' new routes never reach Kong or clients.json (D-18).
- **CI on `02b7d87`**, read through REST (`actions/runs?head_sha=`), not `gh run`:
  - `generate` 46689252485: success. The log shows `✓ test/jit-command-path.test.ts (3 tests)`, `Test Files 20 passed (20)` and "Generated files are current (15)".
  - Also success: `compose` 46689251540, `kong` 46689252438, `fga` 46689251922, `realm` 46689251520, `repo-checks` 46689251670, `pages` 46689252656, `edge-check-lint` 46689252309, `data-check-lint` 46689251943 and `slot-recovery-lint` 46689251995.
  - `chain` 46689251768: success.
  - **`services` 46689252262: failure at workflow resolution, 0 jobs.** This is the known start-up failure (the `release.yml@v0.1.3` tag is missing and the D-13 grant is not given). The plan's second verify expects a failure at the install step, so it cannot match. This is recorded as pending, as 05-24 recorded it.

## Generated diff

- `edge-auth/clients.json`:
  - `calls` is `{ "sample": ["permissions"] }`.
  - Routes gain `POST /v1/examples/{id}/viewers` and `DELETE /v1/examples/{id}/viewers/{user}`, both for `person` callers.
- `kong/kong.yaml` has the same two routes, with the generated pre-function and post-function blocks.
- `fga/fga.mod` lists `base.fga` and `modules/sample.fga`. `fga/modules/sample.fga` is a byte copy of `services/sample/src/authz/model.fga` (`cmp` printed MOD-SAME). `fga/model.json` was created.
- `platform/index.json`: `ownedTypes.sample` is `["sample_example"]`, and `senders.permissions` is still `["sample"]`.
- `connect/sample.json`: isMine is `^(ev\.sample\..+|audit\.sample|cmd\.(permissions|sample-sink)|__debezium-heartbeat\.cdc\.sample)$`.
- `compose.services.yaml`:
  - `sample` gets `env_file ./generated/fga.env` (`required: false`), the `openfga-key` secret at `/run/secrets/chassis/openfga-key` and `client-sample` at `/run/secrets/chassis/client-secret`.
  - `sample` now waits for `edge-auth` and `permissions` to be healthy, which follows from its `uses`. OpenFGA is not a dependency.
  - `edge-auth` mounts `client-sample` at `/run/secrets/chassis/clients/sample`.
  - The top-level secret `client-sample` was added, and the hash labels changed to follow.
- `kafka/init.sh` is unchanged: `cmd.permissions` already existed from 05-24.

## Deviations from Plan

**1. [Rule 3 - Blocking] The JiT command-path test (`platform/generate/test/jit-command-path.test.ts`, not in the plan's file list).** It checks every declared command target against the committed contracts. sample now targets `permissions`, but permissions' `cmd.permissions` subscriber (and so the `svc-permissions` principal and ACL) only comes in plan 05-27. That made `sample -> permissions` fail and would have turned `generate` red. The fix adds `AWAITING_SUBSCRIBER = new Set(['permissions'])`:
- For a target in that set, the test still checks the sender acceptance, the index senders, the 30-day topic and every connector's isMine.
- In place of the subscription and ACL checks, it asserts that the subscription is absent. That assertion fails once 05-27 adds the subscriber, with the message "remove it from AWAITING_SUBSCRIBER", so the full check comes back.
- **05-27 must remove the entry.**

**2. The plan's fga.mod grep (`src/authz/model.fga`) predates 05-23's layout fix.** The CLI refuses `../services/...`, so fga.mod lists `modules/sample.fga`, and the module is a byte copy of `src/authz/model.fga`. I checked `modules/sample.fga` in its place. `contracts/sample/declarations.json` still names `src/authz/model.fga`, which is the key link the plan describes.

**3. [Rule 1] sample-owned tests updated for template v5** (`auth-config`, `faults`, `test/fixtures/main.ts`). They are listed under Copier above. Without these changes, `auth-config` fails on the required `AUTHZ__*` ids, `faults` creates fail without authz, and the test image entry still names the removed `forEvents`.

**4. `pnpm --filter ... exec` replaced by `node_modules/.bin`.** The pre-run install check needs a token. This is the same as 04-23 and 04-36.

## Checkpoints auto-resolved (D-14)

- Tracer feedback gate after Task 1: the automated verify was re-run and passed. There was no other checkpoint. No package was added: chassis-authz 0.1.7 is one of the eight published packages (05-15), installed from dev tarballs.

## Dev-only wiring (nothing committed)

- Install: `pnpm install --no-lockfile --filter sample --config.pnpmfile=.work/p5-26/pnpmfile.cjs`. It uses the 0.1.7 tarballs from `.work/chassis-tarballs-017/`. It also adds a dependency from chassis-testing to the local `@testcontainers/postgresql` stand-in at `.work/p5-26/tc-pg`, which is 05-17's stand-in with a short absolute data root, because the long `node_modules` path broke the Unix socket.
- Nothing under `.work/` and no `pnpm-lock.yaml` change was staged (T-05-69; the guard printed 0 before each commit).

## Pending

- `services` evidence: sample's `share.test.ts`, `authz.test.ts`, the conformance authz group and the faults database cases in Setpiece CI, plus sample-sink's suite. This waits on the chassis tags and Harry's D-13 grant (02-20, HARRY-ACTIONS.md). Until then, the proof is the local run above.
- 05-27: remove `permissions` from `AWAITING_SUBSCRIBER` in the JiT command-path test once the `cmd.permissions` subscriber lands.
- Host (05-31):
  - `scripts/service-secrets.mjs` must write `secrets/client-sample`.
  - fga-init must have written `generated/fga.env` before sample starts, because sample refuses to start without `AUTHZ__STORE_ID` and `AUTHZ__MODEL_ID`.
  - The Docker build of the v5 sample image has not been run.

## Needs Harry: tags

None new. `services` still needs the tags already listed in HARRY-ACTIONS.md.

## Known Stubs

None.

## Threat Flags

None beyond the register:
- T-05-68: sample's read, list, share and unshare all check through authz. In the local run, `authz.test.ts`, the seven `share.test.ts` cases and the conformance authz group passed.
- T-05-69: the guard printed 0 before each commit.
- The new Compose surface (the client secret and the openfga-key for sample) is what 05-20 and 05-22 designed.

## Self-Check: PASSED
