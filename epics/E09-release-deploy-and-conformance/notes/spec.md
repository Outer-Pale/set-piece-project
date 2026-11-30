# E09 · Spec · Build step 9: release, deploy and conformance

Version 2, 26 Nov 2026, after review round 1 (`reviews/spec-r1.md`). Stage 1 of the overnight pipeline. Written ahead of E08 by Harry's answer to D-001 (decision log, 25 Nov 2026).

Short names used for sources:

- **CP**: `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`
- **SC**: `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md`
- **Mnnnn**: `docs/adr/nnnn-*.md` (master records, locked)
- **Cnnnn**: `docs/chassis/adr/nnnn-*.md` (chassis records)

## 1. Outcome

The walking skeleton becomes something that can be released and deployed, and proves it holds. The chassis's conformance suite is shown to catch the faults it claims to catch. Alerts exist as committed files and fire in Grafana. A platform release is signed, deployed by `scripts/deploy` onto a fresh host, rolled back, and kept honest by signature and tree checks. A chassis upgrade travels to `sample` without hand edits.

Step 9 implements M0020, M0026, M0027, M0029 and C0004 (CP §6, row 9, "Implements").

### Exit criterion (CP §6, row 9, "Done when", word for word)

> **S5 passes. S7 passes through `scripts/deploy` on a fresh host.** Deploying release N−1 after a migration leaves a healthy platform (rollback). S6 passes up to the alert firing in Grafana; delivering it to a person waits for the channel ruling. Deploy refuses an unsigned image and a changed generated file. Keycloak restored by `pg_restore` keeps every person id (R-15). Chassis 0.2.0, with one package change and one template change, reaches `sample` through Renovate and `copier update` with CI green

## 2. Requirements

Each requirement names its source and the check that proves it. "Needs" names the earlier build step whose output it depends on (section 4).

### 2.1 Conformance suite

**REQ-01 · Broken fixtures prove each check.**
Given the `conformance()` suite in `@outer-pale/chassis-testing`, with the checks steps 4 to 8 added,
when it runs against each deliberately broken fixture,
then the check that fixture targets fails, and when it runs against `sample` every check passes (except REQ-02).
Source: CP §6 row 9 "The conformance suite with broken fixtures"; CP §4.14 "The conformance suite before step 9: … Step 9 adds the broken fixtures that prove the checks"; M0026 Decision, Conformance row ("Each check is proven against a deliberately broken example, so the suite is itself tested"); CP §5 row 38.
Check: a chassis-repo test that runs the suite once per fixture and asserts exactly the targeted check fails. Needs: steps 4 to 8.

**REQ-02 · One check recorded as known failing.**
Given C0008's check "a service's own credential cannot write",
when the suite runs against `sample`,
then that check is reported as **known failing** under R-8, by name, and the run still passes. This spec adds one thing the sources don't state: if the check ever passes, the suite reports it as unexpectedly passing, so the marker gets removed.
Source: CP §6 row 9 ("recorded as **known failing** under R-8"); CP §1.3 R-8 (interim C); C0018 "Superseded by" block ("Under ruling R-8, chassis ADR 0008's check … is recorded as known failing"). The "unexpectedly passing" report is this spec's own addition.
Check: the suite's output lists the check under "known failing", and a fixture where the write is refused shows the "unexpectedly passing" report. Needs: step 8.

### 2.2 Alerts

**REQ-03 · Alert rules are committed files that say what to do.**
Given the alert rules,
when Grafana starts,
then it provisions them from committed YAML files as Grafana-managed rules, and every rule carries what is wrong and what to do.
Source: M0029 Decision ("Alert rules are files in the repository", "Every alert names what is wrong and what to do"); CP §4.14 "Grafana and rules" ("Alerts are Grafana-managed rules, provisioned from committed YAML files").
Check: a CI lint that fails on a rule without both annotations; Grafana's provisioning API lists every rule after `scripts/up`. Needs: step 1 (otel-lgtm on Compose).

**REQ-04 · The day-one alerts.**
Given the platform on Compose,
then rules exist for: a Debezium connector stopped or its replication slot growing; consumer lag; messages parked; a circuit breaker open; a service's error rate or 95th-percentile response time past its target; and low disk space.
Source: M0029 "The alerts that exist from the first day"; SC S5, "Kafka down" row ("Alerts: consumer lag, then slot lag") and "Debezium down" row (the slot alert "fires well before the cap"); CP §4.10 "Logs and the slot alert"; CP §5 row 34.
Check: one test per rule that creates its condition and reads the rule state (REQ-05). Needs: steps 1, 7 and 8 (the metrics each rule reads).

