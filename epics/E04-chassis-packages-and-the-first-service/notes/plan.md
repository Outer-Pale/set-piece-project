# E04 · Plan · Chassis packages and the first service

> **Superseded 30 Nov 2026.** This plan's issue list is retired, and its Linear issues are canceled. The work is now planned through GSD: see the matching phase in [`.planning/ROADMAP.md`](../../../.planning/ROADMAP.md), which has one Linear issue per phase. The plan stays as reference for that phase.

Stage 3 of the overnight pipeline, 26 Nov 2026, revised after plan review round 1. It builds the requirements in [`spec.md`](spec.md), in dependency order. Each issue is one PR in one repository, of about 400 changed lines or fewer, and names the requirements it meets and the test that proves it.

Nothing here is built before E03 passes gate G1 (D-001). Issues 1 to 4 need only GitHub; issues 5 onwards need Docker, and issues 11 and 19 need the target host with step 1's `compose.base.yaml` and `scripts/up`.

**Repositories.** "chassis" is `Outer-Pale/chassis`; "setpiece" is `Outer-Pale/set-piece-project`. Neither has code yet.

**Chassis versions.** `0.1.0` is the empty packages (step 2's exit check names it). Issue 10 releases `0.1.1` with step 3's code, and issue 17 releases `0.1.2` with step 4's. **`0.2.0` is kept for step 9**, whose "Done when" has chassis 0.2.0 reach `sample` through Renovate and `copier update` (D-005).

**Standing CI checks** added once and run on every later PR: in chassis, issue 1's build, publint, attw and API Extractor, and issue 6's `grep -ri augur packages/` (REQ-3.19); in setpiece, issue 4's install check and issue 11's `.dockerignore` and `contracts/` diff checks.

**Open questions that gate an issue.** From spec §5. Stage 5 parks a gated issue until Harry answers.

| Question | Gates |
|---|---|
| Q-1 (I-6, I-7 in step 4) | none: the plan follows the spec's reading. A different answer adds work to issue 14 |
| Q-2 (internal token `iss`) | 14 |
| Q-3 (Problem `type` URI base) | 13, 16 (the Spectral problem rule), 17 (the Problem shape check) |
| Q-4 (secret file path) | 5, 11 |
| Q-5 (what serves `/livez` and `/readyz` in step 3) | 7, 8, 9, 10 (the generated `src/main.ts`) |
| Q-6 (contract package scope) | 10, 11 |
| Q-7 (who grants Actions access) | 4 (its exit check may need Harry in the package settings) |
| Q-8 (`keepAliveTimeout` value) | 12 (that one setting) |

## Step 2 · Chassis repo, packages, base image, Setpiece workspace

### Issue 1 · Chassis repo scaffold with the shared configs (chassis)

- **What:** root `package.json` (`packageManager` pnpm 12, `engines.node`), `.node-version`, `.npmrc` (registry map, `engine-strict`), `pnpm-workspace.yaml` (`minimumReleaseAge`, `trustPolicy`, `trustPolicyExclude`, `strictDepBuilds`, `allowBuilds`), changesets with a `fixed` group, `packages/chassis-tsconfig`, `packages/chassis-eslint-config`, and a CI workflow running install, build, publint, attw and API Extractor. The Renovate preset and a weekly Scorecard workflow.
- **Meets:** REQ-2.2, REQ-2.3, REQ-2.4, REQ-2.5 and REQ-2.12 (chassis side).
- **Proved by:** CI green; a CI step expects `tsc --noEmit` to fail on `test/fixtures/enum.ts`; `pnpm ls eslint typescript-eslint typescript` in the CI log; a CI step expects `pnpm install` under Node 25 to fail; a fixture install script not in `allowBuilds` fails `pnpm install`; a CI grep for `@setpiece/permissions-contract` finds nothing (REQ-2.11, chassis side).
- **Depends on:** nothing. **Size:** about 300 lines, mostly config.

### Issue 2 · Empty runtime packages, published at 0.1.0 with provenance (chassis)

- **What:** `packages/chassis-{core,http,db,events,authz,testing}`, each with one placeholder export, an API Extractor report and `tsc` emit; all eight packages in the `fixed` group; a publish workflow (`packages: write`) that publishes to GitHub Packages and attests each tarball; the `0.1.0` release.
- **Meets:** REQ-2.1, REQ-2.9 (the attesting half).
- **Proved by:** `npm view @outer-pale/chassis-<x>@0.1.0 --registry=https://npm.pkg.github.com` for all eight; `gh attestation verify` passes on a downloaded tarball and fails after one byte is changed; API Extractor fails CI on a deliberately added unlisted export; `.changeset/config.json` has one `fixed` group listing all eight; a CI grep finds no `export *` in any entry point.
- **Depends on:** issue 1. **Size:** about 250 lines.

### Issue 3 · The reusable workflow and the distroless base image (chassis)

- **What:** `.github/workflows/release.yml` as a reusable workflow (`workflow_call`): frozen install, `gh attestation verify` on every consumed `@outer-pale/*` tarball, `pnpm check`, tests, image build with BuildKit SBOM and provenance, push to GHCR by digest, cosign keyless signing, attestation. Every action SHA-pinned, `permissions:` on every job. `images/base/Dockerfile` `FROM gcr.io/distroless/nodejs26-debian13:nonroot`, built and signed through a caller workflow in the chassis repo at the git tag `v0.1.0`, which this issue cuts once `release.yml` exists (issue 2 publishes the packages without a git tag; the spec's step 2 test mechanics). `release.yml` takes the inputs a service build needs: a build context (the repository root), a Dockerfile path, and the package token as a BuildKit secret.
- **Meets:** REQ-2.7, REQ-2.8, REQ-2.9 (the verifying half).
- **Proved by:** the caller run's log showing each job; `cosign verify` of the base image against the `release.yml` identity regex from §4.10; `docker buildx imagetools inspect` showing an SBOM and provenance; `actionlint` and `zizmor` in CI; a grep finding no `uses:` without a 40-character SHA except the tag-pinned own-workflow call; a caller run fed a tampered tarball fails at the verify step; a fixture call builds `fixtures/svc/Dockerfile` from the repository root with the BuildKit secret.
- **Depends on:** issue 2 (attested tarballs to verify). **Size:** about 350 lines.

### Issue 4 · Setpiece workspace that installs the chassis with `GITHUB_TOKEN` (setpiece)

- **What:** a pnpm 12 workspace with Turbo, globs for `services/*` and `contracts/*`, a catalog pinning `@outer-pale/chassis-*` to `0.1.0`, `.node-version`, `.npmrc`, Renovate extending the chassis preset, weekly Scorecard, and a CI workflow whose job (`packages: read`, `GITHUB_TOKEN` only) installs all eight `@outer-pale/chassis-*@0.1.0` packages. Each package's Actions access settings grant `Outer-Pale/set-piece-project` read access (Q-7: if no API can set it, this is a `HARRY` step). A CI grep for `@setpiece/permissions-contract` (REQ-2.11; the name itself is recorded in the spec).
- **Meets:** REQ-2.4, REQ-2.5, REQ-2.6, REQ-2.10, REQ-2.11, REQ-2.12 (setpiece side). **Step 2's exit check.**
- **Proved by:** the setpiece CI run log resolving all eight packages with only `GITHUB_TOKEN`; `turbo run build --dry-run` and `pnpm -r ls --depth -1`; a CI step expects `pnpm install` under Node 25 to fail; a fixture install script not in `allowBuilds` fails `pnpm install`; the grep finds nothing.
- **Depends on:** issue 2. **Size:** about 200 lines.

## Step 3 · chassis-core, template v1, sample

### Issue 5 · Config loader, secret files and `config describe` (chassis)

- **What:** in `chassis-core`: load `config.yaml`, apply non-secret environment overrides, validate everything against the TypeBox schema in one pass, list every error and exit non-zero; refuse an override of a secret; read secrets only from files (path per Q-4); `config describe` with each setting's source and secrets hidden.
- **Meets:** REQ-3.5, REQ-3.6, REQ-3.7. **Gated by Q-4.**
- **Proved by:** unit tests: two invalid values and one secret override give three errors and a non-zero exit; a secret's name set in the environment changes nothing; `config describe` output holds no secret value and marks the override; a secret's value appears in no log line written during load.
- **Depends on:** issue 2. **Size:** about 350 lines.

### Issue 6 · Logger and exception reports (chassis)

- **What:** in `chassis-core`: the pino logger with the nine fixed fields, removal of declared secrets, and a 16 KB line cap; the exception reporter (C0024 X-1 to X-4, C-1 to C-3, S-1 to S-3, F-1, F-2) for uncaught errors and unhandled rejections, setting span status through the OpenTelemetry API (a no-op until issue 7 starts the SDK); the `grep -ri augur packages/` check added to CI.
- **Meets:** REQ-3.8, REQ-3.15, REQ-3.19 (the standing check).
- **Proved by:** unit tests: a 40 KB field gives one line under 16 KB with all nine fields; a fixture throws an uncaught error, exactly one report is written with the tenant, fingerprint and context kind, and the process exits non-zero within 2 s; with the OTLP endpoint unreachable the report is still on stdout; a declared secret's value appears in no line; the CI grep is green.
- **Depends on:** issue 5 (config names the secrets to remove). **Size:** about 380 lines.

### Issue 7 · Telemetry bootstrap (chassis)

- **What:** in `chassis-core`: start the OpenTelemetry SDK through Node's `--import` hook, OTLP to `OTEL_EXPORTER_OTLP_ENDPOINT`, the chassis's start-up span, and real trace and span ids in the logger and reporter.
- **Meets:** REQ-3.10; the trace-id fields of REQ-3.8 and REQ-3.15. **Gated by Q-5** (which start-up span exists before `chassis-http`).
- **Proved by:** an integration test with an OTLP receiver in a container receives the start-up span from a process started from `.ts` on Node 26 with `--import`; a log line and a report carry that span's `trace_id`.
- **Depends on:** issue 6. **Size:** about 200 lines.

### Issue 8 · Health routes, `chassis health` and drain (chassis)

- **What:** `/livez` and `/readyz` (process and draining only), `bin/health.js` for the exec-form check, the SIGTERM drain (not ready, stop new work, finish work in progress, last telemetry, exit within 20 s), and the test-only drain and throw fixtures the test image uses.
- **Meets:** REQ-3.11, REQ-3.12, REQ-3.13. **Gated by Q-5.**
- **Proved by:** an integration test: `/readyz` is 200, then 503 after SIGTERM while `/livez` stays 200; a fixture holding 10 s of work logs its completion line and the process exits before 20 s; a span ended during the drain reaches the OTLP receiver; `node bin/health.js` exits 0 against a healthy process and non-zero against a draining one.
- **Depends on:** issue 7. **Size:** about 300 lines.

### Issue 9 · `defineService` and `chassis declarations export` (chassis)

- **What:** `defineService({ name, config, uses, http })` wiring issues 5 to 8 together and refusing to start without a required setting or dependency; `chassis declarations export` writing `contracts/<name>/declarations.json` in the C0020 20.1 format for the sections in use.
- **Meets:** REQ-3.1, REQ-3.16 (the command). **Gated by Q-5** (what the `http` key takes in step 3).
- **Proved by:** unit tests: no required setting means a non-zero exit; a fixture service's export matches a committed golden file.
- **Depends on:** issue 8. **Size:** about 300 lines.

### Issue 10 · Copier template v1 with the two-stage Dockerfile (chassis)

- **What:** `template/` with the `platform` target: the `services/<name>/` files from §3.4 (core only) and `contracts/<name>/`; the two-stage `Dockerfile` (`pnpm deploy --filter <svc>`, then `FROM` the chassis base image by digest, with the exec-form `HEALTHCHECK`), reading the package token only through `RUN --mount=type=secret,id=npm`; tag `template-v1`; release the packages as `0.1.1`.
- **Meets:** REQ-3.3 (the Dockerfile), REQ-3.17. **Gated by Q-6, and by Q-5** (the generated `src/main.ts`).
- **Proved by:** `uvx copier copy` with the `platform` target into a scratch checkout lists only the §3.4 paths; `docker build` of the generated service from a scratch workspace root succeeds; `docker inspect` of that image shows the base digest and the `HEALTHCHECK`.
- **Depends on:** issues 3 (the base image digest) and 9. **Size:** about 300 lines.

### Issue 11 · `sample` on the host from a hand-written dev entry (setpiece)

- **What:** raise the catalog to `0.1.1`; generate `services/sample` and `contracts/sample` from template v1; the root `.dockerignore` (`secrets/`, `.env*`, `generated/`) with its CI check, and `inject-workspace-packages=true` in `.npmrc`; the hand-written `sample` entry in `compose.dev.yaml` (`build:` with the BuildKit secret, secret mounts per Q-4, the exec-form health check, `stop_grace_period: 30s`, `read_only`, the `fluentd` log driver with `fluentd-async`); a test override that builds the test image with the drain and throw fixtures; `sample` added to `platform/services.txt`; the committed `declarations.json` and a CI `chassis declarations export && git diff --exit-code contracts/` job; a CI grep finding no `pino(` call under `services/`.
- **Meets:** REQ-3.2, REQ-3.3 (setpiece side), REQ-3.4, REQ-3.9, REQ-3.10 (on the host), REQ-3.16 (the CI diff), REQ-3.18, and on the host REQ-3.5, REQ-3.7, REQ-3.12, REQ-3.13, REQ-3.15. **Step 3's exit check.** **Gated by Q-4 and Q-6.**
- **Proved by:** `scripts/up --dev` brings `sample` up healthy, and plain `scripts/up` does not start it; `docker inspect` shows one port, a non-root user, the base image digest and the health check's 5 s, 3 retries and 60 s; `docker exec sample node -v` prints `v26.`, `docker exec sample sh` fails, and the image has no `dist/` and no `.ts` under `contracts/`; `docker history` and `docker save` hold no token; a LogQL query finds `sample`'s line with `trace_id` as a field, also with the Collector stopped at start; the start-up span is in otel-lgtm; the test image shows the completion line, one report (also with the Collector stopped) and the drain span, and exits under 20 s; `sample` started with two invalid values and one secret override prints three errors and exits non-zero; `config describe` in `sample` hides every secret; `platform/services.txt` matches the base file's long-running services plus `sample`; the CI checks fail on a missing `.dockerignore` entry and on a stale `declarations.json`. The evidence for each step 3 "Done when" clause goes in `exit-evidence.md` at close.
- **Depends on:** issue 10, and E03 (`compose.base.yaml`, `scripts/up`). **Size:** about 300 lines.

## Step 4 · chassis-http, chassis-testing, template v2

### Issue 12 · The Fastify preset and schema-checked routes (chassis)

- **What:** in `chassis-http`: `http({ routes })` building Fastify 5 with the C0005 5.1 settings (`keepAliveTimeout` per Q-8), R-7's timeout refused above 18 s, `@fastify/otel` registered, the trace id as request id, and routes refused without schemas, with TypeBox 1.x validated as 2020-12.
- **Meets:** REQ-4.1, REQ-4.2, REQ-4.14. **Gated by Q-8** (one setting).
- **Proved by:** unit tests through `inject`: the instance's options; `hasPlugin('@fastify/otel')`; a request with `x-request-id: forged` logs the trace id instead; a route without a response schema stops start-up; `prefixItems` is enforced; a 19 s timeout is a config error.
- **Depends on:** issue 9. **Size:** about 300 lines.

### Issue 13 · Problem Details and reports from route handlers (chassis)

- **What:** in `chassis-http`: the RFC 9457 error handler with the C0009 9.2 members, mapping every thrown Problem, validation failure and listed status, and a 500 with no detail for an unknown error; wiring issue 6's reporter into it, so a throw gives one report and a 4xx gives none.
- **Meets:** REQ-4.8, REQ-4.15 (the chassis side). **Gated by Q-3.**
- **Proved by:** unit tests through `inject`: an invalid body gives 400 with `errors[0].pointer`; a thrown `Error('secret detail')` gives a 500 without that text and exactly one report; a 403 and a 422 give none; with the OTLP endpoint unreachable the throwing route still returns 500.
- **Depends on:** issue 12. **Size:** about 300 lines.

### Issue 14 · Test token minter and internal-token verification (chassis)

- **What:** in `chassis-testing`: a test JWKS and a minter for Ed25519 `at+jwt` internal tokens, with options for the bad tokens the checks need. In `chassis-http`: `jwtVerify` with the I-2 options, `createRemoteJWKSet` with its defaults, 401 on a missing or bad token (health routes exempt), 503 on a JWKS failure, a frozen `req.caller` from claims only, the chassis's own headers read only on a verified request, and `Authorization` and `Cookie` removed from logs.
- **Meets:** REQ-4.4, REQ-4.5, REQ-4.6, REQ-4.7, REQ-4.11. **Gated by Q-2.**
- **Proved by:** unit tests through `inject` with minted tokens: no token, `typ: JWT`, another `aud`, HS256 signed with the public key and no `jti` each give 401; a forged `x-user-id` is ignored and `req.caller` is frozen; `Authorization` and `Cookie` values never reach a log line; a closed JWKS port gives 503; `/readyz` needs no token; the no-token 401 holds with any environment variables set; a route declared `public: true` is refused at registration; `x-chassis-correlation-id` on a request with no valid token is not used as the correlation id; a grep of the chassis packages finds no verification switch.
- **Depends on:** issue 13. **Size:** about 400 lines; if the estimate grows, the minter (`chassis-testing`) becomes its own issue first.

### Issue 15 · Deadline and pagination (chassis)

- **What:** in `chassis-http`: `x-chassis-budget-ms` turned into an `AbortSignal`, only on a verified request; 504 with `retryable: false` on a spent budget, with no report; the pagination helper with a signed `pageToken`.
- **Meets:** REQ-4.9, REQ-4.10 (the runtime half), and REQ-4.7's budget clause.
- **Proved by:** unit tests: a budget of 0 with a valid token gives 504 and no report; a budget of 0 with no valid token gives 401, not 504; a 100 ms budget aborts a waiting handler; a tampered `pageToken` is refused.
- **Depends on:** issue 14. **Size:** about 250 lines.

### Issue 16 · OpenAPI export and the contract gates (chassis)

- **What:** the OpenAPI 3.1 export command; in the reusable workflow, the export-and-diff job, `oasdiff breaking` against the last release (nothing to compare until there is one; Harry, 8 Dec 2026, OUT-377), and Spectral with the platform ruleset: path majors, problem responses on every route, pagination parameters on every list, `camelCase` property names and `format: date-time` on time fields.
- **Meets:** REQ-4.3, REQ-4.10 (the Spectral half). **Gated by Q-3** (the Spectral problem rule).
- **Proved by:** fixture jobs: the diff job fails on an uncommitted change; `oasdiff` fails on a removed response field; Spectral fails on a fixture spec missing a problem response, on a `snake_case` property and on a time field without `date-time`.
- **Depends on:** issues 3 and 15. **Size:** about 350 lines.

### Issue 17 · `conformance()` with the step 4 checks (chassis)

- **What:** in `chassis-testing`: `conformance(service)` running the identity checks, the Problem shape check and the 504 check against a service through `inject`, naming each check; release the packages as `0.1.2`.
- **Meets:** REQ-4.12 (the suite). **Gated by Q-3** (the Problem shape check).
- **Proved by:** `conformance()` against a fixture service in the chassis repo passes and lists six checks.
- **Depends on:** issue 16. **Size:** about 250 lines.

### Issue 18 · Template v2 with the example route (chassis)

- **What:** template v2 adds `src/routes/index.ts`, `src/routes/example.ts` (`GET /v1/examples/{id}`, no database), `test/example.test.ts` and `test/conformance.test.ts`; tag `template-v2`.
- **Meets:** REQ-4.13 (the template).
- **Proved by:** `uvx copier copy` of v2 into a scratch workspace, then its tests pass with minted tokens and `GET /v1/examples/42` returns 200.
- **Depends on:** issue 17. **Size:** about 200 lines.

### Issue 19 · `sample` on template v2 and chassis 0.1.2 (setpiece)

- **What:** `copier update` `services/sample` to v2, raise the catalog to `0.1.2`, commit `contracts/sample/openapi.yaml`, add a throwing fixture route to the test build, and add the Setpiece root workflow that calls `Outer-Pale/chassis/.github/workflows/release.yml@v0.1.2` for each affected service (§4.10 "CI"), which runs the OpenAPI gates on `sample`.
- **Meets:** REQ-4.3 (in `sample`), REQ-4.12 (run in `sample`), REQ-4.13 (the update), REQ-4.15 (in `sample`). **Step 4's exit check.**
- **Proved by:** `copier update` applies cleanly; `pnpm --filter sample test` passes and names each conformance check; a throwing fixture route gives one report, and a 403 and a 422 give none; `GET /v1/examples/42` with a minted token is 200; `docker stop sample` during a slow example request lets it finish and exits under 20 s (REQ-3.13 repeated with a real route); setpiece CI runs the OpenAPI gates green through `release.yml`, and a run on a deliberately stale `openapi.yaml` is red.
- **Depends on:** issue 18, and issue 11. **Size:** about 200 lines.

## Coverage

| Requirement | Issue |
|---|---|
| REQ-2.1 | 2 |
| REQ-2.2, REQ-2.3 | 1 |
| REQ-2.4, REQ-2.5, REQ-2.12 | 1 (chassis), 4 (setpiece) |
| REQ-2.6, REQ-2.10 | 4 |
| REQ-2.11 | 1 (chassis), 4 (setpiece) |
| REQ-2.7, REQ-2.8 | 3 |
| REQ-2.9 | 2 (attest), 3 (verify) |
| REQ-3.1 | 9 |
| REQ-3.2, REQ-3.4, REQ-3.9, REQ-3.18 | 11 |
| REQ-3.3 | 10 (the Dockerfile), 11 (`.dockerignore`, `.npmrc`, the image checks) |
| REQ-3.5, REQ-3.6, REQ-3.7 | 5 (11 on the host) |
| REQ-3.8, REQ-3.15 | 6, 7 (trace ids) |
| REQ-3.10 | 7 (11 on the host) |
| REQ-3.11, REQ-3.12, REQ-3.13 | 8 (11 on the host) |
| REQ-3.16 | 9 (the command), 11 (the CI diff) |
| REQ-3.17 | 10 |
| REQ-3.19 | 6 (the standing CI check) |
| REQ-4.1, REQ-4.2, REQ-4.14 | 12 |
| REQ-4.3 | 16 (the gates), 19 (run on `sample`) |
| REQ-4.4, REQ-4.5, REQ-4.6, REQ-4.11 | 14 |
| REQ-4.7 | 14, 15 (the budget clause) |
| REQ-4.8 | 13 |
| REQ-4.9 | 15 |
| REQ-4.10 | 15 (runtime), 16 (Spectral) |
| REQ-4.12 | 17 (suite), 19 (in `sample`) |
| REQ-4.13 | 18 (template), 19 (update) |
| REQ-4.15 | 13 (chassis), 19 (in `sample`) |

## Linear

Each issue is created in team OUT, project "E04 · Chassis packages and the first service", after the plan review passes, with this plan's "What", "Meets" and "Proved by" in its "Agent notes" section (D-003).

Created on 2026-11-26, all in Backlog, with the "Depends on" lines as blocked-by relations:

| Issue | Linear | Issue | Linear |
|---|---|---|---|
| 1 | OUT-128 | 11 | OUT-138 |
| 2 | OUT-129 | 12 | OUT-139 |
| 3 | OUT-130 | 13 | OUT-140 |
| 4 | OUT-131 | 14 | OUT-141 |
| 5 | OUT-132 | 15 | OUT-143 |
| 6 | OUT-133 | 16 | OUT-144 |
| 7 | OUT-134 | 17 | OUT-145 |
| 8 | OUT-135 | 18 | OUT-147 |
| 9 | OUT-136 | 19 | OUT-156 |
| 10 | OUT-137 | | |
