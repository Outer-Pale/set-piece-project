---
phase: 04-events-through-the-outbox
plan: 25
subsystem: services
tags: [sample-sink, command-subscriber, outside-transaction, kong, generator, copier]
requires: ["04-24"]
provides:
  - "services/sample-sink from template v4: command sample-sink.record.v1 rev 1, acceptsCommandsFrom [sample], subscriber sample-sink.commands on cmd.sample-sink in outsideTransaction mode"
  - "contracts/sample-sink (declarations, five schemas, asyncapi.yaml, openapi.yaml under /v1/sink/examples)"
  - "buildKong DuplicateRouteError: two services declaring the same method and path are refused"
  - "platform/index.json senders {sample-sink: [sample]}; regenerated connect, kafka, compose, pg, kong and clients files"
affects: [04-26, 04-28, 04-36]
key-files:
  created:
    - .copier-answers.sample-sink.yml
    - services/sample-sink/
    - contracts/sample-sink/
    - connect/sample-sink.json
  modified:
    - platform/generate/kong.ts
    - platform/generate/test/kong-routes.test.ts
    - platform/index.json
    - kafka/init.sh
    - compose.services.yaml
    - pg/init.sql
    - pg/hba.d/services.conf
    - kong/kong.yaml
    - edge-auth/clients.json
    - .github/workflows/compose.yml
decisions:
  - "The command's schema lives with the receiver (contracts/sample-sink/schemas/sample-sink.record.v1/1.json), as 04-32's trx.command reads it"
  - "subscriptions.ts exports subscriptionsFor(platformIndex?) rather than a constant: cmd. topics need the index (04-15), and service.start() refuses to start without it (P-13)"
  - "Duplicate-route check ignores path parameter names: /v1/x/{id} and /v1/x/{key} are the same route"
status: complete
completed: 2026-12-01
plan_head_before: 886ded66f85bebcea383970d298330c72148c994
plan_head_after: 3c5e1b0dc44dffa92507f591b1a435d9839b6d35
actuals:
  tokens: 22000
  tasks: 2
  commits: 3
---

# Phase 4 Plan 25: The command-subscriber fixture sample-sink Summary

`sample-sink` exists as a second copy of template v4. It declares one command, `sample-sink.record.v1` (`{ exampleId: uuid, note }`), accepts commands only from `sample`, and subscribes as `sample-sink.commands` to `cmd.sample-sink` in `outsideTransaction` mode; its handler records success with `commit()`. The generator now refuses duplicate method and path across services, and the platform files carry sample-sink's database, migrate and connector containers, topic and ACLs. Status is **partial**: the Docker-backed proofs and the `services` workflow cannot run yet (see Pending).

## Commits (branch claude/out-197-phase-4, pushed)

- `45fdec2` feat(04): sample-sink, the command subscriber fixture, and a generator refusal for duplicate routes (Task 1)
- `c68a722` feat(04): regenerate platform files for sample-sink (Task 2)
- `3c5e1b0` fix(04): give the compose check a dummy image for sample-sink (Task 2, found by CI)

## Checks run

