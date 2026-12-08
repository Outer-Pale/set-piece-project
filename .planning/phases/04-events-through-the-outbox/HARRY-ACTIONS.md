# Phase 4: actions and notes for Harry

Written during the unattended run of 1 to 2 Dec 2026. Plans 04-21, 04-22, 04-29 and 04-30 add to it as they land. Exit evidence: [04-EXIT-EVIDENCE.md](04-EXIT-EVIDENCE.md) (every clause has its proof; the stack rows are `stack-chain` run 48076636391, 8 Dec 2026).

## Needs Harry (stops, D-37)

Host and GHCR (plan 04-29): no longer needed. Harry chose on 7 Dec 2026 to run the chain in GitHub Actions on Phase 1's stack (the `stack-chain` job), so no host has to be made available, and the runner pulls the private init image with `GITHUB_TOKEN`. Plan 04-29 now waits only on Phase 1's stack code reaching this branch (PR #27 and the plans after it).

Pages, schema URL, retention and the gate (plan 04-30):
- Enable GitHub Pages for `Outer-Pale/set-piece-project` (plan 04-27's `.github/workflows/pages.yml` is ready): Settings, Pages, Source "GitHub Actions" (D-16). The `github-pages` environment is created by GitHub when you do; the chassis `pages.yml` deploy job (plan 04-11) uses it and runs only from `main`.
- Confirm the Pages site's visibility is acceptable (RESEARCH Pitfall 12). A Pages site on this plan is public to anyone with the URL. The schemas carry no secrets, and `ce_dataschema` URLs must resolve without a login.
- Confirm the schema base URL (D-13), or name a domain.
- Confirm `cmd.*` topic retention of 30 days (D-19).
- Confirm D-24 as implemented (see "For review").
- Gate G3: see "Gate G3" below.

Carried from earlier phases (plan 04-23): done. Setpiece's `services` workflow now runs, and sample's and sample-sink's named checks passed in run 47921823644 on commit 8531bca (7 Dec 2026); 04-23, 04-24 and 04-25 are complete.

## Tags

This session cannot create tags, so each entry carries the tag name and the exact commit SHA. Run in a checkout of `Outer-Pale/chassis`.

- Chassis 0.1.6 (plan 04-21): `git tag v0.1.6 7f48c714a74993a8da08652cd5012e6488f4176b && git push origin v0.1.6` Done: the tag exists at this SHA (checked 7 Dec 2026).
- Template v4 (plan 04-35, part 2 of the template; 04-22 was part 1): `git tag template-v4 d19ee71d5551eae085f1dc7f8e83cd85c985d95d && git push origin template-v4` Done: the tag exists at this SHA (checked 7 Dec 2026).
- `v0.1.7`: not released, so no tag. Review item 2 below is the reason one may be needed.
- Earlier tags (`v0.1.3` and the Phase 2 and 3 ones) are listed in the Phase 2 and 3 files and in 04-23-SUMMARY; `services` needs them.

## For review (one-way and costly)

- **D-05:** the outbox columns, including the `ce_specversion text not null default '1.0'` erratum column. A released chassis migration is immutable, and the column names are the connector's contract in every generated `connect/*.json`.
- **OQ-4 (plan 04-05):** several events in one change advance the row version.
- **D-13:** the schema base URL. Permanent once a schema is published at it.
- **D-19 (plan 04-12):** implemented as 30 days (`retention.ms=2592000000`) on every `cmd.*` topic. It takes effect on every `kafka-init` run, which re-applies topic configs, so changing it later is one edit and a re-run.
- **D-26:** the discard audit type `<svc>.audit.discard.v1`.
- **D-25:** the stable event codes. Costly to rename once logged and alerted on.
- **D-24 implemented as hold-and-retry-in-place**, with no loss and in-order delivery kept. The Kafka client (`@platformatic/kafka` 2.19.0) has no seek and no per-partition pause, so the consumer is a serial loop that commits no offset past an unresolved record. Please confirm.
- **Commit and PR title rule:** GSD phase work uses `<type>(<phase>): <what> (<OUT-NNN>)` (this phase: `<type>(04): ... (OUT-197)`), while CLAUDE.md says `docs(<EPIC>): <what> (<OUT-NNN>)`. Please rule which form wins now that phases replace epics. The proposal comes from plan 04-31 in `.work/`.

Review items raised during execution:

1. **04-33 known gap (decide before Phase 5):** the retry timer and `redrive` do not run `outsideTransaction` handlers (`OUTSIDE_NOT_RETRIABLE`; `discard` works). Phase 5 would rely on parking for `cmd.permissions`, so decide whether to close the gap first. Host tests therefore must not expect a parked `sample-sink` record to redrive; redrive proofs use `sample`.
2. **04-22:** the template casts `Db<DB>` to the untyped `Db` through a `forEvents` helper. A proper fix needs chassis 0.1.7, where `startEvents` and `RedriveWiring` accept `Db<any>`.
3. **04-07:** `allowBuilds` denies `@scarf/scarf`, an analytics postinstall that is never run.
4. **04-22:** the executor made its chassis commit with git hooks bypassed (`core.hooksPath=/dev/null`). CI was green, and later plans were told never to do this.
5. **JiT skipped on every chassis PR**, because executors have no subagent tool. Phase-level JiT runs only on Setpiece, in plan 04-31.
6. **Bugs found and fixed in the phase:**
   - 04-18: delivery counting on in-place retries (now once per Kafka delivery).
   - 04-26: the connector container command passed an extra argument (the image ENTRYPOINT is `connector-up.sh`).
   - 04-37: `scripts/slot-recovery` used bash-only `${@:2}` under dash in the Postgres container (commit cbf59e4).
7. **Chassis 0.1.11 (Harry, 7 Dec 2026):** Phase 4 moved from 0.1.6 to 0.1.11. On 0.1.6, `sample-sink`'s command consumer threw on Debezium's null `ce_aggregateversion` header and retried each command in place forever, logging nothing (fixed in Outer-Pale/chassis#75; chassis ADR 0012, required per kind). 0.1.9 also accepts `/.well-known/jwks.json` in the contract rule. `@outer-pale/*` is in `minimumReleaseAgeExclude`, as on Phase 5, so a chassis release has no 3-day buffer and is trusted on its own CI.
8. **OQ-6 answered in CI (04-37):** Debezium 3.7 accepted `DELETE /connectors/cdc-sample/offsets` on a stopped connector (run 46638012664). The runbook's unproven fallback was not needed. Not yet shown on the host.

## Reconcile with Phases 1 and 2

Done in plan 04-29 (8 Dec 2026): each item below is either changed or matched, as listed in [04-29-SUMMARY.md](04-29-SUMMARY.md). The notes are kept as written.


- The CI chain job (plan 04-26 and 04-37) runs a stand-in in `platform/chain/ci/` (one network, no hardening, no `pg_hba` allowlist, vendored `0002_events.sql`). It must switch to Phase 1's `compose.base.yaml` when that lands on this branch.
- `scripts/build-local` (Phase 2 plan 02-22, not on this branch) calls `scripts/env-dev-init-image.mjs` (`writeInitImagePin`) to write the `IMAGE_INIT` line from `platform/images/init/pin.env` into `.env.dev`.
- `scripts/secrets-init` (Phase 1, not on this branch) calls `scripts/kafka-secrets.mjs` (plan 04-12).
- Plan 04-12 assumed two paths Phase 1 must match: the admin client config at `/etc/kafka/admin.properties` (the generated `kafka/init.sh` defaults, override with `ADMIN_CONFIG`) and the Kafka tools in `/opt/kafka/bin` (`KAFKA_BIN`). The generated Compose file bind-mounts the script at `/kafka/init.sh` on `kafka-init`, so the base `kafka-init` command should run it. Phase 1's base `kafka-init` also still needs `connect-producer` write on the `ev.`, `audit.` and `cmd.` prefixes (04-12 adds only the heartbeat grant).
- Plan 04-09: Phase 1's connector is not on this branch, so `connect/<svc>.json` follows design-checkpoint 4.2 with both errata; compare keys when Phase 1 merges (04-09-SUMMARY "Difference from Phase 1").
- The logs and traces settings (04-28; unproven, nothing ran on Compose). Match them to the real stack on the host:
  - `scripts/compose` must accept `-f <file>` before the sub-command (`scripts/chain-check` passes the override that way) and `ps --format '{{.Health}}'`.
  - Loki and Tempo names are guesses: container `lgtm`, Loki `http://localhost:3100`, Tempo `http://localhost:3200`, selector `{service_name="<svc>"}`. Settable: `CHAIN_LOGS_CONTAINER`, `CHAIN_LOGS_URL`, `CHAIN_LOGS_SELECTOR`, `CHAIN_TRACES_URL`, `CHAIN_TRACES_CONTAINER`. The observability container needs `curl`.
  - Superuser access follows `scripts/data-check` (TCP in the postgres container, `/run/secrets/postgres_password`); database names `sample` and `sample_sink` are settable (`CHAIN_SAMPLE_DB`, `CHAIN_SINK_DB`).
  - The console producer's header format (`parse.headers` with delimiters `~D~`, `~H~`, `~K~`, `~F~`) was not run; a Kafka 4.4 flag difference would show as a produce failure in the first receipt test.
  - `three-kinds-delivered` asserts the event, audit and command share one `ce_correlationid`; the chassis may mint them separately. If so, drop that assertion, not the test.
  - `failed-task-restarted-by-up` assumes Debezium's task goes FAILED when its login is revoked and that `scripts/up` (Phase 1) re-runs the connector containers.
  - The `ci`-project files run on the host through the same glob; their socket `psql` as `sample_owner` may not work against the real Postgres.
  - The poison test waits out the 5-attempt retry schedule (up to about 3 minutes, test timeout 420 s); the process-killer test waits for two container restarts. The slot runbook test recreates the real Postgres with the 64MB override, so run it when nothing else needs the stack.
- Checked against Phase 1's built stack on 8 Dec 2026 (branch `claude/out-194-phase-1` after PR #31; not yet on this branch). For plan 04-29 Task 1:
  - Phase 1 has no `scripts/compose`. `scripts/chain-check` defaults `COMPOSE` to it, and `scripts/slot-recovery` and 04-28's tests call it. Either add the wrapper (Compose with `compose.base.yaml` plus `compose.services.yaml` when present, as `scripts/up` builds its file list) or set `COMPOSE`.
  - The observability container is `otel-lgtm`, not `lgtm`, and only Grafana's port 3000 is published (on 127.0.0.1). Set the `CHAIN_LOGS_CONTAINER` and `CHAIN_TRACES_CONTAINER` defaults to `otel-lgtm` and query Loki and Tempo from inside it.
  - Phase 1's `kafka-init` runs `/kafka-setpiece/init.base.sh` (`./kafka` mounted read-only there), which writes the admin config to `/tmp/admin.properties` and does not run the generated `kafka/init.sh`. The generated script defaults `ADMIN_CONFIG` to `/etc/kafka/admin.properties` and the generated Compose file mounts it at `/kafka/init.sh`. Since `./kafka` is already mounted there, `init.base.sh` can run the generated script as `/kafka-setpiece/init.sh` with `ADMIN_CONFIG=/tmp/admin.properties`.
  - Matches: `connect-producer` already has Write and Describe on the `ev.`, `audit.` and `cmd.` prefixes; Kafka tools are in `/opt/kafka/bin`.
  - Secret names differ: Phase 1's Compose secrets use underscores (`kafka_admin`, `kafka_connect_producer`, `kafka_svc_spike`), while `scripts/kafka-secrets.mjs` writes `svc-<name>` and `compose.services.yaml` references `svc-sample` and `svc-sample-sink`. Pick one form when the files meet.
  - Phase 1's `scripts/secrets-init` does not call `scripts/kafka-secrets.mjs` or `scripts/db-secrets.mjs` yet.
  - A trial merge of that branch into this one conflicts in `.gitignore`, `.planning/ROADMAP.md`, `.planning/STATE.md`, `.planning/state.json`, `keycloak/realm.json` and `kong/kong.yaml`. The last two are Phase 2's 02-21 reconcile, so this plan follows Phase 2 and 3 up the stack rather than merging Phase 1 directly.
- Plan 04-24: check that `/tmp` is writable in the hardened `sample` container (the `/tmp/faults-off` switch), else add a tmpfs.
- Plan 04-23: the `sample` image build with template v4 has not been run in Docker.

## Gate G3

Question: **go on events as the backbone for grants and audit?** (ROADMAP gate G3: transactional outbox through Debezium, no loss, no forgery, slot recovery.)

Evidence: [04-EXIT-EVIDENCE.md](04-EXIT-EVIDENCE.md). All 13 stack clauses passed on Phase 1's real stack in `stack-chain` run 48076636391 (commit ef3a35a); clauses 8 and 15 are CI clauses with their run ids.

Who decides: Harry ruled on 8 Dec 2026 (11:50) that during the walking skeleton an agent decides gates G1 to G4, records the evidence and reasoning, and carries on; he tests and reviews at the release. Rulings on one-way names stay his. The answers below are the agent's, except where marked.

| Item | Answer | Date |
|------|--------|------|
| Pages enabled (`gh api repos/Outer-Pale/set-piece-project/pages -q .build_type` prints `workflow`) | Done by Harry (8 Dec 2026, 19:22): source set to GitHub Actions. The failed deploy of pages run 48108127546 (main 75b6e38) was rerun and passed. | 8 Dec 2026 |
| D-13 schema base | Confirmed by Harry (8 Dec 2026, 19:22): `https://outer-pale.github.io/set-piece-project/<svc>/<ce_type>/<rev>.json`. Now published, so permanent. | 8 Dec 2026 |
| D-19 `cmd.*` retention | Kept at 30 days. Reversible: one edit and a `kafka-init` re-run. | 8 Dec 2026 |
| D-24 as implemented | Accepted. Hold-and-retry-in-place kept order and lost nothing in `poison-key-parks-alone-and-redrives-in-order` and `process-killer-parked-at-third-delivery` on the real stack. | 8 Dec 2026 |
| G3 go or no-go | **Go** (agent, under Harry's 8 Dec ruling). | 8 Dec 2026 |

Reasoning for go: G3 retires the outbox risk: no loss, no forgery, slot recovery. On Phase 1's stack, a rollback published nothing; a commit arrived with every header and survived a connector restart; duplicates had no second effect; poison and process-killing records parked alone and redrove in order; forged, foreign-topic, foreign-type and undeclared records were dropped or refused; a quiet slot kept moving; and the slot runbook recovered an invalidated slot. Known limits carried forward, none of which undoes the risk retired: `outsideTransaction` handlers are not retried or redriven (review item 1; Phase 5 decides before relying on parking for `cmd.permissions`); `sample` does not adopt a caller's trace (Phase 6); Kong's sampling rate was taken from Phase 6's 06-07 early; OQ-6 is proven on the stack, not on `harry-msi-server`.

## After the OUT-197 merge

- Re-prove the init image identity at `refs/heads/main` (E7-G-8): run `init-image` on main and `cosign verify` with `.../init-image.yml@refs/heads/main`. During the phase the identity ends in `@refs/heads/claude/out-197-phase-4`.
- Done 8 Dec 2026: all 10 committed revisions on main 75b6e38 fetched from the real Pages URL and compared with `cmp`: 10 identical, 0 different (`application/json`). Original item: check the real Pages URL byte for byte (E07 plan S13). Plan 04-11's `pages.yml` is proven in CI without a deploy (`pages-fixture`: `PASS pages: 4 revisions byte-identical`); the real-URL check stays pending until Pages is enabled and the call from plan 04-27 runs on main.
- Once Pages is enabled and the merge has run `pages` on main (plan 04-27), run from a checkout of main: `curl -fsS https://outer-pale.github.io/set-piece-project/sample/sample.example.created.v1/1.json | cmp - contracts/sample/schemas/sample.example.created.v1/1.json` (no output means byte for byte identical). On the branch the same workflow was proven with `deploy: false`: the build job passed, deploy was skipped, and the artifact held all nine revisions.
- Wiring the init image pin into `scripts/deploy` and `release.json` stays Phase 7.
