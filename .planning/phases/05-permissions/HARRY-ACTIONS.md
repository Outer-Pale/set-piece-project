# Phase 5: actions and notes for Harry

Seeded by plan 05-18 during the unattended run of 2 Dec 2026. Later plans (05-15, 05-17, 05-31, 05-32) add to it as they land; they append to its sections and do not recreate it. Source of the stops: CONTEXT D-39. Phase 5 has no gate.

## Needs Harry (stops, D-39)

Host (plan 05-31):
- Make `harry-msi-server` available for the Phase 5 host run (branch `claude/out-198-phase-5` checked out under `/opt/stacks`, Phase 1's stack up). The host also needs a way to pull `ghcr.io/outer-pale/setpiece-init` (see Phase 4's list: a `read:packages` login or a public package).

Rulings and confirmations (plan 05-32):
- **AUTHZ-05 ruling (D-27):** accept §4.5b through OUT-5, or waive it. OUT-5 is archived in Linear, so a waiver may be the only route. Plans 05-34 to 05-37 are blocked and run only if you accept §4.5b. The other five Phase 5 requirements do not wait on it.
- **Refusal audit type (D-11):** confirm `<svc>.audit.refusal.v1`.
- **Command and event types (D-17):** confirm the command `permissions.grant.v1` on `cmd.permissions` and the events `permissions.relationship.granted.v1` and `permissions.relationship.revoked.v1` on `ev.permissions.relationship`. `ce_type` values are permanent once an event carries them.
- **Store name (D-30), for review:** `setpiece`. Renaming it later makes `fga-init` create a new, empty store and leaves the tuples behind.

Carried from Phase 2 (D-13 grant), still open:
- Give `Outer-Pale/set-piece-project` read access on the eight chassis packages (Phase 2 D-13 grant: package settings, "Manage Actions access"). Without it the `services` and `authz` workflows stop at the install step, and every Setpiece proof that needs chassis packages stays pending.
- **Done (confirmed 6 Dec 2026):** the `lockfile` run 47593182288 resolved the workspace from GitHub Packages with `GITHUB_TOKEN` (489 packages, all eight chassis packages at 0.1.8) and committed `pnpm-lock.yaml` (`b89fd32`). The earlier install failures were `ERR_PNPM_NO_LOCKFILE`: the workspace lockfile had never been resolved, because the resolver's only run was before the grant (403).

## Tags

This session cannot create tags, so each entry carries the tag name and the exact commit SHA. Run in a checkout of `Outer-Pale/chassis`. Plans 05-15 (chassis 0.1.7) and 05-17 (template v5) fill this section; nothing in Phase 5 depends on a tag (D-34).

