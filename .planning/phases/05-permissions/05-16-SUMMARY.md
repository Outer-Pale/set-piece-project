---
phase: 05-permissions
plan: 16
subsystem: chassis-template
tags: [template, copier, authz, openfga, owner-grant, AUTHZ-01, AUTHZ-02, RES-04, chassis-0.1.7]
requires: ["05-10", "05-11", "05-12", "05-13", "05-14", "05-15"]
provides:
  - "template v5 part 1: authz() registration, src/authz/model.fga, the owner grant on create, can_read on read, one allowed() batch on list, and no forEvents cast"
  - "template-check on chassis 0.1.7, with the authz tests and an image start with no OpenFGA reachable"
affects: [05-17, 05-24, 05-26]
key-files:
  created:
    - "chassis:template/services/{{name}}/src/authz.ts.jinja"
    - "chassis:template/services/{{name}}/src/authz/model.fga.jinja"
    - "chassis:template/services/{{name}}/test/authz.test.ts.jinja"
    - "chassis:template/services/{{name}}/test/authz-rig.ts.jinja"
    - "chassis:template/contracts/{{name}}/schemas/{{name}}.audit.refusal.v1/1.json"
  modified:
    - "chassis:template/copier.yml"
    - "chassis:template/services/{{name}}/{package.json.jinja,src/config.ts,src/db.ts,src/main.ts.jinja,src/redrive-wiring.ts.jinja,src/events/example.ts.jinja,src/routes/example.ts}"
    - "chassis:template/services/{{name}}/test/{example,events,conformance}.test.ts.jinja"
    - "chassis:template/contracts/{{name}}/{declarations.json.jinja,asyncapi.yaml.jinja}"
    - "chassis:.github/workflows/template-check.yml"
    - "chassis:.github/scripts/scratch-workspace.sh"
    - "chassis:.github/workflows/pages.yml (usage comment only)"
decisions:
  - "authz() is built twice: a registration at import (model module only, no calls) supplies declaration and eventsOptions, which defineService and events() need before config loads; openAuthz() builds the instance the routes use from the loaded settings and secrets"
  - "Relation sensitivity: can_change and can_share sensitive; tenant, owner, viewer and can_read not"
  - "The read check runs inside the read's db.tx after the select (a missing row stays 404, and a GET replay cannot skip the check)"
  - "uses = [edge-auth, permissions] with default URLs; openfga only through authz.url (Pitfall 8, R-6)"
  - "name_underscore is a derived Copier variable (when: false), not stored in the answers file"
status: complete
commits: 1
plan_head_before: 1b400fb
plan_head_after: see git log (this SUMMARY commit)
actuals:
  tokens: 30000
  tasks: 3
  commits: 1
chassis_pr: "Outer-Pale/chassis#67"
chassis_merge_sha: 24f922def1896ebbc7166645052b0bf6366c7444
template_check_run_id: 46679728459
requirements-completed: [AUTHZ-01, AUTHZ-02, RES-04]
---

# Phase 5 Plan 16: Service template v5, part 1 Summary

A service generated from the template now registers `authz()`. Its creator owns each example through `trx.grant` and can read it straight away. Another person of the same tenant gets 403, and that refusal is audited once. The list keeps only the rows one batch check allows. The service starts healthy with OpenFGA unreachable. The `forEvents` cast is gone. All code is in `Outer-Pale/chassis`. The only Setpiece file is this SUMMARY, so `commits: 1` counts Setpiece. The chassis side is one squash commit.

## Delivery

- Chassis PR #67 (Linear OUT-306) was squash-merged to main as `24f922def1896ebbc7166645052b0bf6366c7444` at 2026-12-01T15:38:14Z. The branch commits were 6fc233a (template) and f7d8c2e (workflow). Main had not moved from 4eb8b89.
- Every check passed on the first run: `template-check` 46679728459 (jobs `template` and `kysely-types`), `ci` 46679728584, `lint-workflows` 46679728485 and `pages-fixture` 46679728435.
- The template-check log (read with `gh api .../jobs/<id>/logs`, saved to `.work/05-16-template-check.log`, not committed) shows:
  - `✓ test/authz.test.ts > authz > authz: owner reads at once and another person gets 403`
  - `✓ test/authz.test.ts > authz > authz: declarations export lists calls and the permissions target`
  - `Test Files  6 passed (6)` and `Tests  34 passed (34)`
  - Every Phase 3 and Phase 4 check the loop names
  - `health: healthy` from the image started with no OpenFGA, permissions or edge-auth reachable, then `no shell in the container: ok`
  - `kysely-types: src/db-types.ts matches the migrated schema`
- The plan's checks:
  - `grep -rl forEvents template/services | wc -l` printed 0.
  - `grep -cE "uses.*openfga" .../src/config.ts` printed 0.
  - Task 3's verify (a green template-check and the PR merged) printed `TASK3-VERIFY-OK run=46679728459`.