**REQ-05 · S6 up to the alert firing.**
Given a rule's condition is made true on Compose (for example, a connector stopped),
when the rule's evaluation interval has passed,
then Grafana shows that alert as Firing. Delivering it to a person is not part of this step.
Source: CP §6 row 9 ("S6 passes up to the alert firing in Grafana; delivering it to a person waits for the channel ruling"); SC S6 step 5.
Check: a test that stops a connector and polls Grafana's alerting API until the alert is Firing, within a stated limit. Needs: step 7.

**REQ-06 · Service-level targets as recording rules.**
Given each platform service,
then two measures exist as Prometheus-format recording rules, evaluated by the Prometheus inside otel-lgtm: the share of requests that do not fail, measured at the gateway, and the 95th-percentile response time per group of routes, over four rolling weeks. Each target is set from measured performance, rounded down, and never 100%.
Source: M0018 "What is measured against a target"; CP §4.14 "Grafana and rules"; M0029 (error-rate and response-time alert, "The service-level targets").
Check: `promtool check rules` in CI; the measured values and the rounding are recorded in `exit-evidence.md`. Four weeks of measured performance can't exist at step 9, so what counts as the measurement is Q-3. Needs: step 5 (Kong `prometheus` plugin).

### 2.3 Release

**REQ-07 · A signed platform release.**
Given a tag `v<version>` on the Setpiece repository,
when `.github/workflows/platform-release.yml` runs,
then it writes `release.json` naming every service's image by digest, `IMAGE_INIT`, the commit SHA and its tree id; it copies the digests of unchanged services from the previous release; it signs `release.json` with `cosign sign-blob`, keyless; it publishes `release.json` and every Sigstore bundle as GitHub Release assets; and the release carries change notes generated from the changes merged since the previous release.
Source: CP §4.10 "Deploy" ("How `release.json` is signed", "Where the release comes from", the platform init image named as `IMAGE_INIT`); M0027 Decision ("A platform release names the exact version and image of every service in it", "Images are tagged by their content, never `latest`", "Change notes are generated from the changes merged"); CP §1.3 R-11.
Check: a release run on a test tag produces the assets and its change notes, and `cosign verify-blob` with the exact identity in REQ-09 passes. Needs: steps 2, 3 and 7 (images and the init image).

**REQ-08 · Service images signed by the chassis workflow.**
Given Setpiece CI on `main` calls the chassis's reusable workflow `release.yml`, pinned by tag,
when it builds a service image,
then the image is signed, keyless, by that workflow at a version-tag ref, and Renovate is configured to keep the `uses:` line on a tag, never a SHA. The platform init image is not signed this way: step 7 signs it with Setpiece's own workflow (CP §4.17 P-2).
Source: CP §4.10 "Images are signed by the chassis's reusable workflow …"; M0027 ("Images are signed when they are built"); CP §4.17 P-2 for the init image.
Check: `cosign verify` with the anchored identity regexp in REQ-09 passes on a built image; a CI check fails a `uses:` line pinned by SHA. Needs: step 2.

### 2.4 Deploy

**REQ-09 · Deploy refuses anything unsigned or signed by the wrong workflow.**
Given `scripts/deploy <version>` on the host,
when it pulls the release,
then it verifies, and stops, starting nothing, on any failure:
- `release.json`: exact identity `Outer-Pale/set-piece-project`'s `.github/workflows/platform-release.yml` at `refs/tags/v<version>`;
- each service image: `--certificate-identity-regexp` anchored to the chassis `release.yml` at a `v<major>.<minor>.<patch>` tag, built on `refs/heads/main`;
- `IMAGE_INIT`: its own exact identity, Setpiece's own signing workflow at the ref step 7 uses (CP §4.17 P-2);
- for all three: issuer `https://token.actions.githubusercontent.com`, caller repository exactly `Outer-Pale/set-piece-project` (`--certificate-github-workflow-repository`), and the trigger.
Source: CP §4.10 "Deploy" steps 1 and 2 and the pin list ("The caller, exactly: … and the trigger"; "A release signed from an app repository or a stranger's repository is refused"); CP §4.17 P-2; CP §5 row 36; M0027 "Still open" (whether the release step refuses an unsigned image), settled by CP §4.10; repository names from `README.md` ("Where the code lives").
Check: deploy exits non-zero and `docker compose ps` is unchanged for each of: a release naming an unsigned image; a `release.json` signed from another repository; an image built by the chassis `release.yml` but called from another repository; an init image signed by the chassis workflow instead of Setpiece's. Needs: REQ-07, REQ-08, step 7 (the init image's signing).