- Chassis 0.1.7 (plan 05-15): `git tag v0.1.7 4eb8b89ea1aa46c47e5e8676efbf12dc1e5639fb && git push origin v0.1.7` (chassis main, squash merge of PR #66; packages published by publish run 46677103620)
- Template v5 (plan 05-17): `git tag template-v5 a8f1d7956cf4377fa54e072c173147534eb5fe37 && git push origin template-v5` (chassis main, squash merge of PR #68; template-check run 46683122987)
- Chassis 0.1.8 (OUT-328, the service token header fix): `git tag v0.1.8 17549568d9ffa9119a9beb463033c968d529c1b7 && git push origin v0.1.8` (chassis main, squash merge of PR #70; packages published by publish run 46707708721). Setpiece's `services` workflow now checks 0.1.8.
- Earlier tags (`v0.1.3` to `v0.1.6`, `template-v4` and the Phase 2 and 3 ones) are listed in the earlier phases' files; `services` needs them.
- **Done 3 Dec 2026:** Harry pushed all 13 tags (`v0.1.0`, `v0.1.2` to `v0.1.8`, `template-v1` to `template-v5`); each was checked against its SHA on GitHub. `v0.1.8` was re-pushed alone so `base-image.yml` ran (a push of more than three tags starts no workflows): run 47133391858 built, signed and attested `ghcr.io/outer-pale/chassis-base@sha256:c28435683f9605cf596c785ee8b142396a652a0198203772f6b9e1e03c23c1a4`, now public. Chassis PR #71 moved the template and the release fixture onto it.
- Still to tag: `template-v6` at `fd28c97385b35bee86697eec33a28c6d4acdec45` (chassis main, squash merge of PR #71). Services pick it up at their next `copier update`.

## For review (one-way and costly)

Each one is recorded in 05-CONTEXT.md; the items below are costly to change once code and published names depend on them.

- **D-05:** the outbound client lives in `chassis-core` (undici and cockatiel), with the retry, budget and bulkhead rules.
- **D-08:** the package direction: `chassis-authz` depends on `chassis-core`, `chassis-db`, `chassis-events` and `chassis-http`, never the reverse. It is in every service's `package.json` and the template.
- **D-11:** the refusal audit type `<svc>.audit.refusal.v1` (also a stop above).
- **D-16:** the wire contract: `chassis-authz` owns the grant command schema and the `/v1/grants` and `/v1/revokes` bodies; `contracts/permissions/` carries copies, and CI fails if they differ.
- **D-17:** the type names (also a stop above).
- **D-20:** type ownership: each service owns types starting with its own name in underscore form; the generator fills `ownedTypes` and `permissions` refuses a foreign type.
- **D-21:** the plain versioned store in `permissions` before OUT-5, without the §4.5b lock.
- **D-27:** the AUTHZ-05 handling (also a stop above).
- **D-30:** the store name `setpiece` (also a stop above).
- **Release age (Harry, 7 Dec 2026):** `@outer-pale/*` is in `minimumReleaseAgeExclude` in the root `pnpm-workspace.yaml`, so a chassis release is installable the same day (chassis ADR 0019 19.7). The cost: a bad chassis publish reaches services with no 3-day buffer, so a chassis release is trusted on its own CI.

## Reconcile with Phase 1

Phase 1 is not on this branch. When it merges, check these against its real files:

- The `fga-init` Compose entry (plan 05-23 writes it): image `${IMAGE_INIT}`, `entrypoint: ["/usr/local/bin/fga-init.sh"]`, the `fga/` directory mounted read-only at `/fga`, `./generated` mounted at `/generated` and writable by user 65532, `/tmp` writable (the script runs `fga` from a fresh `mktemp -d`), the key mounted at `/run/secrets/openfga-key`, and a Compose profile so only `scripts/up` step 2 runs it.
  Proven in CI by plan 05-23 (`fga` workflow, `platform/chain/ci/compose.chain.yaml`). The entry the stand-in runs, which `compose.base.yaml` needs:

  ```yaml
  fga-init:
    image: ${IMAGE_INIT:?}
    entrypoint: ["/usr/local/bin/fga-init.sh"]
    restart: "no"
    profiles: ["fga"]
    depends_on:
      openfga: { condition: service_healthy }
    environment:
      FGA_API_URL: http://openfga:8080
      FGA_MOD: /fga/fga.mod            # the stand-in mounts its tree at /w, so it sets /w/fga/fga.mod
      FGA_MODEL_JSON: /fga/model.json  # likewise /w/fga/model.json
    secrets:
      - { source: openfga-key, target: /run/secrets/openfga-key }
    volumes:
      - ./fga:/fga:ro                  # includes fga/modules/*.fga (the CLI refuses ../ paths)
      - ./generated:/generated         # writable by uid 65532
  ```

  The stand-in's OpenFGA uses a Postgres datastore behind its own `openfga-migrate` since plan 05-29 (the memory datastore came back empty after a restart). The host's OpenFGA uses a Postgres datastore behind `openfga-migrate` (Phase 1); `fga-init` only needs its HTTP URL and the preshared key file, so nothing else changes. The OpenFGA healthcheck that worked in CI is `["CMD", "/usr/local/bin/grpc_health_probe", "-addr=localhost:8081"]`.
- `fga/modules/<svc>.fga` are generated copies (plan 05-23): the real fga CLI refuses `../` in `fga.mod`, so the generator copies each service's model module there; `node platform/generate/main.ts --check` covers them.
- `scripts/up` step 2 runs `fga-init` only when `fga/fga.mod` exists (D-01).
- `secrets-init` creates an empty `generated/fga.env` (so `env_file` has a file on a first run) and calls `scripts/service-secrets.mjs` (plan 05-20).
- The OpenFGA key file name `openfga-key` (RESEARCH A6): if Phase 1's secret has another name, change `FGA_KEY_FILE`'s default or the Compose entry's mount, not both.
- `scripts/authz-check` (plan 05-30) assumes these host names; set the variable if Phase 1 differs. Kong's certificate `secrets/kong-tls.crt` (`EDGE_CACERT`), the test password `secrets/keycloak-test-password` (`EDGE_TEST_PASSWORD_FILE`), edge-auth's key file `secrets/edge_auth_signing_key` (`EDGE_AUTH_SIGNING_KEY_FILE`), the Postgres superuser secret `/run/secrets/postgres_password` in the postgres container (`PG_SUPERUSER_SECRET`), `generated/fga.env` (`FGA_ENV_FILE`), and the Compose service names `permissions`, `sample`, `sample-sink`, `edge-auth`, `postgres`, `fga-init`.
- The host realm must be imported from the current `keycloak/realm.test.json`: plan 05-30 added the second dev-tenant user `test-dev-2` (same test password), which the host authz tests use as their second person.

## Gaps found during the run (not in any plan)

Each is recorded where it was found; none blocks the draft PR. They need a follow-up plan or your call.

- **Final refusals outside the live consumer loop** (05-09, 05-11): the retry timer, `redrive` and outsideTransaction handlers still treat a `FINAL_REFUSAL` as an ordinary failure, so such a record would park instead of being marked handled. permissions' subscriber (05-27) refuses without throwing, so it is not affected today. Needs a small chassis plan.
- **No conformance test for `permissions`** (05-24, 05-25): `conformance()` needs a read route with an ETag, and permissions has only `POST /v1/grants` and `POST /v1/revokes`. Either add a read route or a conformance mode for write-only services.
- **`testcontainers` is not declared** (05-27, `deferred-items.md`): chassis-testing loads it lazily and no Setpiece service declares it, so the first `services` run after the D-13 grant may fail with "Cannot find package 'testcontainers'" in the Kafka and Postgres container tests.
- **Test stubs accept any header** (OUT-328): the template's `authz-rig.ts.jinja` stub and `services/sample/test/authz-rig.ts` accept any token header, which is why the wrong-header bug reached 0.1.7. The template also still names 0.1.7 in `template-check.yml`, `pages.yml` and `declarations.json.jinja`. A template v6 change should fix both.
- **`platform/e2e/edge-to-sample.test.ts` is stale** (05-28): run locally, sample exits at start-up; it was moved to the vitest project `local`, not fixed.
- **Chain job Kafka deaths** (05-29; fixed 7 Dec 2026): Kafka was killed for memory at its 1 GB `mem_limit` when a test ran a Kafka CLI in its container. The limit is now 1536m in `platform/chain/ci/compose.chain.yaml`, set on Phase 4 and merged up.
- **Commands never reached their consumer** (fixed 7 Dec 2026 in chassis 0.1.11, Outer-Pale/chassis#75): Debezium writes a command's null `ce_aggregateversion` and `ce_causationid` as headers with no value; chassis-events threw on them and retried each record in place forever, silently. 0.1.11 reads them as absent and requires `aggregateversion` on events only (chassis ADR 0012, required per kind). Phase 4 keeps its own chassis pin, so `sample-sink` there still has the bug until Phase 4 moves to 0.1.11 or later.
- **The template starts the consumer with no logger**: `template/services/{{name}}/src/main.ts.jinja` calls `startEvents` without `logger`, so a generated service's drops, parks and retries are silent. Setpiece's three services now pass an adapter (`loopLogger` in each `src/main.ts`); the template needs the same in v6.
- **Merged remote branches** on `Outer-Pale/chassis` (`claude/05-14-…`, `claude/05-15-…`, `claude/05-16-…`, `claude/05-17-…` and the OUT-328 branches): this session's proxy refuses branch deletion; delete them if you like.

## After the OUT-198 merge

- Re-prove the init image identity at `refs/heads/main` (as for Phase 4, E7-G-8): run `init-image` on main and `cosign verify` with `.../init-image.yml@refs/heads/main`. During the phase the identity ends in `@refs/heads/claude/out-198-phase-5`.
- Run constraints: the `services` and `authz` workflows cannot show their proofs until the D-13 grant above is done and the chassis tags exist; Docker-backed checks run only in GitHub Actions or on `harry-msi-server`, never in the cloud session.