- Local checks before the push ran on a scratch copy named `probe-svc` (hyphenated, to exercise `name_underscore`). It installed 0.1.7 tarballs packed from main 4eb8b89 and used a Postgres 16 stand-in for `@testcontainers/postgresql` with a `uuidv7()` stand-in, all under `.work/` and git-ignored. `tsc` and `eslint` were clean, and all 34 tests passed.
  - Mutation checks: deleting `trx.grant(created, ...)` failed the tracer ("expected [] to deep equally contain"). Deleting the `require` call failed it too ("expected 200 to be 403").
  - A fresh render's `contracts/` was byte-identical to what `chassis declarations export` writes.
- The worktree `/home/user/chassis-p5-16` and its local branch were removed. Deleting the remote branch `claude/05-16-template-v5` did not take (the push reported "Everything up-to-date" and the branch is still there). It is merged and harmless, and Harry can delete it.
- JiT was skipped with `jit.js skip` (the executor has no subagent tool; D-37). The PR body says so.

## Template v5 part 1 shape (05-17, 05-24 and 05-26 build on it)

- `src/authz.ts`:
  - `EXAMPLE_TYPE = "<name_underscore>_example"`, `MODEL = "src/authz/model.fga"` and `CLIENT_SECRET = "client-secret"`.
  - `relations` covers six relations. `can_change` and `can_share` are sensitive. `tenant`, `owner`, `viewer` and `can_read` are not.
  - `registration` is `authz()` built at import with an outbound client that refuses every call. It gives `declaration` to `defineService({ authz })` and `eventsOptions` to `events({...})`, and it checks the model against `relations` at import, so `declarations export` fails on a mismatch too.
  - `openAuthz({ settings, outbound?, permissionsUrl, edgeAuthUrl, key, clientSecret, logger })` builds the real instance. It creates `createOutbound` with targets `openfga`, `permissions` and `edgeAuth`, and logs one warn per breaker opening. It also creates `serviceTokens` and `authz({ ..., tokens, logger })`.
  - `access()` returns the instance the routes use. `readAuthzSecrets()` reads `/run/secrets/chassis/openfga-key` and `/run/secrets/chassis/client-secret`.
- `src/authz/model.fga`:
  - `module <u>` and `type <u>_example`.
  - `tenant: [tenant]`, `owner: [user]`, `viewer: [user]`.
  - `can_read: owner or viewer`, `can_change: owner`, `can_share: owner`.
  - There is no `extend type tenant` and no tenant intersection on `can_read`. `trx.grant` writes only the owner tuple, so an intersection would deny everything. chassis-authz already denies another tenant before it calls OpenFGA.
- `src/db.ts`: `openDb({ ..., authz? })` uses `[ev.extension, authz.extension]` (events first) and then calls `authz.useDb(db)`. `forEvents` is removed.
- `src/main.ts` follows `defineService({ uses: ["edge-auth","permissions"], events: ev.declaration, authz: registration.declaration })`, then `start()`, `openAuthz(...)`, `openDb({ authz })`, `http(...)`, and finally `startEvents({ db })` with no cast.
- `src/redrive-wiring.ts` passes `openDb(...)` directly, with no authz. A comment says a service whose handlers grant or check adds it.
- `src/config.ts` adds `authz: AuthzSettings`, `outbound: OutboundSettings` and `uses: { permissions, "edge-auth" }`, each with a default URL (`http://permissions:8080`, `http://edge-auth:8080`). The env names are `USES__PERMISSIONS__URL`, `USES__EDGE_AUTH__URL` and `AUTHZ__URL/STORE_ID/MODEL_ID`. `storeId` and `modelId` have no default, so start-up needs `generated/fga.env` or the env.
- Routes:
  - Create calls `trx.grant(created, { relation: "owner" })` after the publish.
  - Read selects `tenant_id` and calls `access().require(request, "can_read", { type, id, tenant })` inside the tx.
  - List calls `access().allowed(...)` once over the page and filters it.
  - PATCH and DELETE are unchanged. Share and unshare come in 05-17.
- Contracts:
  - `declarations.json` gains `calls: ["permissions"]`, the `authz` block, `events.commandTargets: ["permissions"]`, the audit `<name>.audit.refusal.v1`, `uses: ["edge-auth","permissions"]` and `chassisVersion` 0.1.7.
  - The new schema is `schemas/<name>.audit.refusal.v1/1.json`, and `asyncapi.yaml` gains the refusal message.
- Tests:
  - `test/authz-rig.ts` provides `startAuthzRig()`: a fake OpenFGA, a stub edge-auth (`/v1/service-tokens`) and a stub permissions (`/v1/grants`). The stub writes each grant into the fake, with the model's computed relations, because the fake has no rewrites. The example, events and conformance tests all open the database with `rig.authz`.
  - `events.test` filters `outboxOf` to `kind === "event"`, because the create's grant command shares the aggregate id.
  - `conformance.test` lets the minter's default person read tenant A's seeded rows in the fake, so the tenancy and ETag checks still read 200.