**REQ-10 · Deploy refuses a changed generated file.**
Given a host that has been deployed to,
when any tracked file differs from the signed commit (for example, an edited `kong/kong.yaml`),
then a plain `scripts/up` refuses to start, because `git status` is not clean for tracked files or `HEAD^{tree}` is not the signed tree id. `scripts/deploy` itself checks out with `--force`, which overwrites local edits, so the refusal the exit criterion names sits in the `scripts/up` that deploy, the systemd unit or a person runs.
Source: CP §4.10 "Deploy" step 3; CP §6 row 9 ("Deploy refuses … a changed generated file").
Check: edit one generated file after a deploy, run `scripts/up`, expect a non-zero exit and no container change. This test is the evidence for the exit criterion's "Deploy refuses … a changed generated file". Needs: step 1 (`scripts/up`), step 5 (generated files).

**REQ-11 · The deployed-host marker.**
Given a first deploy,
then `scripts/deploy` writes `/etc/setpiece/deployed`; from then on `scripts/up --dev` refuses to run, and a plain `scripts/up` checks every `IMAGE_*` in `.env` against the signed `release.json` before it starts anything. Before the marker exists, `scripts/up` has no release to check.
Source: CP §4.10 "Images by digest" and "Deploy" step 4.
Check: on a marked host, `scripts/up --dev` exits non-zero; changing one `IMAGE_*` in `.env` makes `scripts/up` refuse. Needs: step 1.

**REQ-12 · Deploy never uses development inputs.**
Given `scripts/deploy`,
then it writes `.env` from `release.json`, never runs `scripts/build-local`, refuses a `--dev` flag, and fails if `compose.dev.yaml` is named.
Source: CP §4.10 first bullet list ("`scripts/deploy` refuses the flag and fails if the file is named") and "Images by digest" ("`scripts/deploy` writes `.env` from the release's `release.json`", "`scripts/deploy` never runs `build-local`").
Check: unit tests of the script's argument handling; a trace shows no `build-local` call. Needs: steps 1 and 2 for its location and test runner (section 4).

**REQ-13 · Verification works offline.**
Given the release bundle with each Sigstore bundle and a trusted root cached on the host,
when the host has no network,
then `cosign verify-blob --bundle` still verifies, and the host keeps the current release in `/etc/setpiece/release/`.
Source: CP §4.10 "Offline verification (R12 design M-4)" and "Where the release comes from".
Check: run the verification inside a network namespace with no route out. Needs: REQ-07.

**REQ-14 · A self-signed certificate is called out.**
Given Kong is serving the self-signed certificate that `secrets-init` wrote,
when `scripts/deploy` runs,
then it prints a loud warning that names the certificate.
Source: CP §4.10 `secrets-init` list ("`scripts/deploy` warns loudly on it").
Check: deploy output on a fresh host contains the warning. Needs: step 1 (`secrets-init`).

**REQ-15 · S7 through `scripts/deploy` on a fresh host.**
Given a fresh host with Docker and the package token in `~/.config/setpiece/packages-token`, with no secrets, no marker and no platform running, and (assumed, see Q-6) a clone of `Outer-Pale/set-piece-project` from which `scripts/deploy` runs and a cached Sigstore trusted root,
when `scripts/deploy <version>` runs,
then the S7 sequence completes and every service in `platform/services.txt` is healthy.
Source: CP §6 row 9 ("S7 passes through `scripts/deploy` on a fresh host"); SC S7 (the sequence, and its note "step 9: on a fresh host this is scripts/deploy"); CP §4.10 "Building images on the host" (the token is used for `docker login ghcr.io` on the deploy host).
Check: the exit command (section 5) on the fresh host, with raw output saved. Needs: steps 1 to 8, and a fresh host (Q-1).