- Red then green: `kong-routes` test `refuses duplicate method and path, naming both services` failed before `DuplicateRouteError` existed, then passed; the same-method-different-path case passes. `vitest run kong`: 34 passed.
- `tsc --noEmit -p tsconfig.json` and `eslint .` in `services/sample-sink`: clean. `vitest run migrations schemas`: 2 passed.
- `platform/generate` vitest: 179 passed, 9 skipped; only the Docker-only `pg-init.test.ts` fails (as in 04-23/04-24).
- `node platform/generate/main.ts --check`: "Generated files are current (11)".
- `jq -e '.senders["sample-sink"] == ["sample"]' platform/index.json`: true. `contracts/sample-sink/schemas/sample-sink.record.v1/1.json` exists. `jq -e '.events.subscriptions[0].mode == "outsideTransaction"'` on the declarations: true. `grep -c "/v1/sink/examples" contracts/sample-sink/openapi.yaml`: 2. `grep -c "sample-sink-connector:" compose.services.yaml`: 2 (the service entry and the reference in `depends_on`). `grep "cmd.sample-sink" kafka/init.sh` shows `topic cmd.sample-sink 1 retention.ms=2592000000`, `svc-sample-sink` Read and Describe on that topic and Read on group prefix `sample-sink.`, no Write ACL.
- CI on `3c5e1b0` (read through REST, `actions/runs?head_sha=`): `generate` 46628379953, `compose` 46628379847, `kong` 46628379936, `realm` 46628380162, `repo-checks` 46628379783, `edge-check-lint` 46628379738, `data-check-lint` 46628379778, `slot-recovery-lint` 46628379911: all success. `services` 46628380005: failure at workflow resolution, 0 jobs (known: `release.yml@v0.1.3` tag missing). On the earlier commit `c68a722`, `compose` 46628107361 failed (see deviation 2).
- The plan's `gh run list` verify was replaced with REST once, as the brief says.

## Local diffs from template v4 in sample-sink (keep on recopy)

