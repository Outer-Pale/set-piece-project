---
phase: 05-permissions
plan: 24
subsystem: services
tags: [permissions, template-v5, copier, chassis-0.1.7, chassis-authz, contract, generator, AUTHZ-04, AUTHZ-02]
requires: ["05-15", "05-17", "05-22"]
provides:
  - "services/permissions from template v5 (chassis a8f1d79): relationship_version (the D-21 version store) and the relationships aggregate, both tenant-led with RLS enabled and forced"
  - "permissions events permissions.relationship.granted.v1 / .revoked.v1 (state, ev.permissions.relationship), command permissions.grant.v1 from chassis-authz, acceptsCommandsFrom [sample]"
  - "contracts/permissions: declarations, five schemas (incl. the grant command), bodies/grants.v1.json and bodies/revokes.v1.json, asyncapi.yaml, openapi.yaml (no paths yet)"
  - "scripts/authz-contract-check.mjs (D-16, P-12), run in services.yml after install"
  - "Setpiece catalog on chassis 0.1.7 with @outer-pale/chassis-authz"
  - "Regenerated platform files: permissions database and roles, permissions-migrate, permissions-connector, connect/permissions.json, topics, senders.permissions [sample]"
affects: [05-25, 05-26, 05-27, 05-28]
key-files:
  created:
    - .copier-answers.permissions.yml
    - services/permissions/ (migrations/0001_init.sql, src/events/relationship.ts, src/db.ts, src/config.ts, src/main.ts, src/routes/index.ts, src/db-types.ts, test/authz/base.fga, test/migrations.test.ts, test/schemas.test.ts)
    - contracts/permissions/
    - scripts/authz-contract-check.mjs
    - scripts/test/authz-contract-check.test.mjs
    - connect/permissions.json
  modified:
    - pnpm-workspace.yaml
    - .github/workflows/services.yml
    - .github/workflows/compose.yml
    - compose.services.yaml, pg/init.sql, pg/hba.d/services.conf, kafka/init.sh, platform/index.json
    - contracts/{sample,sample-sink,edge-auth}/declarations.json (chassisVersion 0.1.7 only)
decisions:
  - "tenant_id is text, not uuid: chassis conformance TN-1 and chassis-db's trx.change both require text compared with current_setting('chassis.tenant_id')"
  - "The grant command is checked byte for byte against the installed copy rendered the way `chassis declarations export` writes it (sorted keys, two-space indent), since services.yml requires contracts/permissions/schemas to equal the export; the two bodies are compared byte for byte as shipped"
  - "The openfga-key is not declared in permissions' `secrets`: the generator reserves that name and already mounts it for permissions at /run/secrets/chassis/openfga-key"
  - "permissions declares no `uses` and no `calls`; its routes list is empty until 05-25"
status: complete
completed: 2026-12-01
commits: 4
plan_head_before: 91fd2f48b9f5752fbfdd7289753ca78bdcfa1b42
plan_head_after: 2b8ef5b6ff4e27b2942f1ab35662d7690b764666
actuals:
  tokens: 24000
  tasks: 3
  commits: 4
requirements-completed: []
---

# Phase 5 Plan 24: The permissions service from template v5 Summary

`permissions`, the only writer of relationships, now exists in Setpiece. It was rendered from template v5 on chassis 0.1.7 and has its own database with the D-21 version store `relationship_version` and the `relationships` aggregate. It declares its two relationship events and accepts the `permissions.grant.v1` command from `sample`. Its contract carries chassis-authz's wire schemas, and a new CI check fails if they drift. The platform files now include its database, migrate container, connector and topics. Status is **partial**: `services` still cannot start in CI (known: chassis tags and the D-13 grant), so the service's own tests and the contract check have not run in Setpiece CI.

## Commits (branch claude/out-198-phase-5, pushed)

- `7f56d2a` feat(05): the permissions service from template v5 on chassis 0.1.7 (Task 1)
- `db72451` test(05): failing tests for the authz contract check (Task 2, RED)
- `1b94850` feat(05): the D-16 authz contract check, run in services.yml (Task 2, GREEN)
- `2b8ef5b` feat(05): the permissions service, its table and contract (Task 3)