### 2.5 Rollback

**REQ-16 · Rolling back after a migration.**
Given release N is deployed and includes a migration that release N−1 does not know,
when `scripts/deploy <N−1>` runs,
then N−1's migrate containers accept the newer database and exit 0, and the platform is healthy.
Source: CP §6 row 9 ("Deploying release N−1 after a migration leaves a healthy platform (rollback)"); CP §4.3 ("The migrate container tolerates a database that is ahead … Step 9 proves a rollback"); CP §4.10 "Rollback returns to the previous release's images. The schema stays".
Check: an upgrade test on Compose: deploy N−1, deploy N with an additive migration, deploy N−1, then every service healthy and the S1 request still succeeds. Needs: step 6 and REQ-07.

**REQ-17 · Rolling back across a removed service.**
Given release N removed a service that N−1 had (or the reverse),
when the other release is deployed,
then `scripts/up` step 3 runs with `--remove-orphans` and only there, a removed service's container is gone, and connectors not in the generated set are deleted.
Source: CP §4.17 P-14 ("Step 9's rollback test covers a release that removed a service").
Check: the REQ-16 test with a release pair that differs by one service. Needs: steps 5 and 7.

### 2.6 Keycloak rebuild

**REQ-18 · Restoring Keycloak keeps every person id.**
Given people in Keycloak, with their ids in OpenFGA tuples and in events' `ce_authid`,
when Keycloak is rebuilt by `pg_dump -Fc` of its database, dropping it, creating a fresh `keycloak` database on the same server and `pg_restore`,
then every user id is unchanged, a permission granted before the rebuild still allows the request, and no fresh realm is imported, including by the `keycloak-init` run in the next `scripts/up`.
Source: CP §1.3 R-15 ("The one rebuild path … Never a fresh realm … Step 9 proves that path"); CP §5 row 43; CP §6 row 9 ("Keycloak restored by `pg_restore` keeps every person id (R-15)").
Check: a test that lists user ids before and after and repeats one allowed S1 request. Needs: steps 5 and 8.

### 2.7 Failure behaviour (S5)

**REQ-19 · S5 passes, row by row.**
Given the platform on Compose,
when each failure in SC S5's table is caused (OpenFGA down, Kafka down, Debezium down, Postgres down, `edge-auth` down, Keycloak down, a handler that throws, a message that keeps failing),
then the result is the one that row states. S5's pruning line is after the skeleton and not tested here. For "A message keeps failing", the test asserts step 7's behaviour: a handler that fails is parked on its first failure (SC S5), and a record that kills the process is parked at the third delivery (CP §4.17 P-8, CP §6 row 7).
Source: CP §6 row 9 ("S5 passes"); SC S5 table; CP §4.17 P-8 and P-10 ("S5's pruning line is marked 'after the skeleton'"); M0020 "Rules that follow" (503 on an open breaker, reported once); CP §5 rows 10, 21, 22, 26, 31.
Check: one failure-injection test per row, run on Compose. The Postgres row relies on K-2 (step 1). Needs: steps 1 to 8.

**REQ-20 · Breaker settings for the permission check, stated and reviewed.**
Given the breaker in front of the permission check, started at 50% failures over at least 20 calls in 10 s, open for 5 s,
when step 9 runs S5,
then the settings are reviewed against what S5 measures, any change is written down with its reason, and the breaker test proves the chosen values.
Source: SC S5 finding S-1 ("These are starting values, to be tuned in step 9"); M0020 "Rules that follow" (settings stated explicitly for a call every request needs) and "To confirm before building on it".
Check: a breaker test with the recorded values; the measurement and the decision in `exit-evidence.md`. Needs: step 8. See Q-2.

### 2.8 Chassis upgrade

**REQ-21 · Chassis 0.2.0 reaches `sample` with no hand edits.**
Given chassis 0.2.0 released from `Outer-Pale/chassis` with one package change and one template change, and a template tag,
when Renovate opens its grouped PR in `Outer-Pale/set-piece-project` (every `@outer-pale/chassis-*` package, moved through the pnpm catalog) and the same PR runs `copier update` for `services/sample/` by a script,
then CI is green, including the conformance suite, with no manual edit to the PR.
Source: CP §6 row 9 ("Chassis 0.2.0, with one package change and one template change, reaches `sample` through Renovate and `copier update` with CI green"); C0004 "Confirm in the walking skeleton" and 4.5 V-4; SC S6 steps 1 to 3; M0027 ("Chassis upgrades arrive as pull requests opened automatically, one per repository").
Check: the Renovate PR's CI run, linked in `exit-evidence.md`, and its diff showing both changes. Needs: steps 2 and 3. See Q-4.