- `template-check`:
  - `CHASSIS_VERSION: 0.1.7` in both jobs, and chassis-authz in the scratch catalog.
  - The new files are in the list, and the two authz test names are required.
  - Greps check for `type probe_example`, for `calls`, `commandTargets` and no `openfga` in `uses` (with jq), for no `uses.*openfga`, and for no `forEvents`. The refusal schema must exist.
  - The image must carry `/app/src/authz/model.fga`. The run step mounts dummy `openfga-key` and `client-secret` files, sets `AUTHZ__*` and `USES__*` to `.invalid` hosts, and still reaches `healthy`.

## Deviations from Plan

**1. [Rule 3 - Blocking] `authz()` is built twice (registration and runtime).** The brief says to spread `...authz.eventsOptions` into `events(...)` and pass `authz.declaration` to `defineService`. Both are needed at import, before `service.start()` loads the config that `authz()` needs (OpenFGA URL, store and model ids, the key, the outbound client and the tokens). The chassis gives no way to build `authz()` later. So the template builds a call-free `registration` from the model alone for the two static fragments, and `openAuthz()` builds the serving instance after start-up. The other option was to copy the two constants (`refusalAuditType(name)`, `PERMISSIONS_SCHEMAS_DIR`) into the template. I rejected it because they would drift from chassis-authz.

**2. [Rule 3 - Blocking] A shared test helper `test/authz-rig.ts` (not in the plan's file list), and edits to `example`, `events` and `conformance` tests.** Once read, list and create go through authz, every test that builds the app needs a fake OpenFGA and stub permissions and edge-auth.

**3. [Rule 3 - Blocking] Regenerated contracts (`declarations.json.jinja`, `asyncapi.yaml.jinja`, the refusal schema).** The existing template-check diff steps fail unless the committed contract equals the export.

**4. The plan's first and third verify greps** expect vitest's per-file summary line (`✓ test/authz.test.ts (2 tests)`). template-check runs the verbose reporter, which prints one `✓` line per test instead. The two per-test lines above, `Tests 34 passed (34)` and the workflow's own required-name loop prove the same thing. I read CI through REST `gh api`, not `gh run`.

**5. `name_underscore` is a derived Copier variable (`when: false`)**, as the plan allowed. It is not written to `.copier-answers.<name>.yml`, so a `copier recopy` re-derives it.

**6. Tracer gate.** Both template tasks were written and checked locally first. One push and one CI run proved the tracer case and the rest together, before the merge. The template and the workflow are two branch commits, squashed into one.

**7. `pages.yml`'s usage comment now names v0.1.7**, per 05-15's note. It is a comment only.

## Checkpoints auto-resolved (D-14)

None. The plan has no checkpoint and adds no package. chassis-authz is one of the eight published 0.1.7 packages (05-15).

## Needs Harry: tags

This session cannot create tags. Template v5 is completed by 05-17, which adds the `template-v5` line to HARRY-ACTIONS.md at its own merge SHA. This part's merge commit, for the record, is `24f922def1896ebbc7166645052b0bf6366c7444` on `Outer-Pale/chassis`. The tag does not belong here.

## Pending

- 05-17: the model test (`fga model test`), share and unshare, and the authz conformance group. The rig's stub permissions answers `/v1/grants` only. 05-17 adds `/v1/revokes`.
- 05-24 and 05-26 (`permissions` from v5, `sample` on v5):
  - Commit `fga/modules/<svc>.fga`, `fga/fga.mod` and `fga/model.json` (05-23).
  - Supply `AUTHZ__STORE_ID` and `AUTHZ__MODEL_ID` through `generated/fga.env` (05-22).
  - Mount `client-secret` and `openfga-key` (05-22's Compose already does).
- Host evidence: none in this plan (D-15).
- The remote branch `claude/05-16-template-v5` is still on GitHub, merged, and can be deleted.

## Known Stubs

None. The `registration` instance is intentionally call-free (deviation 1). Any call through it throws "the authz registration makes no calls: use access()".

## Threat Flags

None beyond the plan's register:
- T-05-39 (a read without a check): read calls `require`. The tracer's 403 case and the mutation check prove it.
- T-05-40 (OpenFGA as a start-up dependency): there is no `openfga` in `uses`, template-check greps for that, and the image reaches `healthy` with OpenFGA unreachable.

## Self-Check: PASSED

- PR #67 merged (`merged_at` 2026-12-01T15:38:14Z), and `24f922d` is on Outer-Pale/chassis main.
- template-check run 46679728459 succeeded with both authz test lines.
- `/home/user/set-piece-project/.planning/phases/05-permissions/05-16-SUMMARY.md` was written.