## Copier

`uvx --from copier==9.19.1 copier copy --defaults --data name=permissions --data target=platform --data schema_base=https://outer-pale.github.io/set-piece-project /home/user/chassis/template .` from the shared chassis checkout, fast-forwarded to main a8f1d79 (template v5). It wrote `.copier-answers.permissions.yml`.

Local diffs from template v5 (keep them on a recopy):
- Removed: `src/authz.ts`, `src/authz/` (model.fga, model.test.fga.yaml), `src/events/example.ts`, `src/routes/example.ts`, `test/{authz-rig,authz,share,example,events,conformance}.test.ts`, `test/authz/fga.mod`, and the example and refusal schemas under `contracts/permissions/schemas`. permissions checks nothing, so it registers no `authz()`.
- Kept `test/authz/base.fga`, byte-identical to `fga/base.fga` (`cmp` printed BASE-SAME). The generator's check passes, as the brief asks.
- `src/events/relationship.ts` (new): the aggregate `relationship`, the two state events with payload `{object, relation, subject, version}`, the command `permissions.grant.v1` (schema read from `PERMISSIONS_SCHEMAS_DIR`) and `COMMAND_SENDERS = ["sample"]`.
- `src/db.ts`: `relationships = defineAggregate({ type: "relationship", table: "relationships" })`, with only the events extension.
- `src/config.ts`: `auth`, `db`, `authz` (AuthzSettings) and `outbound` (OutboundSettings). There is no `uses`.
- `src/main.ts`: no `uses`, no `authz`, and `startEvents` with the empty subscriptions.
- `src/routes/index.ts`: an empty list. `/v1/grants` and `/v1/revokes` come in 05-25.
- `package.json` `db:types` includes `public.relationship*`. `src/db-types.ts` was regenerated with kysely-codegen 0.20.0 against a local Postgres 16 cluster in `.work/p5-24/` (git-ignored, now stopped).
- `contracts/permissions/package.json` `files` is `["declarations.json", "schemas", "bodies"]`.

## The table (D-21)

`migrations/0001_init.sql`:
- `relationship_version (tenant_id text, object, relation, subject, version bigint, op text check in ('grant','revoke'))`, with primary key `(tenant_id, object, relation, subject)`.
- `relationships (tenant_id text, id uuid, version bigint default 1, object, relation, subject)`, with primary key `(tenant_id, id)`. There is no id default, because 05-25 sets it to UUID v5 of the tuple.
- Both tables enable and force RLS and have the template's `tenant_isolation` policy.

A local probe on Postgres 16, as a non-owner `permissions_app` role:
- The guarded upsert at version 2 (grant) then version 1 (revoke) left `2 | grant`.
- Another tenant's transaction saw 0 rows.

## Checks run

- Task 1 verify: `tsc --noEmit` and `eslint .` were clean for permissions, and the plan's `jq -e` on `contracts/permissions/declarations.json` printed `true`. `vitest run` (migrations and schemas gates) gave 2 files and 2 tests passed. The acceptance greps printed: primary-key line 1, `enable row level security` 2, and the `.work/`/`pnpm-lock.yaml` guard 0 before every commit.
- Tracer gate after Task 1: the plan's verify is automated, and re-running it passed, so I expanded.
- Task 2:
  - RED: all three tests failed with no script.
  - GREEN: `node --test scripts/test/authz-contract-check.test.mjs` gave pass 3, fail 0, and `node scripts/authz-contract-check.mjs` printed `AUTHZ-CONTRACT-OK` against the installed 0.1.7 tarball.
  - Mutation: one added byte in `bodies/revokes.v1.json` made it exit 1 and name the file.
  - `grep -c authz-contract-check.mjs .github/workflows/services.yml` printed 1.