## 3. Traceability matrix

Every item the sources give step 9, mapped to a requirement.

| Item | Where it gives step 9 | Requirement |
|---|---|---|
| M0020 | CP §6 row 9 Implements; SC S5 S-1 | REQ-19, REQ-20 |
| M0026 | CP §6 row 9 Implements; CP §5 row 38 | REQ-01, REQ-02 |
| M0027 | CP §6 row 9 Implements; CP §5 rows 36, 37 | REQ-07 (incl. change notes), REQ-08, REQ-09, REQ-21 |
| M0029 | CP §6 row 9 Implements; CP §5 row 34 | REQ-03, REQ-04, REQ-05 |
| C0004 | CP §6 row 9 Implements; CP §5 row 37 | REQ-21 |
| R-8 | CP §6 row 9 ("known failing under R-8") | REQ-02 |
| R-11 | CP §1.3, "Blocks build step: 9" | REQ-07, REQ-09 to REQ-15 |
| R-15 | CP §1.3 ("Step 9 proves that path"); CP §5 row 43 | REQ-18 |
| P-10 | CP §4.17, step 9 | REQ-19 |
| P-2 (settled in step 7; step 9 verifies it) | CP §4.17 | REQ-08, REQ-09 |
| P-8 (settled in step 7; step 9 asserts it) | CP §4.17 | REQ-19 |
| P-14 | CP §4.17, step 9 | REQ-17 |
| S-1 | SC S5 ("to be tuned in step 9") | REQ-20 |
| CP §4.3 rollback note | "Step 9 proves a rollback" | REQ-16 |
| CP §4.14 conformance row | "Step 9 adds the broken fixtures" | REQ-01 |
| CP §4.10 "from step 9 the host runs releases" | Images by digest | REQ-11, REQ-12, REQ-15 |
| M0018 targets (via M0029's service-level alert) | M0029 day-one alert table | REQ-06 |

No K-item belongs to step 9. K-2 is step 1's; REQ-19 relies on it and re-observes it in the Postgres row.

### Considered and excluded

| Item | Why it is not in step 9 |
|---|---|
| The outside check (M0029) | Open in M0029 and CP §1.3 ("the alert channel and the outside check" stay open). The exit criterion stops at the alert firing |
| Notification delivery (SC S6 step 5) | Waits for the channel ruling (CP §6 row 9) |
| Read-model staleness alert (M0029) | Views are left out of the first build (CP §4.16) |
| S5 pruning line | After the skeleton (CP §4.17 P-10) |
| CP §5 row 39, dependency-cruiser (C0003 T-7) | C0003 is not in step 9's Implements |
| CP §5 rows 27, 28, 35 (S7 rows owned by M0028, M0015, M0013) | Built in steps 3 and 5; step 9 consumes them through REQ-15. Row 26 is not excluded: REQ-19 re-observes it through S5 |
| C0004 V-3 codemods | Only for a major; 0.2.0 is not one |
| M0027 support window (current major and the one before) | Can't be tested before a second major exists (C0004 V-5); not in CP §6 row 9's "Done when" |
| M0027 semantic versions for the chassis and each service | Set when steps 2 and 3 first publish; step 9 relies on it through REQ-21 (0.1.0 to 0.2.0) |

## 4. What step 9 needs from earlier steps

`Outer-Pale/chassis` and `Outer-Pale/set-piece-project` have no code on 26 Nov 2026, and E03 to E08 have not run. Every requirement depends on something an earlier step builds:

| Earlier output | Built in | Needed by |
|---|---|---|
| `compose.base.yaml`, `scripts/up`, `secrets-init`, otel-lgtm, K-2 | 1 | REQ-03 to REQ-06, REQ-10 to REQ-12, REQ-14, REQ-15, REQ-19 |
| Chassis repo, reusable workflow, GitHub Packages, the Setpiece workspace | 2 | REQ-07, REQ-08, REQ-12, REQ-21 |
| `chassis-core`, template v1, `sample`, the image build | 3 | REQ-07, REQ-21 |
| `chassis-testing`, the first conformance checks | 4 | REQ-01 |
| Generator, `kong.yaml`, real `edge-auth`, `keycloak-init` | 5 | REQ-06, REQ-10, REQ-17, REQ-18 |
| `chassis-db`, migrate containers | 6 | REQ-16 |
| `chassis-events`, connectors, the init image | 7 | REQ-04, REQ-05, REQ-07, REQ-17 |
| `chassis-authz`, the outbound client and breaker, `permissions` | 8 | REQ-02, REQ-18, REQ-19, REQ-20 |

`scripts/deploy`'s argument handling (REQ-12) is the only piece that could be written alone, but its location, language and test runner are set by steps 1 and 2. Writing it now would guess at them.

## 5. The exit command

Stage 6 runs one script on the fresh host, `scripts/exit-check-step9`, which runs in order: the REQ-01 and REQ-02 suite run, REQ-15 (deploy N−1), REQ-16 and REQ-17 (deploy N, then N−1), REQ-09 to REQ-11 refusals, REQ-18, REQ-19, REQ-05, and links the REQ-21 CI run. It saves raw output to `exit-evidence.md`. Its exact form is settled in the plan (stage 3).

## 6. Open questions

These are not answered by the sources, so they are listed, not guessed.

- **Q-1 · Which fresh host?** CP §6 row 9 asks for "a fresh host", and the kickoff table (`docs/process/epic-kickoff-prompt.md`, "The fields per epic") says "needs a fresh host for S7". The only host named (same file, "Setting up one epic project") is `harry-msi-server`, the development target, which will have been used by steps 1 to 8 and is not fresh. Which machine is it, and who provisions Docker and the package token on it?
- **Q-2 · What counts as "tuned" for the breaker?** SC S5 S-1 says the starting values are "to be tuned in step 9", but M0020 says "Thresholds are guesses until there is real traffic", and there is none. Is reviewing the values against S5's failure tests enough, with no change if none is needed?
- **Q-3 · Alert thresholds with no measurement behind them.** M0029 "Still open" leaves thresholds to real measurements. The slot alert has an anchor ("well before the cap", SC S5), and service-level targets come from measured performance (M0018). Low disk space, consumer lag and parked messages have none. The service-level targets need "measured performance … over a rolling four weeks" (M0018), which a skeleton with no traffic can't supply at step 9. What starting values does Harry want for these four, or may step 9 pick them from what it measures and log each as a `LOOK` decision?
- **Q-4 · How Renovate runs `copier update`.** SC S6 step 3 has `copier update` run "by a script in the same PR", and C0004 V-4 puts every chassis package in one Renovate PR. The hosted Renovate app does not run arbitrary commands after an upgrade; that needs self-hosted Renovate (for example in Actions) with the command allowed, or a follow-up workflow that pushes to the Renovate branch. Which does Harry want, and who installs Renovate on the org?
- **Q-5 · The 144 requirements with no named check.** CP §5 row 38 and M0026 "Still open" say 144 of the 291 chassis requirements name no test, and each needs "a check in the conformance suite or a reason it has none". The exit criterion does not mention them. Are they in step 9's scope, or later?
- **Q-6 · How a fresh host is bootstrapped.** CP §4.10 Deploy step 3 runs `git checkout --force --detach <sha>`, which assumes a clone already exists, and REQ-13 needs "a trusted root cached on the host". No source says how the first clone arrives, where `scripts/deploy` comes from before the first release is checked out, or how the trusted root is seeded. REQ-15 assumes a clone and a cached root are in place; is that the intended bootstrap, or should `scripts/deploy` be fetched on its own (for example from the release assets)?
- **Q-7 · How test releases are produced.** REQ-16 and REQ-17 need real signed releases N−1 and N of `Outer-Pale/set-piece-project`, one adding a migration and one adding or removing a service, with images built on `refs/heads/main`; REQ-09 needs a release signed from a second repository. No source says how to make these without leaving throwaway migrations or services on `main`, and every keyless signature goes to the public Sigstore log (HANDOFF "Concerns" 4). Are throwaway release tags and a test service on `main` acceptable, or should the plan use a separate test repository for the refusal cases?
