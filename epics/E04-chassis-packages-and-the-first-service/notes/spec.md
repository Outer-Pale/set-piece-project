# E04 · Spec · Chassis packages and the first service

Build steps **2, 3 and 4** of the walking skeleton. Written 25 Nov 2026 by the overnight pipeline, stage 1.

This spec was written before gate G1 (E03) has passed, by Harry's answer to decision D-001 on 25 Nov 2026. Nothing here is built until E03 passes G1. Step 3's and step 4's exit checks also need step 1's `compose.base.yaml` (the Collector and otel-lgtm) on the target host.

**Sources**, cited by short name:

| Short name | File |
|---|---|
| §n | `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, section n |
| S1, S5, S7 | `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md` |
| M00nn | `docs/adr/00nn-*.md` (master, locked) |
| C00nn | `docs/chassis/adr/00nn-*.md` (chassis, Proposed; the checkpoint wins where they differ) |

## 1. Outcome

The chassis exists as published packages, and one generated service, `sample`, runs on it on the target host: it starts from `.ts` in the distroless image, logs and reports in the platform's shape, drains on stop, and refuses every bad internal token.

## 2. Exit criteria, word for word from §6 "Done when"

- **Step 2:** "Each chassis package grants the Setpiece repository Actions read access, and Setpiece CI installs `@outer-pale/chassis-core@0.1.0` with `GITHUB_TOKEN`"
- **Step 3:** "`sample` runs from `.ts` on Node 26 in the distroless image, with telemetry. A bad config lists every error and stops. `config describe` hides secrets. Logs carry the fixed fields and reach the store through Docker's `fluentd` log driver and the Collector's `fluentforward` receiver, with the JSON fields intact. SIGTERM drains within 20 s. A thrown error produces one report. The exec-form health check works. `/readyz` checks only the process and draining until step 6"
- **Step 4:** "Conformance identity checks pass: forged header ignored, ID token refused, wrong `aud` refused, HS256 refused. Problem shape. 504 on a spent budget"

## 3. Requirements

Each requirement names its source and the command or test that proves it. "Chassis repo" is `Outer-Pale/chassis`; "Setpiece" is `Outer-Pale/set-piece-project` (README, "Where the code lives").

### Step 2 · The chassis repo, packages, base image and the Setpiece workspace

**REQ-2.1 · Packages on one shared version.**
Given the chassis repo, when its packages are released, then `chassis-core`, `chassis-http`, `chassis-db`, `chassis-events`, `chassis-authz`, `chassis-testing`, `chassis-tsconfig` and `chassis-eslint-config` are published to GitHub Packages as `@outer-pale/chassis-<x>` at the same version, `0.1.0`, through a changesets `fixed` group, and the name in each `package.json` is the published name.
Source: §6 step 2 ("empty packages published to GitHub Packages"); §3.3 (package list, "one version, through a changesets `fixed` group"); C0004 4.2; C0019 19.1 and 19.6; M0027 ("released as versioned packages … to GitHub Packages").
Test: `npm view @outer-pale/chassis-<x>@0.1.0 --registry=https://npm.pkg.github.com` succeeds for each of the eight; `.changeset/config.json` has one `fixed` group listing them.

**REQ-2.2 · Packages ship JavaScript and types, ESM only, with a checked public surface.**
Given a chassis package, when it is built for publishing, then it contains JavaScript plus `.d.ts` emitted by `tsc` with `rewriteRelativeImportExtensions`, is ESM only, passes publint and `@arethetypeswrong/cli`, has an API Extractor report, and has no `export *` in an entry point.
Source: C0002 2.2; C0004 4.2 ("public API checked with API Extractor", "No `export *`").
Test: chassis repo CI runs `pnpm -r build`, `publint`, `attw --pack` and `api-extractor run`, and fails on a deliberately added unlisted export.