- Re-exporting declarations and openapi left `contracts/permissions` unchanged. The bodies sit outside the export and the schema-gate folder.
- Catalog bump: sample, sample-sink and edge-auth all type-check and lint on 0.1.7. Their re-export changes only `chassisVersion`.
- `cmp` of the vendored declarations schema with the installed chassis-core 0.1.7 copy: identical.
- `node platform/generate/main.ts --check` printed "Generated files are current (12)".
- `platform/generate` vitest gave 214 passed and 9 skipped. Only the Docker-only `pg-init.test.ts` failed, as in earlier plans.
- CI on `2b8ef5b`, read through REST (`actions/runs?head_sha=`) instead of `gh run`:
  - `generate` 46685794977: success. Its log shows `✔ contract-equal-passes`, `✔ contract-changed-fails`, `✔ contract-missing-fails`, `ℹ pass 45`, `ℹ fail 0`, and "Generated files are current (12)".
  - Also success: `compose` 46685793928, `kong` 46685794562, `realm` 46685793966, `fga` 46685793920, `repo-checks` 46685794529, `pages` 46685795654, `edge-check-lint` 46685793855, `data-check-lint` 46685793976 and `slot-recovery-lint` 46685793899.
  - `chain` 46685794090: success.
- **services: pending on the D-13 grant (run 46685794748).** The run fails at workflow resolution with 0 jobs. That is the known startup failure: the `release.yml@v0.1.3` tag is missing, and the same happened on the previous HEAD 91fd2f4 (run 46684579156). The plan's second verify therefore cannot match its install-step branch. After the tags and the D-13 grant exist, the install job runs `node scripts/authz-contract-check.mjs`, and its log must show `AUTHZ-CONTRACT-OK`.

## Generated diff

- `pg/init.sql` and `pg/hba.d/services.conf`: database `permissions` with roles `permissions_owner`, `_app` and `_cdc`, one hba line each.
- `compose.services.yaml`:
  - `permissions` (image `${IMAGE_PERMISSIONS:?}`) has `env_file ./generated/fga.env` (required false), the `openfga-key` secret at `/run/secrets/chassis/openfga-key`, the db password, and the platform index mount. It has no client-secret, since its `calls` is empty.
  - Also added: `permissions-migrate`, `permissions-connector`, the pg-init-services scram mounts, the `permissions_cdc` secret for Connect, and the top-level secrets.
  - Changed hash labels follow from the above.
- `connect/permissions.json`: slot `cdc_permissions`. isMine is `^(ev\.permissions\..+|audit\.permissions|__debezium-heartbeat\.cdc\.permissions)$`.
- `kafka/init.sh` adds topics `ev.permissions.relationship` (3 partitions), `audit.permissions`, the heartbeat topic with its connect-producer ACL, and `cmd.permissions` (30 days). There is no `svc-permissions` user or ACL yet, because permissions subscribes to nothing until 05-27.
- `platform/index.json`: `senders.permissions = ["sample"]`. `ownedTypes` is unchanged (`{}`).
- `kong/kong.yaml` and `edge-auth/clients.json` are unchanged: permissions has no routes yet, and its routes are never written into Kong (D-18).

## Deviations from Plan

**1. [Rule 1 - Bug] `tenant_id text`, not `uuid`.** The plan says `tenant_id uuid not null`. chassis conformance TN-1 fails any tenant table whose `tenant_id` is not `text not null`. chassis-db's `trx.change` and `trx.create` compare and insert `current_setting('chassis.tenant_id')`, which is text. A uuid column would fail conformance and every aggregate write. sample's table uses text too.

**2. [Rule 3 - Blocking] The grant command is compared in export form.** `chassis declarations export` writes `contracts/permissions/schemas/permissions.grant.v1/1.json` with sorted keys. services.yml fails when the committed contract differs from the export. The chassis-authz file is in authoring order, so the two cannot be byte-equal as shipped. The check therefore renders the installed copy the way the export does and compares that byte for byte. Any change in content still fails, and the test covers it. The bodies are compared exactly as shipped.

