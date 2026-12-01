# Phase 4: actions and notes for Harry

Written during the unattended run of 1 to 2 Dec 2026. Plans 04-21, 04-22, 04-29 and 04-30 add to it as they land.

## Needs Harry (stops, D-37)

Host and GHCR (plan 04-29):
- Make `harry-msi-server` available for the host chain run.
- GHCR pull for the init image `ghcr.io/outer-pale/setpiece-init`. The package is private by default. Either log the host in with a `read:packages` token (`docker login ghcr.io`), or make the package public in the GitHub package settings.

Pages, schema URL, retention and the gate (plan 04-30):
- Enable GitHub Pages for `Outer-Pale/set-piece-project` (plan 04-27's `.github/workflows/pages.yml` is ready): Settings, Pages, Source "GitHub Actions" (D-16). The `github-pages` environment is created by GitHub when you do; the chassis `pages.yml` deploy job (plan 04-11) uses it and runs only from `main`.
- Confirm the Pages site's visibility is acceptable (RESEARCH Pitfall 12). A Pages site on this plan is public to anyone with the URL. The schemas carry no secrets, and `ce_dataschema` URLs must resolve without a login.
- Confirm the schema base URL (D-13), or name a domain.
- Confirm `cmd.*` topic retention of 30 days (D-19).
- Gate G3: go or no-go on events as the backbone for grants and audit.

## Tags

To be filled by plans 04-21 (chassis 0.1.6 and its tag) and 04-22 (template v4). This session cannot create tags, so each entry will carry the tag name and the exact commit SHA to tag.

- Chassis 0.1.6 (plan 04-21), on `Outer-Pale/chassis`: `git tag v0.1.6 7f48c714a74993a8da08652cd5012e6488f4176b && git push origin v0.1.6`
- Template v4 (plan 04-35, part 2 of the template; 04-22 was part 1), on `Outer-Pale/chassis`: `git tag template-v4 d19ee71d5551eae085f1dc7f8e83cd85c985d95d && git push origin template-v4`

## For review (one-way)

- **D-05:** the outbox columns, including the `ce_specversion text not null default '1.0'` erratum column. A released chassis migration is immutable, and the column names are the connector's contract in every generated `connect/*.json`.
- **OQ-4 (plan 04-05):** several events in one change advance the row version.
- **D-13:** the schema base URL. Permanent once a schema is published at it.
- **D-19 (plan 04-12):** implemented as 30 days (`retention.ms=2592000000`) on every `cmd.*` topic. It takes effect on every `kafka-init` run, which re-applies topic configs, so changing it later is one edit and a re-run.
- **D-26:** the discard audit type `<svc>.audit.discard.v1`.
- **D-25:** the stable event codes. Costly to rename once logged and alerted on.
- **D-24:** implemented as hold-and-retry-in-place, with no loss and in-order delivery kept. The Kafka client (`@platformatic/kafka` 2.19.0) has no seek and no per-partition pause, so the consumer is a serial loop that commits no offset past an unresolved record. Please confirm.

## Reconcile

- `scripts/build-local` (Phase 2 plan 02-22, not on this branch) calls `scripts/env-dev-init-image.mjs` (`writeInitImagePin`) to write the `IMAGE_INIT` line from `platform/images/init/pin.env` into `.env.dev`.
- `scripts/secrets-init` (Phase 1, not on this branch) calls `scripts/kafka-secrets.mjs` (plan 04-12).
- Plan 04-12 assumed two paths Phase 1 must match: the admin client config at `/etc/kafka/admin.properties` (the generated `kafka/init.sh` defaults, override with `ADMIN_CONFIG`) and the Kafka tools in `/opt/kafka/bin` (`KAFKA_BIN`). The generated Compose file bind-mounts the script at `/kafka/init.sh` on `kafka-init`, so the base `kafka-init` command should run it. Phase 1's base `kafka-init` also still needs `connect-producer` write on the `ev.`, `audit.` and `cmd.` prefixes (04-12 adds only the heartbeat grant).

## After the OUT-197 merge

- Re-prove the init image identity at `refs/heads/main` (E7-G-8): run `init-image` on main and `cosign verify` with `.../init-image.yml@refs/heads/main`. During the phase the identity ends in `@refs/heads/claude/out-197-phase-4`.
- Check the real Pages URL byte for byte (E07 plan S13). Plan 04-11's `pages.yml` is proven in CI without a deploy (`pages-fixture`: `PASS pages: 4 revisions byte-identical`); the real-URL check stays pending until Pages is enabled and the call from plan 04-27 runs on main.
- Once Pages is enabled and the merge has run `pages` on main (plan 04-27), run from a checkout of main: `curl -fsS https://outer-pale.github.io/set-piece-project/sample/sample.example.created.v1/1.json | cmp - contracts/sample/schemas/sample.example.created.v1/1.json` (no output means byte for byte identical). On the branch the same workflow was proven with `deploy: false`: the build job passed, deploy was skipped, and the artifact held all nine revisions.
- Wiring the init image pin into `scripts/deploy` and `release.json` stays Phase 7.