**REQ-2.3 · Shared TypeScript and lint configuration.**
Given `@outer-pale/chassis-tsconfig`, when a service extends it, then it sets the flags in C0002 2.3, including `erasableSyntaxOnly`, `verbatimModuleSyntax`, `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `noEmit`. Given `@outer-pale/chassis-eslint-config`, then it is an ESLint 10 flat config with typescript-eslint 8, and TypeScript is pinned below 6.1.
Source: C0002 2.3 and 2.6; C0019 "Corrections to ADR 2".
Test: a fixture file containing an `enum` fails `tsc --noEmit` with the shared config (C0002 "Confirm in the walking skeleton"); `pnpm ls eslint typescript-eslint typescript` shows ESLint 10.x, typescript-eslint 8.x and TypeScript below 6.1.

**REQ-2.4 · One Node version source.**
Given the chassis repo and Setpiece, then each has `.node-version` holding `26`, `engines.node` is `>=26.0.0 <27`, `.npmrc` sets `engine-strict=true`, and CI's `setup-node` reads `node-version-file: .node-version`.
Source: C0002 2.7; M0005.
Test: `cat .node-version` is `26` in both; CI logs show Node 26.x; `pnpm install` under Node 25 fails on the engine check.

**REQ-2.5 · pnpm and dependency intake.**
Given either repo, then it uses pnpm 12 pinned through `packageManager`, with `minimumReleaseAge: 4320`, `trustPolicy: no-downgrade` with `@outer-pale/*` in `trustPolicyExclude`, and `strictDepBuilds` with an explicit `allowBuilds` list; `.npmrc` maps `@outer-pale:registry=https://npm.pkg.github.com`.
Source: C0002 2.4; C0019 19.1 ("Reading", "pnpm trust checks") and 19.7.
Test: `pnpm config list` and `pnpm-workspace.yaml` show the settings; a dependency with an install script not in `allowBuilds` fails `pnpm install`.

**REQ-2.6 · The Setpiece workspace.**
Given Setpiece, then it is a pnpm workspace with Turbo, with workspace globs covering `services/*` and `contracts/*` (derived from the paths in C0004 4.4 and §3.4) and a pnpm catalog that holds the single `@outer-pale/chassis-*` version.
Source: §6 step 2 ("the Setpiece workspace"); C0002 2.5; C0004 4.5 V-4 ("kept on one chassis version through a pnpm catalog"); M0002.
Test: `pnpm -r ls --depth -1` lists the workspace; `turbo run build --dry-run` succeeds.

**REQ-2.7 · The reusable workflow.**
Given the chassis repo, then it has one reusable workflow, `.github/workflows/release.yml`, that a caller invokes at a pinned tag, which installs with a frozen lockfile, runs `pnpm check`, runs tests, and builds, signs and pushes an image. In step 2 the image it builds is the base image of REQ-2.8, through a caller workflow in the chassis repo, because Setpiece has no service until step 3 (a spec choice for step 2's test; from step 3, §4.10's caller and ref pins apply). Every action in it is pinned by commit SHA, every job declares `permissions:`, and no untrusted `${{ }}` expression reaches a `run:` step.
Source: §6 step 2 ("the reusable workflow"); C0019 19.2; M0027 ("one shared workflow that every service uses"); §4.10 "CI" and "How `release.json` is signed" (the image-signing workflow is `.github/workflows/release.yml`, called by tag, never by SHA).
Test: a named run of the workflow, called from a caller workflow at a tag, whose log shows the frozen-lockfile install, `pnpm check`, the tests, and the image build, sign and push; `cosign verify <image>@<digest> --certificate-oidc-issuer https://token.actions.githubusercontent.com --certificate-identity-regexp '^https://github.com/Outer-Pale/chassis/\.github/workflows/release\.yml@refs/tags/v[0-9]+\.[0-9]+\.[0-9]+$'` passes; `actionlint` and `zizmor` pass; a grep finds no `uses:` without a 40-character SHA except the tag-pinned call to the chassis's own workflow.

**REQ-2.8 · The distroless base image.**
Given the chassis repo, when its base image is built, then it is `FROM gcr.io/distroless/nodejs26-debian13:nonroot`, built with BuildKit `--sbom=true --provenance=mode=max`, pushed to GHCR by digest, and its digest is signed keyless with cosign 3 and attested with `actions/attest-build-provenance`.
Source: §6 step 2 ("the distroless base image"); §2 ("Image: Base image and entrypoint"); C0019 19.3; M0027 ("Images are signed when they are built", "tagged by their content, never `latest`").
Test: `cosign verify ghcr.io/outer-pale/<base>@<digest> --certificate-oidc-issuer https://token.actions.githubusercontent.com --certificate-identity-regexp '^https://github.com/Outer-Pale/chassis/'` succeeds; `docker buildx imagetools inspect` shows an SBOM and provenance.

**REQ-2.9 · Package tarballs carry provenance.**
Given a published chassis package, then its tarball is attested with `actions/attest-build-provenance`, and the reusable workflow checks consumed tarballs with `gh attestation verify`.
Source: C0019 19.1 ("Publishing").
Test: `gh attestation verify <tarball> --repo Outer-Pale/chassis` passes, and fails for a tarball with one byte changed (C0019 "Confirm in the walking skeleton").

**REQ-2.10 · Setpiece reads the packages with `GITHUB_TOKEN`.**
Given each published chassis package, when its Actions access settings are read, then `Outer-Pale/set-piece-project` has read access; and when Setpiece CI runs `pnpm install` with only `GITHUB_TOKEN` (`packages: read`), then `@outer-pale/chassis-core@0.1.0` installs.
Source: §6 step 2 "Done when"; C0019 19.1 ("Actions in Outer-Pale repos read packages with `GITHUB_TOKEN`, once each package grants them access").
Test: a Setpiece CI run log showing the install step resolving all eight `@outer-pale/chassis-*@0.1.0` packages, with no other token in the job's environment, so each package's grant is exercised. **This is step 2's exit check.**

**REQ-2.11 · The permissions contract package is named.**
Given the name of the `permissions` contract package, then it is `@outer-pale/permissions-contract`, recorded here, in this spec, before step 2 publishes anything, because the GitHub Packages scope must equal the owner.
Source: §4.17 P-12 (settle in step 2), which replaces `@setpiece/permissions-contract` in §4.14.
Test: `grep -r "@setpiece/permissions-contract"` finds nothing in the chassis repo or Setpiece. The package itself is step 8's.

**REQ-2.12 · Renovate and Scorecard.**
Given either repo, then it carries the chassis's Renovate preset (weekly, chassis packages grouped into one PR, minor and patch automerge on green, majors on approval, 3-day release age), and OpenSSF Scorecard runs weekly.
Source: C0004 4.5 V-4; C0019 19.2 and 19.7.
Test: `renovate.json` extends the preset; the Scorecard workflow has a weekly `schedule`.

### Step 3 · `chassis-core`, template v1, and `sample`

**REQ-3.1 · One `defineService` call.**
Given a service, then its whole bootstrap is one `defineService({ name, config, uses, http })` call in `src/main.ts`; and a missing required dependency or setting stops start-up. (C0004 4.3's "no environment variable switches off verification" is tested in step 4, by REQ-4.4.)
Source: C0004 4.3; §3.3 (`chassis-core` contents); §3.4 (`src/main.ts`, "one defineService call").
Test: a unit test starts `defineService` without a required setting and asserts a non-zero exit.

**REQ-3.2 · Runs from `.ts` on Node 26 in the distroless image.**
Given `sample`'s image, when it starts, then Node 26 runs `src/main.ts` by type stripping, with no build step and no `dist`, in the distroless `nonroot` image, with a read-only root and a writable `/tmp` only, listening on one port.
Source: §6 step 3 "Done when"; C0001 runtime contract (Process, Filesystem, Network rows); C0002 2.1; M0005.
Test: `docker inspect` shows a non-root `User`, one exposed port, and the chassis base image's digest (REQ-2.8) as the base layer; `docker exec sample node -v` prints `v26.`; `docker exec sample sh` fails (no shell); the container is healthy under `read_only: true`; the image holds no `dist/` folder.

**REQ-3.3 · Two-stage Dockerfile from the repository root.**
Given the template `Dockerfile`, then it has a `node:26` build stage that runs `pnpm deploy --filter <svc>` and a runtime stage `FROM` the chassis base image of REQ-2.8, by digest, with a `HEALTHCHECK` in the exec form of REQ-3.12 (§3.4: "FROM the chassis base image; HEALTHCHECK in exec form, as in 4.7"); the build context is the repository root; a committed root `.dockerignore` keeps out `secrets/`, `.env*` and `generated/`, with a CI check; `inject-workspace-packages=true` is set; and contract packages ship JSON and JavaScript, never `.ts`.
Source: §4.17 P-3 (settle in step 3); C0019 19.3 (build stage `node:26-slim`).
Test: the CI check fails when `.dockerignore` lacks an entry; `docker build` from the root succeeds; `grep inject-workspace-packages=true .npmrc`; `find contracts -name '*.ts'` inside the built image is empty.

**REQ-3.4 · The package token never enters an image.**
Given the build of `sample`, then the GitHub Packages token is read only through `RUN --mount=type=secret,id=npm`, from `~/.config/setpiece/packages-token`, and is absent from `docker history`.
Source: §4.10 "Building images on the host" ("Step 3 proves the build, and that the token is absent from `docker history`").
Test: `docker history --no-trunc <image>` and `docker save <image>` contain no occurrence of the token.

**REQ-3.5 · Configuration from a YAML file, overrides, and every error at once.**
Given `config/config.yaml` and a TypeBox config schema, when the service starts, then non-secret environment overrides are applied and validated with the file; an override of a setting marked secret is refused; and an invalid file or override lists **every** error and stops start-up with a non-zero exit.
Source: §6 step 3 "Done when"; M0013 (Decision and "Rules that follow"); C0014 superseded block ("Still stands: a YAML config file").
Test: start `sample` with a config holding two invalid values and one secret override; assert three errors on stdout and a non-zero exit.

**REQ-3.6 · Secrets only from files.**
Given a secret setting, then the chassis reads it only from a mounted file, never from the environment, and never logs it.
Source: M0013; C0001 runtime contract (Secrets row).
Test: setting the secret's name as an environment variable changes nothing; the value appears in no log line.

**REQ-3.7 · `config describe`.**
Given a running configuration, when `config describe` runs, then it prints each setting with whether it came from the file, an override or the default, and every secret is hidden.
Source: §6 step 3 "Done when"; M0013 "Rules that follow"; §3.3.
Test: `config describe` output contains no secret value and marks the overridden setting as an override.

**REQ-3.8 · Logs in one shape.**
Given any log line the chassis writes, then it is one JSON object on stdout carrying `time`, `level`, `msg`, `service`, `tenant`, `trace_id`, `span_id`, `correlation_id` and `event`; every declared secret is removed, not masked (the authorization and cookie headers, which exist only from step 4, are tested in REQ-4.7); services create no logger of their own; and every line is capped below 16 KB, truncating fields if it must.
Source: M0017 "Operational logs" and "Fastify: the logger is already built in"; §4.10 "Logs and the slot alert" (16 KB cap).
Test: a unit test logs a 40 KB field and asserts one line under 16 KB with all nine fields; a grep of `services/` finds no `pino(` call (the lint rule form is a spec choice).

**REQ-3.9 · Logs reach the store with their fields intact.**
Given `sample` on the target host with Docker's `fluentd` log driver (`fluentd-async: "true"`, `mode: non-blocking`) sending to the Collector's `fluentforward` receiver on `127.0.0.1:24224`, when it logs, then the line is found in otel-lgtm with its JSON fields as separate fields; and when the Collector is stopped while `sample` starts, `sample` still starts and its lines arrive later.
Source: §6 step 3 "Done when"; §4.10 "Logs and the slot alert"; M0017.
Test: a LogQL query in otel-lgtm for `sample`'s lines returns one with `trace_id` as a field; repeated with the Collector stopped at `sample`'s start.

**REQ-3.10 · Telemetry through OTLP.**
Given `sample`, then the chassis loads the OpenTelemetry SDK and sends traces and metrics over OTLP to `OTEL_EXPORTER_OTLP_ENDPOINT`, the Collector; the service adds no telemetry setup of its own.
Source: §6 step 3 ("with telemetry"); M0016; C0015 superseded block; C0001 runtime contract (Logs and telemetry row); C0002 "Confirm in the walking skeleton" (OTel's `--import` instrumentation works under type stripping).
Test: the chassis's own start-up span (which span is emitted before step 4 depends on Q-5; the name is a spec choice) from `sample` started with the SDK loaded through `--import` under type stripping is found in otel-lgtm by its service name.

**REQ-3.11 · Health routes; readiness until step 6.**
Given `sample`, then `/livez` checks the process only and `/readyz` checks **only the process and draining**; neither needs a token.
Source: §6 step 3 "Done when"; R-6; §4.7; M0028.
Test: `/readyz` answers 200 once started and 503 once SIGTERM is received, while `/livez` stays 200 during the drain.

**REQ-3.12 · The exec-form health check.**
Given `sample`'s Compose entry, then its health check is `["node", "/app/node_modules/@outer-pale/chassis-core/bin/health.js"]`, which calls `/readyz`, every 5 s, 3 retries, start period 60 s.
Source: §6 step 3 "Done when"; §4.7 ("Compose health check").
Test: `docker inspect --format '{{json .State.Health}}' sample` shows `healthy`; `docker inspect --format '{{json .Config.Healthcheck}}' sample` shows the exec-form test, a 5 s interval, 3 retries and a 60 s start period.

**REQ-3.13 · Drain on SIGTERM within 20 s.**
Given a request in progress, when `sample` receives SIGTERM, then it reports not ready, stops taking new requests, lets the request finish, sends its last telemetry and exits within 20 s; its Compose entry sets `stop_grace_period: 30s`.
Source: §6 step 3 "Done when"; R-7; §4.7; M0028 ("On a stop signal a service drains").
Test: a test image built from `sample` with a test-only fixture from `chassis-core` enabled (a spec choice; never in the real image) holds 10 s of work in progress (whether it is an HTTP request depends on Q-5); `docker stop` on it lets the work complete, which a completion log line shows, a span ended during the drain is found in otel-lgtm, and the container exits before 20 s. Step 4 repeats this with a real route. The exit code 0 on a clean drain is a spec choice: C0001 says only "exit non-zero on fatal error".

REQ-3.14 moved to step 4 as REQ-4.14 after review round 1.

**REQ-3.15 · One report per unexpected failure.**
Given an error the chassis catches (in step 3, an uncaught error or unhandled promise rejection, C0024 E-1; route handlers are covered by REQ-4.15 in step 4), then the chassis writes exactly one `error` log record with `exception.type`, `exception.message` (truncated), `exception.stacktrace`, the `event` code, trace and span ids, correlation id, service name and version, tenant, context kind and a fingerprint, with no request body, payload or secret; it sets the span status to error; and reporting never fails the work. On an uncaught error, the chassis reports, flushes for at most 2 s and exits non-zero.
Source: §6 step 3 "Done when"; C0024 E-1, E-2, X-1 to X-4, C-1 to C-3, S-1 to S-3, F-1, F-2; M0017 "Exception reports".
Test: the test image of REQ-3.13 runs a fixture that throws an uncaught error once; exactly one report is on stdout, and the process exits non-zero within 2 s of it; with the Collector stopped, the report is still on stdout.

**REQ-3.16 · `chassis declarations export`.**
Given `sample`'s `defineService` call, when `chassis declarations export` runs, then it writes `contracts/sample/declarations.json` in the C0020 20.1 format with the sections the service uses, the file is committed, and CI fails if it differs from a fresh export.
Source: §6 step 3 ("including `chassis declarations export`"); §5 row 35; C0020 superseded block ("Still stands: 20.1, the declarations format"); §1.2 "Discovery and declarations" (M0015).
Test: a CI job runs `chassis declarations export && git diff --exit-code contracts/`.

**REQ-3.17 · Template v1, `platform` target, core only.**
Given the Copier template at tag v1, when it is run with the `platform` target, then it generates `services/<name>/` (package.json, tsconfig.json, eslint.config.ts, Dockerfile, config/config.yaml, src/main.ts, src/config.ts, test/) with a `.copier-answers.yml`, and `contracts/<name>/`, and no Compose entry, Kong route, topic or connector.
Source: §6 step 3 ("template v1 (core only)"); §3.4; C0004 4.4.
Test: `uvx copier copy` with the `platform` target into a scratch Setpiece checkout; `git status` then lists only those paths.

**REQ-3.18 · `sample`, generated and run from a hand-written dev entry.**
Given `sample` generated from template v1, then it runs from a hand-written `sample` entry in `compose.dev.yaml` that uses `build:` and is loaded only by `scripts/up --dev`, and `platform/services.txt` lists the base file's services plus `sample`.
Source: §6 step 3 ("`sample` generated from it and run from a hand-written `compose.dev.yaml` entry"); §4.10 (the first three bullets, and "Step 3 writes it by hand, the base file's list plus `sample`").
Test: `scripts/up --dev` brings `sample` up healthy; `scripts/up` without `--dev` does not start it; `platform/services.txt` equals the sorted output of `docker compose -f compose.base.yaml config --services` for the long-running services, plus `sample`.

**REQ-3.19 · Names use the `chassis` prefix.**
Given any header, setting, span attribute or path the chassis defines in steps 3 and 4, then it uses the `chassis` prefix and never `augur` (for example `x-chassis-budget-ms`, `x-chassis-correlation-id`).
Source: R-1; §4.6 (header names).
Test: `grep -ri augur` over the chassis repo's packages finds nothing.

### Step 4 · `chassis-http`, `chassis-testing`, template v2

**REQ-4.1 · Fastify 5 wrapped, with safe defaults.**
Given `http({ routes })`, then the chassis builds the Fastify 5 instance; services never call `fastify()`. It sets `connectionTimeout` 10 s, `keepAliveTimeout` above the gateway's idle timeout (C0005 5.1; the number is Q-8), the request timeout from REQ-4.14, `bodyLimit` 1 MiB (overridable per route), `trustProxy` to the configured CIDR only, `return503OnClosing` on, the request id from the W3C trace id (never a client's `x-request-id`), the chassis logger, and the Problem error handler; and it registers `@fastify/otel` inside the chassis.
Source: §6 step 4; C0005 5.1; M0005; M0016 "Fastify" (`@fastify/otel`).
Test: a unit test reads the built instance's options; `fastify.hasPlugin('@fastify/otel')` is true; a request with `x-request-id: forged` logs the trace id instead.

**REQ-4.2 · Routes must declare schemas.**
Given a route without schemas for params, query, body and each response code, when the service registers it, then the chassis refuses it and start-up stops. Schemas are TypeBox 1.x, and Fastify validates them as JSON Schema 2020-12.
Source: C0005 H-1 and 5.2 (including "Confirm in the skeleton").
Test: a unit test registers a route with no response schema and asserts the start-up error; a 2020-12 keyword (`prefixItems`) is enforced.

**REQ-4.3 · OpenAPI 3.1, committed and gated.**
Given `sample`'s routes, then OpenAPI 3.1 is generated to `contracts/sample/openapi.yaml` and committed; CI fails on drift; `oasdiff breaking` runs against the last release, and until `sample` has one there is nothing to break, so the gate passes (Harry, 8 Dec 2026, OUT-377; it compared against `main` before); Spectral lints it with the platform ruleset (path majors, problem responses on every route, pagination parameters on every list).
Source: C0005 H-2, H-3, H-4; M0023 ("The contract"); C0009 "Conformance checks" (Spectral rules).
Test: CI jobs for export-and-diff, `oasdiff breaking` and `spectral lint`.

**REQ-4.4 · Every route needs a verified internal token.**
Given any route other than `/livez` and `/readyz` (which need no token, §4.7), when a request arrives without a valid internal token, then it gets 401 as a Problem; no route is public (`public: true` is suspended); and no configuration or environment variable turns verification off.
Source: C0006 I-1 and I-4, with its superseded block ("I-1's `public: true` is suspended"); §4.6 ("No public service routes in the skeleton").
Test: conformance check: a request with no `Authorization` header gets 401, whatever environment variables are set.

**REQ-4.5 · Token verification as RFC 9068.**
Given an internal token, then the chassis verifies it with `jose` `jwtVerify`: `typ: 'at+jwt'`, `algorithms: ['EdDSA']`, an exact `issuer`, `audience` equal to this service, `requiredClaims: ['sub','client_id','jti','iat']`, `maxTokenAge` and `clockTolerance: '30s'`; keys are Ed25519 with a `kid`.
Source: C0006 I-2 and I-7 (key type); C0006 6.2 "The tokens" (internal token, 60 s).
Test: conformance checks: **an ID token (`typ: JWT`) is refused**; **a token for another audience is refused**; **an HS256 token signed with the public key is refused**; a token without `jti` is refused. Each gets 401.

**REQ-4.6 · JWKS fetch and failure.**
Given the verifier, then it uses `createRemoteJWKSet` with its defaults (10 min cache, 30 s cooldown for an unknown `kid`, 5 s timeout), and a JWKS fetch failure gives 503, not 401.
Source: C0006 I-5.
Test: point the JWKS URL at a closed port; a request with a well-formed token gets 503 (`retryable: true` on it is a spec choice; I-5 says only "503, not 401").

**REQ-4.7 · Identity never comes from headers.**
Given a request, then the verified caller is a frozen, typed `req.caller` built only from the token's claims (`sub`, `client_id`, `tenant`, `scope`); a forged identity header, such as `x-user-id`, is ignored; and the chassis reads its own headers (`x-chassis-budget-ms`, `x-chassis-correlation-id`) only on a request with a valid internal token.
Source: C0006 I-3 and 6.2 "The tokens" (the internal token carries `tenant`); M0017 "Operational logs" (header removal); §5 rows 2, 3 and 4 (the `ctx` half); §4.6 (header names); M0017 (the correlation id: "never trusts one a caller sends").
Test: conformance check: **a forged `x-user-id` header is ignored**, so `req.caller.sub` equals the token's `sub`; a request carrying `Authorization` and `Cookie` logs neither value (M0017, removed not masked); `Object.isFrozen(req.caller)` is true; `x-chassis-budget-ms: 0` on a request with no valid token gives 401, not 504.

**REQ-4.8 · Problem Details, one shape.**
Given any error response, then it is `application/problem+json` per RFC 9457, with `type` (a stable URI listed in the OpenAPI document), `status` equal to the HTTP status, `code`, `retryable`, `errors[]` with JSON Pointers for validation failures, and never `tenant`; the chassis maps every thrown Problem, validation failure, 401, 403, 404, 409, 412, 422, 429, 503 and 504 to it; an unknown error becomes a 500 with no internal detail.
Source: §6 step 4 ("Problem shape"); C0009 9.2; M0023 ("Errors"); §5 row 25.
Test: conformance check: an invalid body gets 400 with `errors[0].pointer`; a thrown `Error('secret detail')` gets 500 whose body does not contain `secret detail`.

**REQ-4.9 · The deadline.**
Given a request with a valid internal token and `x-chassis-budget-ms`, then the chassis turns it into an `AbortSignal` for the handler; a request arriving with no budget left gets **504** with `retryable: false`; and a service that received the spent budget does not report it (C0024 E-3: reported "by the service that set the budget, and not by the services it passed through"). The setting side is step 8's, with the outbound client; in steps 4 to 7 the edge sets the budget (C0009 9.6).
Source: §6 step 4 ("504 on a spent budget"); C0009 9.6 (as amended by R9); M0023 ("Deadlines"); C0024 E-3; §5 row 21 (the `chassis-http` half).
Test: conformance check: `x-chassis-budget-ms: 0` with a valid token gets 504 and `retryable: false`, and no report is written; a handler that waits past a 100 ms budget sees its signal aborted.

**REQ-4.10 · Paths, names and lists.**
Given a route, then its path starts with the major version (`/v1/…`), resources are `/v1/<plural-noun>/{id}`, JSON names are `camelCase` and times are RFC 3339 UTC; a list route takes `pageSize` (declared default and maximum) and `pageToken`, and returns `items[]` and `nextPageToken`, with the token signed by the chassis and no total count by default.
Source: C0009 9.1, 9.5 and 9.7; M0023 (Versions, Lists, Naming).
Test: Spectral rules for path majors, pagination parameters, `camelCase` property names and `format: date-time` on time fields; a unit test that a tampered `pageToken` is refused (400 is a spec choice; C0009 9.5 gives no status).

**REQ-4.11 · `chassis-testing`: a token minter and a test JWKS.**
Given a service's tests, then `@outer-pale/chassis-testing` mints real Ed25519 `at+jwt` internal tokens against a test JWKS, and route tests use Fastify `inject` with them; no test turns verification off.
Source: §6 step 4 ("`chassis-testing` (token minter)"); §3.3; C0006 I-4; M0026 ("Fastify: one built-in feature does most of the route testing").
Test: `sample`'s route tests pass using only minted tokens; a grep finds no verification switch.

**REQ-4.12 · `conformance()` with the identity checks.**
Given `sample`, when `test/conformance.test.ts` runs `conformance()` from `chassis-testing`, then it runs the identity checks (forged header ignored, ID token refused, wrong `aud` refused, HS256 refused), the Problem shape check and the 504 check, against the service itself.
Source: §6 step 4 "Done when"; §4.14 ("`conformance()` grows one step at a time from step 4 … Step 9 adds the broken fixtures"); M0026 (Conformance layer).
Test: `pnpm --filter sample test` passes, and its output names each check. **This is step 4's exit check.**

**REQ-4.13 · Template v2 adds an example route with no database.**
Given the Copier template at tag v2, then it adds `src/routes/index.ts` and `src/routes/example.ts` with one schema-declared `GET /v1/examples/{id}` route that uses no database, and its tests; `sample` is updated to v2 with `copier update`.
Source: §6 step 4 ("template v2 adds an example route with no database"); §3.4 (the files); §4.6 and S1 (the route `GET /v1/examples/{id}`).
Test: `uvx copier update` in `services/sample` applies cleanly, and `GET /v1/examples/42` with a minted token returns 200 through `inject`.

**REQ-4.14 · Request timeout.**
Given the chassis's HTTP defaults, then the request timeout is 15 s by default and a service may raise it to 18 s at most; a value above 18 s is a config error.
Source: R-7; §4.7. Refusing rather than clamping follows C0004 4.3 ("A missing required dependency or setting stops startup. It never logs a warning and carries on") and M0013 ("a bad value stops the service before it takes traffic"). This replaces C0005 5.1's 30 s. It sits in step 4 because the setting belongs to `chassis-http` (§3.3); if Q-5 puts an HTTP listener in step 3, it applies there too.
Test: a unit test sets 19 s and asserts the config error.

**REQ-4.15 · Reports from route handlers.**
Given a route handler, when it throws, then exactly one report is written (as REQ-3.15) and the response is a 500 Problem; when the request is refused with a 4xx, such as 403 or 422, no report is written.
Source: C0024 E-1 and E-2; M0017 "Exception reports"; §6 step 3 "Done when" ("A thrown error produces one report"), repeated with a real route.
Test: an `inject` test of a throwing fixture route counts one report; a 422 and a 403 count none; with the Collector stopped, the throwing route still returns 500.

## 4. Traceability matrix

Every item §5 and §6 give steps 2, 3 and 4, mapped to the requirements above. No K-item belongs to these steps: K-1 to K-6 are step 1's.

| Item | What | Given to these steps by | Requirement |
|---|---|---|---|
| M0002 | Platform services in one repository; the chassis in its own | §1.2 "Repositories"; §6 step 2 "the Setpiece workspace" | REQ-2.6 |
| M0005 | Node 26 and Fastify | §1.2 "Language and tooling" | REQ-2.4, REQ-3.2, REQ-4.1 |
| M0013 | Config file, overrides, secrets as files | §6 step 3 | REQ-3.5, REQ-3.6, REQ-3.7 |
| M0016 | OpenTelemetry, OTLP, `@fastify/otel` | §6 step 3 | REQ-3.10, REQ-4.1 |
| M0017 | Log fields, exception reports | §6 step 3 | REQ-3.8, REQ-3.9, REQ-3.15, REQ-4.15 |
| M0023 | REST conventions | §6 step 4 | REQ-4.3, REQ-4.8, REQ-4.9, REQ-4.10 |
| M0026 | Testing layers, `inject`, conformance | §4.14 (conformance from step 4) | REQ-4.11, REQ-4.12 |
| M0027 | Packages on GitHub Packages, signed images, one workflow | §6 step 2 | REQ-2.1, REQ-2.7, REQ-2.8 |
| M0028 | Health routes and drain | §6 step 3 | REQ-3.11, REQ-3.12, REQ-3.13 |
| C0001 | Runtime contract | §6 step 3 | REQ-3.2, REQ-3.6, REQ-3.10 |
| C0002 | Toolchain | §6 step 2 | REQ-2.2, REQ-2.3, REQ-2.4, REQ-2.5 |
| C0004 | Chassis, template, upgrades | §6 step 3 | REQ-2.1, REQ-3.1, REQ-3.17 |
| C0005 | Fastify, TypeBox, contract rules H-1 to H-4 | §6 step 4 | REQ-4.1, REQ-4.2, REQ-4.3 |
| C0006 I-1 | Every route needs a token | §6 step 4 | REQ-4.4 |
| C0006 I-2 | `jwtVerify` options | §6 step 4 | REQ-4.5 |
| C0006 I-3 | Frozen `req.caller`; no identity from headers | §6 step 4 | REQ-4.7 |
| C0006 I-4 | No switch-off; minted test tokens | §6 step 4 | REQ-4.4, REQ-4.11 |
| C0006 I-5 | JWKS defaults; 503 on fetch failure | §6 step 4 | REQ-4.6 |
| C0006 I-6 | Outbound token source | §6 step 4 lists it | Not built here: §6 step 3 moves the token source to step 8. See Q-1 |
| C0006 I-7 | Ed25519 keys with `kid`; next key published first | §6 step 4 lists it | REQ-4.5 (the verifying side). Rotation is after the skeleton (§4.15). See Q-1 |
| C0009 | Sync conventions, not idempotency | §6 step 4 | REQ-4.8, REQ-4.9, REQ-4.10. 9.4 (`ETag`, `If-Match`) is in step 6's "Done when" |
| C0019 | Supply chain and release | §6 step 2 | REQ-2.1, REQ-2.5, REQ-2.7, REQ-2.8, REQ-2.9, REQ-2.10, REQ-2.12 |
| C0020 20.1 | Declarations format | §6 step 3 (`declarations export`) | REQ-3.16 |
| C0024 | Exception tracking | §6 step 3 | REQ-3.15, REQ-4.9 (the receiving side), REQ-4.15 |
| R-1 | `chassis` prefix | §1.3 ("Prefix: 1", so in force from step 1) | REQ-3.19, REQ-4.7, REQ-4.9 |
| R-6 | What `/readyz` fails on | §1.3 (blocks step 3) | REQ-3.11 |
| R-7 | 15 s / 18 s timeout, 20 s drain, 30 s grace | §1.3 (blocks step 3) | REQ-3.13, REQ-4.14 |
| P-3 | Two-stage Dockerfile, `.dockerignore`, workspace injection | §4.17 (step 3) | REQ-3.3 |
| P-12 | `@outer-pale/permissions-contract` | §4.17 (step 2) | REQ-2.11 |
| §4.10 build token | The package token reaches the build only as a BuildKit secret; step 3 proves it | §4.10 "Building images on the host" | REQ-3.4 |
| §6 step 3 dev entry | `sample` from a hand-written `compose.dev.yaml` entry; `platform/services.txt` by hand | §6 step 3; §4.10 | REQ-3.18 |
| §6 step 4 template v2 | Template v2 adds an example route with no database | §6 step 4 | REQ-4.13 |
| §5 row 2 | Every service checks an internal token addressed to it | `chassis-http` | REQ-4.4, REQ-4.5 |
| §5 row 3 | No identity from headers (the chassis half) | `chassis-http` | REQ-4.7 |
| §5 row 4 | Tenant from the token only (the `ctx` half) | `ctx` | REQ-4.7 |
| §5 row 21 | Deadline and 504 (the `chassis-http` half) | `chassis-http` | REQ-4.9 |
| §5 row 25 | Problem Details | `chassis-http` | REQ-4.8 |
| §5 row 26 | Ready, alive and drain (the core half) | Core | REQ-3.11, REQ-3.12, REQ-3.13 |
| §5 row 28 | Config and secrets | Core | REQ-3.5, REQ-3.6, REQ-3.7 |
| §5 row 29 | Log fields and correlation id | Core | REQ-3.8, REQ-4.7 |
| §5 row 30 | Traces (the HTTP half) | OTel | REQ-3.10, REQ-4.1 |
| §5 row 31 | One report per unexpected failure | Core | REQ-3.15, REQ-4.15 |
| §5 row 35 | Code and declarations agree (the export half) | Export | REQ-3.16 |
| §5 row 38 | Conformance suite (step 4's checks; the broken fixtures are step 9's) | `chassis-testing` | REQ-4.12 |

Left out on purpose, because the sources put them in other steps: idempotency (C0009 9.3, step 6), `ETag` and `If-Match` (step 6), the outbound client and token source (step 8), Kong routes and header stripping at the edge (step 5), reporting a spent budget from the service that set it (§5 row 21's outbound client, built in step 8 per §6 step 8), signing pins and deploy checks (step 9), and Renovate plus `copier update` reaching chassis 0.2.0 (step 9, §5 row 37).

## 5. Open questions

The sources do not answer these. None is guessed in the requirements.

- **Q-1 · I-6 and I-7 in step 4.** §6 step 4's "Implements" cell lists C0006 I-1 to I-7, but §6 step 3 says "the outbound client follows in step 8, with the token source" (I-6), and §4.15 puts signing-key rotation (I-7's "next key published before it is used") after the skeleton. This spec builds neither in step 4. Confirm.
- **Q-2 · The internal token's `iss`.** I-2 requires an exact `issuer`, but no source names the issuer string `edge-auth` puts on internal tokens. Step 4 needs a value to verify against, and step 5 must mint the same one.
- **Q-3 · The Problem `type` URI base.** C0009 9.2 gives `https://augur.dev/problems/...`. R-1 removes `augur` from permanent identifiers and settles a schema URL on an owned domain, but names no base for Problem types, which are also permanent once clients read them.
- **Q-4 · The secret file path.** C0001 says `/run/secrets/augur/`; R-1 says the secret path takes the `chassis` prefix; §4.10 and the connector config use Compose's default `/run/secrets/<name>`. Is a chassis service's path `/run/secrets/chassis/<name>` or `/run/secrets/<name>`?
- **Q-5 · What serves `/livez` and `/readyz` in step 3.** `chassis-http` arrives in step 4, but step 3's `sample` must answer the exec-form health check. Does `chassis-core` start a minimal listener of its own, or does step 3 already use a Fastify instance that step 4 later wraps?
- **Q-6 · Which contract packages take the `@outer-pale` scope.** P-12 renames only `permissions`' contract package. C0005 H-5 names `@setpiece/<service>-contract` for every service, and §4.14 says app repositories get contract packages from GitHub Packages, where the scope must equal the owner. Does `sample`'s contract package become `@outer-pale/sample-contract` too?
- **Q-7 · Granting Actions access.** Step 2's exit check needs each package to grant `Outer-Pale/set-piece-project` Actions read access. The sources do not say who sets it or how. The plan must check whether it can be done from CI or needs Harry in the package settings.
- **Q-8 · `keepAliveTimeout`.** C0005 5.1 sets it "above the ingress idle timeout". No source gives Kong 3.9's upstream keep-alive idle timeout as the platform configures it, so step 4 has no number to exceed.