**3. [Rule 3] `openfga-key` is not in `secrets`.** The generator reserves the name (05-22) and refuses a declared secret of that name. It already mounts the key for `permissions`.

**4. [Rule 3] services.yml moved from 0.1.6 to 0.1.7.** The readability and lockfile checks both move, and `authz` is now in the lockfile check. Without this, the catalog bump would fail the lockfile check.

**5. [Rule 1] The other services' `contracts/*/declarations.json` were re-exported.** Only `chassisVersion` changed, to 0.1.7, because the export-and-diff step would otherwise fail for sample, sample-sink and edge-auth (the same thing happened in 04-23).

**6. [Rule 1] `.github/workflows/compose.yml` gained a dummy `IMAGE_PERMISSIONS`.** It is not in the plan's file list, but the config check needs every `${IMAGE_*:?}` set (as in 04-25). The compose run is green.

**7. `test/authz/fga.mod` dropped and `base.fga` kept.** permissions has no model module, so the template's fga.mod would name a file that does not exist.

## Checkpoints auto-resolved (D-14)

- Tracer feedback gate after Task 1 (automated verify, re-run, passed). No other checkpoint. No package was added: chassis-authz 0.1.7 is one of the eight published packages (05-15), installed from dev tarballs.

## Dev-only chassis wiring (nothing committed)

- `.work/chassis-tarballs-017/` holds the eight 0.1.7 tarballs, copied from `.work/p5-17/tgz`. `git diff 4eb8b89 a8f1d79 -- packages` is empty, and the authz `schemas/` in the tarball equal the chassis checkout's.
- `.work/chassis-local-017.pnpmfile.cjs` was copied from the 0.1.6 one.
- Install: `pnpm install --no-lockfile --config.pnpmfile=.work/chassis-local-017.pnpmfile.cjs`.
- Nothing under `.work/` and no `pnpm-lock.yaml` change was staged (T-05-63; guard printed 0 before each commit).

## Update 2026-12-10: services proof

The chassis tags and the D-13 grant now exist, and `services` runs on main. Run 48444002767 (push, f7648fc, 10 Dec 2026) passed: the install job printed `AUTHZ-CONTRACT-OK`, `checks (permissions)` passed (the migrations and schemas gates among them), and `contract-gates (permissions)` (verify, contract, check-test, image) passed. Status moves to complete. Conformance for permissions is still absent, as 05-25-SUMMARY records: it was never part of this plan, and it needs a read route or a chassis option for write-only services.

## Pending

- `services` named-check evidence (`AUTHZ-CONTRACT-OK` in the install log, permissions' `check`, the migrations and schemas tests, and the export diff) waits on the chassis tags and Harry's D-13 grant (02-20, HARRY-ACTIONS.md). The `lockfile` run must also resolve the 0.1.7 packages, chassis-authz included.
- Conformance for permissions (tenancy TN-1 on both tables) has not run. The template's conformance test was removed with the example routes, because its read and change probes need a route. 05-25 adds routes. Whoever adds conformance should pass both tables.
- Docker build of the permissions image, and the host run (05-31). Not proven here (D-15).
- The host needs `scripts/db-secrets.mjs` run again for the `permissions_*` secrets.

## Needs Harry: tags

None new. `services` still needs the tags already in HARRY-ACTIONS.md (`v0.1.3` for the release.yml pin, and the rest).

## Known Stubs

- `services/permissions/src/routes/index.ts`: an empty routes list. The write path is 05-25.
- `services/permissions/src/subscriptions.ts`: an empty array. The `cmd.permissions` subscriber is 05-27.

Both are intentional and planned. Neither keeps this plan's goal (the service, table and contract exist) from being met.

## Threat Flags

None beyond the register:
- T-05-61: tenant_id leads both keys, and RLS is enabled and forced with the tenant policy. The local probe showed 0 rows for another tenant.
- T-05-62: `authz-contract-check.mjs` runs in services.yml, and its tests run in `generate`.
- T-05-63: the guard printed 0 before each commit.

## Self-Check: PASSED