- `src/routes/example.ts`, `test/conformance.test.ts`, `test/events.test.ts`, `test/example.test.ts`: every `/v1/examples` is `/v1/sink/examples`.
- `src/events/commands.ts` (new): `recordCommand` (type, major 1, rev 1, plain JSON Schema 2020-12 object, `exampleId` uuid and `note` both required) and `COMMAND_SENDERS = ["sample"]`.
- `src/events/example.ts`: `events({...})` gained `commands: [recordCommand]`, `acceptsCommandsFrom`, and the `sample-sink.commands` subscription declaration (mode `outsideTransaction`, topic `cmd.sample-sink`). The plan said `db.ts`; the `events(...)` call lives here, and `db.ts` only imports `ev`.
- `src/subscriptions.ts` (service-owned file): `subscriptionsFor(platformIndex?)` returns the `sample-sink.commands` subscription with one `outsideTransaction` handler that calls `commit()`. Schemas dir is `/app/contracts/sample-sink/schemas` in the image, else the repository's `contracts/sample-sink/schemas`.
- `src/main.ts`: takes `platformIndex` from `service.start()` and passes `subscriptionsFor(platformIndex())`. `src/redrive-wiring.ts`: `subscriptionsFor().flatMap(...)`.
- `Dockerfile`: one `COPY --from=build /repo/contracts/sample-sink/schemas /app/contracts/sample-sink/schemas` line, as 04-24 did for sample. It has no `test` stage and no `rm -rf /out/test` (those are sample's own local diffs from 02-17).
- `contracts/sample-sink/package.json`: `files` is `["declarations.json", "schemas"]`, as the plan asked.
- Not copied from sample: `src/testing/faults.ts`, `0002_testing_effects.sql`, the `testing` config block and `test/fixtures`; sample-sink has no fault switches.

## Deviations from Plan

**1. [Rule 3 - Blocking] Subscription shape.** As in 04-24, the runtime shape is `{ subscriber, topics, platformIndex, handlers: [{ mode, topic, type, schemas, handle }] }`, and the declaration goes in `events({ subscriptions })`. `platformIndex` comes from `service.start()`, so `subscriptions.ts` became a function.

**2. [Rule 1 - Bug] `.github/workflows/compose.yml` needed `IMAGE_SAMPLE_SINK`.** Not in the plan's file list. The compose check interpolates `${IMAGE_SAMPLE_SINK:?}` and failed ("required variable IMAGE_SAMPLE_SINK is missing a value", run 46628107361); one dummy variable line fixed it (run 46628379847).

**3. `.github/workflows/services.yml` unchanged.** Its `changed` job lists `services/*/` itself, so `services/sample-sink` is in the matrix without an edit. The `kysely-types` job stays sample-only: sample-sink's `src/db-types.ts` is the template's, from the same `0001_init.sql`.

**4. Packages.** `pnpm install` ran with the dev-only 0.1.6 tarballs (`.work/chassis-local-016.pnpmfile.cjs`); `pnpm-lock.yaml` and `.work/` are not staged. `pnpm platform:generate` printed a 401 from the pre-run install check, then ran the generator; `npm_config_verify_deps_before_run=false` was set for the other commands.

## Checkpoints auto-resolved (D-14)

None.

## Closed in CI (7 Dec 2026)

The pending items below were blocked only on the `services` workflow, which now runs. Status moved from partial to complete; the host proofs were never this plan's and stay with 04-28 and 04-29.

Every workflow on `8531bca` (chassis 0.1.11) is green: `services` run [47921823644](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921823644), `generate` [47921822958](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921822958), `compose` [47921822986](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921822986), `chain` [47921822960](https://github.com/Outer-Pale/set-piece-project/actions/runs/47921822960). Read from the job logs on 7 Dec 2026 by REST (`actions/jobs/<id>/logs`).

- `checks (sample-sink)`: Test Files 5 passed (5), Tests 32 passed (32): `events.test.ts` (6), `example.test.ts` (6), the 18 `conformance: sample-sink` checks, `schemas.test.ts` and `migrations.test.ts`.
- `contract-gates (sample-sink) / image`: the sample-sink image built in Docker (`ghcr.io/outer-pale/sample-sink@sha256:2107d9f977f34cb753350b9ed1d1dedfb00119c8920bc4bf99eddac0ccf67994`, not published).
- Still host-only, owned by 04-28 and 04-29: `outside-transaction-on-compose` and the sender check against the real index. The 04-33 known gap (`OUTSIDE_NOT_RETRIABLE`) stays a review item in HARRY-ACTIONS.md.

## Pending (as written on 1 Dec)

- sample-sink's database tests (`example`, `conformance`, `events`) were not run: no Docker here, and the `services` workflow cannot start until the chassis tags and the D-13 grant exist (02-20, HARRY-ACTIONS.md). Not proven.
- Not proven here: the Docker build of the sample-sink image; the host proof that a command from sample reaches the handler outside a transaction and its inbox row is committed (`outside-transaction-on-compose`, plans 04-28 and 04-29); the sender check dropping an undeclared sender against the real index (04-28).
- Known gap carried from 04-33: the retry timer and `redrive` do not run outside-transaction handlers (`OUTSIDE_NOT_RETRIABLE`). A parked sample-sink record cannot be redriven; `discard` works. Host tests must use sample for redrive.
- `svc-sample-sink` and sample-sink's database secrets are made by `scripts/kafka-secrets.mjs` and `scripts/db-secrets.mjs` on the host; nothing here ran them.
- Sample does not send the command yet: plan 04-36.

## Needs Harry: tags

None from this plan. The tags already in HARRY-ACTIONS.md still gate `services`.

## Known Stubs

None. The `record` handler only commits, by design (D-29).

## Threat Flags

None new. T-04-72: `acceptsCommandsFrom` is exactly `["sample"]` in the declarations and `platform/index.json` (jq checks above); the host test is 04-28. T-04-73: the payload schema is checked by `trx.command` against this service's own schema before the insert (04-32). T-04-74: `DuplicateRouteError` test, and the Kong routes are under `/v1/sink/examples`.

## Self-Check: PASSED

- Commits `45fdec2`, `c68a722` and `3c5e1b0` are on `origin/claude/out-197-phase-4`; `git rev-list --count 886ded6..HEAD` printed 3 before this SUMMARY.
- `services/sample-sink/src/subscriptions.ts`, `contracts/sample-sink/schemas/sample-sink.record.v1/1.json`, `connect/sample-sink.json` and `platform/index.json` exist.
