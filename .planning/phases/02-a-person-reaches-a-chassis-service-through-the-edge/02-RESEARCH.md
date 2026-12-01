# Phase 2: A person reaches a chassis service through the edge - Research

**Researched:** 2026-12-01
**Domain:** Chassis packages and CI (steps 2 to 4, already specified in E04), plus step 5: the stateless `edge-auth`, tenant list, generated Keycloak realm and Kong config, `pnpm platform:generate`, `scripts/build-local` (no spec before this document)
**Confidence:** MEDIUM. Steps 2 to 4 are reuse of a reviewed spec (HIGH). Step 5 is derived from the design checkpoint and verified against Kong 3.9.1, Keycloak and keycloak-config-cli sources read this session (MEDIUM). Everything that depends on Phase 1's real files is inferred (D-01 to D-04) and listed in the Assumptions Log.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

Harry chose not to discuss these areas. Every decision below is inferred from the sources, on the assumption that Phase 1 passes. Each one names its source and what changes if the assumption fails.

#### Running alongside Phase 1
- **D-01:** Assume G1 is go: the host carries the stack, K-1 and K-2 pass, so **R-0 option A stands** (Kong 3.9 `pre-function`/`post-function` Lua calling `edge-auth`). Build the edge on option A now. If K-1 fails and Harry picks option B, the Kong generator and the `edge-auth` call path are reworked. `edge-auth` itself (a stateless token-exchange service) carries over. — **Reversibility:** costly — option B replaces the generated `kong.yaml`, the Lua and the gateway container in `compose.base.yaml`.
- **D-02:** Order the work so that what CI can prove comes first: the chassis packages, base image, reusable workflow, Setpiece workspace and CI, `chassis-core`, `chassis-http`, `chassis-testing`, template v1/v2 and `sample`'s `inject`-level conformance suite. None of these needs the host. Host-level checks (log driver to the Collector, telemetry in otel-lgtm, exec-form health check, drain under `docker stop`, the Kong-to-`sample` call) come last and run once Phase 1's `compose.base.yaml`, `scripts/up` and `scripts/secrets-init` are merged.
- **D-03:** Phase 2 consumes Phase 1's files (`compose.base.yaml`, the §4.12 networks, `scripts/up`, `scripts/secrets-init`, the hand-written Keycloak realm, the Kong 3.9 container) as Phase 1 defines them. It does not write its own copies. Where Phase 2 needs a file before Phase 1 has merged it, it codes against the shape in design-checkpoint §4.10 and §4.12 and reconciles when Phase 1 merges.
- **D-04:** Phase 1's K-4 (the Keycloak token carries `typ: at+jwt`, the edge client in `aud`, `client_id` and `tenant_id`) is assumed to pass with the five realm settings in §4.6. Step 5's generated realm replaces Phase 1's hand-written one.

#### Internal token and edge (E04 Q-1, Q-2, Q-8; step 5)
- **D-05 (Q-1):** Step 4 builds neither C0006 I-6 (the outbound client and token source, which §6 step 3 puts in step 8) nor I-7's key rotation (§4.15 puts it after the skeleton). Keys are still Ed25519 with a `kid`, as REQ-4.5 says.
- **D-06 (Q-2):** The internal token's `iss` is `http://edge-auth:8080`, the base URL of the service that issues it and serves its JWKS, reached by Compose name (M0015). `chassis-http` verifies it as an exact match, and `edge-auth` mints it. It is one config value on each side. — **Reversibility:** reversible — a config value, changed in step together while the skeleton has no outside clients.
- **D-07 (Q-8):** Kong 3.9's upstream keep-alive idle timeout defaults to 60 s (`upstream_keepalive_idle_timeout`). The generated config leaves it at the default, and `chassis-http` sets `keepAliveTimeout` to 65 s. The phase's research confirms the default against Kong 3.9's docs.
- **D-08 (step 5, no spec):** No E05 spec exists. The researcher writes step 5's requirements from design-checkpoint §4.6 and §4.10, scenario S1 and C0006: the stateless `edge-auth` with `/v1/authorize` and its JWKS; `deploy/tenants.yaml`; the generated `keycloak/realm.json` applied by `keycloak-init` with `keycloak-config-cli` (fallback `kcadm.sh` as §4.6 says); `pnpm platform:generate` for `kong.yaml`, `compose.services.yaml` and the route part of `edge-auth/clients.json`; the stub `edge-auth` removed. `/v1/service-tokens` is not needed for S1's identity half; build it only if the planner shows S1 needs it.

#### Permanent names (E04 Q-3, Q-4, Q-6)
- **D-09 (Q-3):** Problem `type` URIs follow R-1's schema URL rule. No owned domain is named in any source, so they use R-1's stated no-domain form: `https://outer-pale.github.io/set-piece-project/problems/<code>`. `augur.dev` is never used. — **Reversibility:** one-way — clients read Problem `type` URIs for good once published; changing them breaks every client that matches on them. **Harry to confirm or name a domain before the first release that publishes a Problem type** (planner: `checkpoint:decision` before the task that fixes the base).
- **D-10 (Q-4):** A chassis service reads its own secrets from `/run/secrets/chassis/<name>` (R-1 lists the secret path among the names that take the `chassis` prefix; the checkpoint wins over C0001's `/run/secrets/augur/`). Compose mounts them there with the long-form `secrets: target:`. Off-the-shelf containers keep Compose's default `/run/secrets/<name>`, as Phase 1 sets them up. — **Reversibility:** costly — the path is in the chassis config loader, the template and every service's Compose entry.
- **D-11 (Q-6):** `sample`'s contract package is `@outer-pale/sample-contract`, and every service's contract package takes the `@outer-pale` scope. GitHub Packages needs the scope to equal the owner (the reason behind P-12), and §4.14 has app repositories read contract packages from it. — **Reversibility:** one-way once published — a package name on GitHub Packages cannot be renamed.

#### Chassis start-up and package access (E04 Q-5, Q-7)
- **D-12 (Q-5):** Q-5 came from steps 3 and 4 being separate gates. In one phase they no longer are. `/livez` and `/readyz` are served by `chassis-http`'s Fastify instance from the start; `chassis-core` owns the ready and draining state and the drain on SIGTERM. `sample`'s first host run happens after `chassis-http` exists (D-02), so there is no interim listener. REQ-3.13's drain test uses a real route.
- **D-13 (Q-7):** GitHub has no REST API for a package's "Manage Actions access" setting, so granting `Outer-Pale/set-piece-project` read access to each of the eight `@outer-pale/chassis-*` packages is a step for Harry in each package's settings, once, after the first publish. The planner makes it a `checkpoint:human-action` before step 2's exit check (REQ-2.10).

### Claude's Discretion
- How Phase 2 is split into GSD plans. The E04 plan's 19 issues (`epics/E04-chassis-packages-and-the-first-service/notes/plan.md`) are a reviewed starting point for steps 2 to 4; step 5 needs new plans.
- The spec choices E04 already marks as such (start-up span name, the drain fixture, exit code 0 on a clean drain, `retryable` on the JWKS 503, 400 for a tampered `pageToken`).

### Deferred Ideas (OUT OF SCOPE)
- If Phase 1 fails K-1: rework Phase 2's Kong generator and edge call path for R-0 option B (D-01).
- An owned domain for Problem types and event schema URLs (D-09).
- C0006 I-6 and I-7 (D-05): step 8 and after the skeleton.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| SVC-01 | Service from the template runs on Node 26 in the distroless image with health routes, telemetry, drain within 20 s | E04 REQ-3.2, 3.3, 3.10 to 3.13, 3.17, 3.18; host checks in "Validation Architecture" |
| SVC-02 | Bad config stops and lists every error; `config describe` hides secrets | E04 REQ-3.5 to 3.7 (chassis CI `inject`/process tests); secret path D-10 verified mechanism below |
| SVC-03 | Fixed log fields reach the store; thrown error gives one exception record and a 500 Problem with no detail | E04 REQ-3.8, 3.9, 3.15, 4.8, 4.15 |
| SVC-04 | Setpiece CI installs chassis packages with `GITHUB_TOKEN` and runs each changed service's checks and conformance suite | E04 REQ-2.1 to 2.12, 4.12; D-13 verified (no REST API); new REQ-5.22 (CI jobs) |
| IDN-01 | A person's Keycloak token through Kong reaches `sample` as a 60 s internal token addressed to `sample` | New REQ-5.2 to 5.4, 5.6 to 5.11, 5.15, 5.20; verified Keycloak claim shape and Kong plugin order |
| IDN-02 | Forged headers, ID tokens, wrong `aud`, HS256, unknown or reserved tenant refused | E04 REQ-4.5, 4.7 (service side) plus new REQ-5.7, 5.8, 5.12 (edge side, hermetic) and REQ-5.21 (host) |
| IDN-04 | Spent time budget answers 504 without onward call | E04 REQ-4.9, 4.12 (`inject`, chassis/Setpiece CI); not producible through Kong by design (see Pitfall 12) |
| PLAT-03 | Every generated platform file comes from declarations by `pnpm platform:generate`; CI fails on stale output | New REQ-5.13 to 5.18, 5.22 |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

Source: `/home/user/set-piece-project/CLAUDE.md` and the global `~/.claude/CLAUDE.md`.

- Authority order: `docs/adr/` (29 master records, locked, do not edit) > `epics/E01-…/notes/design-checkpoint.md` (R-0 to R-16, P-1 to P-15, §6) > `checkpoint-scenarios.md` > `docs/chassis/adr/`. Cite a file and section for every requirement or decision. Linear descriptions and epic plans are indexes, never sources.
- Do not edit `docs/chassis/adr-combined.md` (generated); ADR 0017 gap in the chassis set is deliberate.
- CI today runs only `node scripts/adr-check.mjs` (Node 22). Phase 2 adds Setpiece CI jobs; the ADR check must stay green.
- Commit and PR titles: `docs(<EPIC>): <what> (<OUT-NNN>)` per CLAUDE.md. Phase 2 is code, not docs; the epic code for this phase's PRs needs a ruling (Open Question 7).
- Anything that needs Docker runs on `harry-msi-server`; the cloud environment has no Docker daemon (verified: `docker info` here prints only the client section).
- Done means a check passed; write the check first. Before a PR opens run the `jit:run` skill (global CLAUDE.md section 4).
- Scratch and review reports go in `.work/`, never committed.
- Each GSD plan becomes a Linear sub-issue of OUT-195 when written.

## Summary

Phase 2 is two jobs. Steps 2 to 4 (chassis repo, packages, base image, reusable workflow, `chassis-core`, `chassis-http`, `chassis-testing`, templates v1 and v2, `sample`) already have a reviewed spec, REQ-2.1 to REQ-4.15 in `epics/E04-chassis-packages-and-the-first-service/notes/spec.md`, and its eight open questions are closed by CONTEXT D-05 to D-13. This document does not restate them; it only adds what changed (D-12 removes the interim listener), what is verified externally, and which E04 requirements change owner. Step 5 has no spec, so this document writes it: 22 requirements, REQ-5.1 to REQ-5.22, with sources and tests, below.

The step 5 design is small once it is split cleanly. `edge-auth` is a stateless chassis service with three routes (`POST /v1/authorize`, a JWKS, and the usual health routes). All of its decisions are made by a pure function `authorize({authorization, route, method, path}) -> {internalToken, correlationId, budgetMs} | Problem`, with a thin HTTP adapter on top. That one structural choice limits the damage if K-1 fails and R-0 option B (Caddy `forward_auth`) replaces the Lua: only the adapter and the Kong generator change. The generator (`pnpm platform:generate`, in `platform/generate/` per §3.3) is a deterministic pure function from `contracts/*/declarations.json`, `deploy/tenants.yaml` and a hand-kept table of platform services to seven committed files. CI proves PLAT-03 by regenerating and diffing, and can also validate the generated Kong file (`kong config parse`) and the generated realm (a Keycloak container plus `keycloak-config-cli`) without the host, because GitHub-hosted runners have Docker. Only the final Kong-to-`sample` call, the log-driver path and the drain need `harry-msi-server`.

Four findings change the plan compared with the design text. (1) Keycloak does not put `tenant_id` in the token as a claim of its own: with the Organization Membership mapper's "Add organization attributes" option the token carries `organization: { "<alias>": { "tenant_id": ["<uuid>"] } }`, so `edge-auth` must read that nested shape. (2) `keycloak-config-cli` silently ignored the `organizations` section on Keycloak 26.4+ until its 6.6.0 release (24 Nov 2026), so the image must be `6.6.0-26.8.1` or later and `keycloak-init` must verify the organization exists afterwards. (3) Kong Service `retries` defaults to 5 and route `strip_path` defaults to `true`; both must be set explicitly by the generator. (4) The declarations JSON shape is specified nowhere beyond a section list (C0020 20.1), yet it is the contract between chassis step 3/4 (producer) and the step 5 generator (consumer) across two repositories. It must be fixed as a versioned schema exported by `chassis-core` before either side is built.

**Primary recommendation:** Start the three independent tracks in parallel from day one: (A) chassis repo and packages (E04 issues 1 to 4, ends at the D-13 human step), (B) the Setpiece generator, tenant list, realm generation and Keycloak/Kong CI jobs against fixture declarations, which need no chassis code at all, and (C) the hand-off contract between them, the declarations schema v1. Then build `chassis-core`/`chassis-http`, then `edge-auth`, then run the host checks and G2 last.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Header stripping, rate limit, calling `edge-auth`, forwarding the internal token | API Gateway (Kong, Lua) | — | R-0 option A: `pre-function` strips, `rate-limiting`, then `post-function` calls (§4.6) |
| Verify the Keycloak token, resolve the tenant, mint the internal token | API / Backend (`edge-auth`, chassis service) | — | ADR 0012: validation at the edge; ADR 0006 keeps identity work out of Kong |
| Verify the internal token on every request, build frozen `req.caller` | API / Backend (every service, `chassis-http`) | — | C0006 I-1 to I-4; ADR 0012 "in addition to, not instead of" |
| Tenant list (id and alias) | Repository file (`deploy/tenants.yaml`), read by generator and `edge-auth` | Identity provider (Keycloak attribute, derived) | §4.4: the tenant id is owned by the platform, Keycloak holds a copy |
| Realm, organizations, five token settings | Identity provider config (`keycloak-init`, generated `realm.json`) | Generator | §4.6: realm as code; generator writes it from `tenants.yaml` |
| Routes, Kong Services, timeouts, health checks | Generated file (`kong/kong.yaml`) | Generator, declarations | §4.10 table; Kong is DB-less so the file is the only config |
| Container wiring for each service | Generated file (`compose.services.yaml`) | Generator | §4.10 table |
| Image build for development | Host script (`scripts/build-local`) | Docker BuildKit | §4.10 "Building images on the host" |
| Stale-output detection | CI (Setpiece) | — | PLAT-03: regenerate and diff |
| Package install access | GitHub (package settings, human) | CI (`GITHUB_TOKEN`) | D-13: no API exists |

## Standard Stack

Versions are what the registry returned on 2026-12-01; `minimumReleaseAge: 4320` (REQ-2.5) means pnpm will resolve the newest version older than 3 days, which is not always the one shown.

### Core
| Library | Version (registry, 2026-12-01) | Purpose | Why Standard |
|---------|---------|---------|--------------|
| fastify | 5.12.8 (2026-11-02) | HTTP framework inside `chassis-http`, including `edge-auth` | M0005; REQ-4.1 |
| jose | 6.2.19 (2026-11-30) | Verify Keycloak tokens, verify and mint internal tokens, JWKS | C0006 I-2; ADR 0012 rejects `@fastify/jwt`. Option names `typ`, `algorithms`, `requiredClaims`, `maxTokenAge`, `clockTolerance` and remote-JWKS `timeoutDuration`, `cooldownDuration`, `cacheMaxAge` exist in 6.2.18's published types [VERIFIED: npm pack jose@6.2.18, `dist/types/types.d.ts:361-581`, `dist/types/jwks/remote.d.ts:34-44`]. `calculateJwkThumbprint` and `importPKCS8` are exported [VERIFIED: `dist/types/index.d.ts:27,36`] |
| typebox | 1.4.7 | Schemas for config, routes, `clients.json`, `tenants.yaml`, declarations | REQ-4.2 (TypeBox 1.x) |
| yaml | 2.9.1 | Read `tenants.yaml`; write `kong.yaml`, `compose.services.yaml` deterministically | Do not hand-roll a YAML emitter |
| pino | 10.4.0 | Chassis logger (inside `chassis-core`) | REQ-3.8 |
| vitest | 5.1.2 | Test runner | M0026 "Unit: Vitest"; chassis ADR 0018 "Decided: A, Vitest" (Proposed record, no contradiction in the checkpoint) |
| turbo / pnpm / @changesets/cli | 2.11.13 / 12.25.1 / 3.1.0 | Workspace, install, release | REQ-2.5, REQ-2.6, REQ-2.1 |
| publint / @arethetypeswrong/cli / @microsoft/api-extractor | 0.3.25 / 0.18.5 / 7.60.2 | Package surface checks | REQ-2.2 |

### Supporting (images, not npm)
| Image | Version | Purpose | When |
|-------|---------|---------|------|
| `adorsys/keycloak-config-cli` | `6.6.0-26.8.1`, digest `sha256:1fafe0823820981c5d33d0e7682a27a817f4a178ab6933387a5c2fca366f92f2`, pushed 2026-11-24 [VERIFIED: Docker Hub API `hub.docker.com/v2/repositories/adorsys/keycloak-config-cli/tags/6.6.0-26.8.1`] | `keycloak-init` | Step 5. Must be 6.6.0 or later (Pitfall 1) |
| Keycloak | 26.8.x (whatever Phase 1 pins by digest) | Identity provider | Reuse Phase 1's digest in the CI realm job |
| `kong:3.9` | 3.9.5 is the newest 3.9 tag (`git ls-remote` shows 3.9.3, 3.9.4, 3.9.5) | Gateway; `kong config parse` in CI | Reuse Phase 1's digest |
| `gcr.io/distroless/nodejs26-debian13:nonroot` | per REQ-2.8 | Service runtime | Step 2 |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| keycloak-config-cli | `kcadm.sh` script in the same container | §4.6's stated fallback. Needed only if the spike in REQ-5.3 fails |
| One `realm.test.json` superset | Two layered imports | Layering lets remote-state management delete what the first file created (Pitfall 3) |
| `@testcontainers/keycloak` | plain `docker run` in the CI job | The package does not exist (below) |

**Installation:** by the chassis packages and the workspace catalog (REQ-2.6); `platform/generate/` depends on `yaml` and `typebox` only. Run on Node 26 type stripping, no build (`erasableSyntaxOnly`, REQ-2.3).

**Version verification:** `npm view <pkg> version time.modified` run this session for every npm package in the table; results above.

## Package Legitimacy Audit

Run through `gsd-tools query package-legitimacy check --ecosystem npm …` on 2026-12-01.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| fastify | npm | created 2016-10 | 22.5M/wk | github.com/fastify/fastify | SUS (`too-new`: latest version published 2026-11-02) | Flagged, see note |
| jose | npm | created 2014-02 | 222M/wk | github.com/panva/jose | SUS (`too-new`: latest published 2026-11-30) | Flagged, see note |
| typebox | npm | n/a | n/a | n/a | SUS (`too-new`) | Flagged, see note |
| @fastify/otel | npm | n/a | n/a | n/a | SUS (`too-new`: published 2026-11-25) | Flagged, see note |
| vitest | npm | n/a | 177.7M/wk | n/a | SUS (`too-new`) | Flagged, see note |
| testcontainers | npm | n/a | 11.3M/wk | n/a | SUS (`too-new`) | Flagged, see note |
| @changesets/cli, turbo, @microsoft/api-extractor | npm | n/a | n/a | n/a | SUS (`too-new`) | Flagged, see note |
| pino, yaml, publint, @arethetypeswrong/cli | npm | n/a | n/a | n/a | OK | Approved |
| `@testcontainers/keycloak` | npm | — | — | — | **SLOP** (`does-not-exist`) | **REMOVED** from all recommendations |

**Note on the SUS rows.** The seam's only reason is `too-new`, meaning the *newest version* was published within days, not that the package is new (fastify and jose are 10 and 12 years old with tens of millions of weekly downloads; `npm view fastify time` shows 5.12.8 on 2026-11-02, `npm view jose time` shows 6.2.19 on 2026-11-30). REQ-2.5's `minimumReleaseAge: 4320` already makes pnpm skip versions younger than 3 days, which resolves the signal. Per the protocol the planner still adds **one** `checkpoint:human-verify` at the first lockfile commit (Setpiece and chassis) to confirm the resolved versions are at least 3 days old, rather than one per package. No `postinstall` script was reported for any package.

**Packages removed due to SLOP verdict:** `@testcontainers/keycloak`. `chassis-testing`'s design text lists "Testcontainers for … Keycloak" (§3.3); use `testcontainers`' generic container, or plain `docker run` in CI, for Keycloak. `@platformatic/kafka` is Phase 4's, not audited here.
**Packages flagged SUS:** see table; one human-verify checkpoint at lockfile creation.

## Architecture Patterns

### System Architecture Diagram

```
 person (Keycloak access token, typ at+jwt, aud edge client)
        |  HTTPS 443, self-signed cert in the skeleton
        v
 +--------------------------------------------------------------+
 | Kong 3.9 DB-less  (kong.yaml, GENERATED)                     |
 |  per generated route, plugin order by priority:              |
 |   pre-function 1000000  strip Authorization, Cookie,         |
 |        x-chassis-*, forwarded-identity; keep token in        |
 |        kong.ctx.shared                                       |
 |   rate-limiting 910     local, by real client address        |
 |   opentelemetry 14, prometheus 13   (generated, Phase 6)     |
 |   post-function -1000   POST edge-auth /v1/authorize, 2 s    |
 |  Keycloak routes: NO pre-function (3 path prefixes only)     |
 +--------+--------------------------+--------------------------+
          | 200 + 3 headers           | on non-200: edge-auth status
          | (internal token,          | + Problem body; call fails -> 503
          |  correlation id, budget)  v
          |                    client gets the refusal
          v                   
 +-----------------+  JWKS  +-------------------------------+
 | upstream:sample |<-------| edge-auth (chassis service)   |
 | chassis-http:   |  http  |  /v1/authorize  (none-internal)|
 | verify EdDSA    | edge-  |  /.well-known/jwks.json        |
 | typ at+jwt, iss |  auth: |  reads: clients.json,          |
 | aud=sample,     |  8080  |  tenants.yaml (RO mounts),     |
 | frozen req.caller        |  signing key (secret file)     |
 +-----------------+        |  JWKS fetch --> Keycloak certs |
                            +--------------+----------------+
                                           | idp network
                                           v
                                   Keycloak 26.8 + organizations
                                   realm applied by keycloak-init
                                   (keycloak-config-cli 6.6.0)

 BUILD TIME (Setpiece repo)
 contracts/*/declarations.json --+
 deploy/tenants.yaml ------------+--> pnpm platform:generate --> kong/kong.yaml
 platform table (edge-auth,      |                              compose.services.yaml
   keycloak, base services) -----+                              edge-auth/clients.json
                                                                keycloak/realm.json (+ realm.test.json)
                                                                platform/services.txt
 CI: regenerate + git diff --exit-code; kong config parse; realm job
```

### Recommended Project Structure (Setpiece repo, additions)

```
platform/
  generate/               # pnpm platform:generate; TS run by Node 26, no build
    main.ts               # reads inputs, validates, writes outputs; --check mode
    inputs.ts             # TypeBox schemas: declarations v1 (re-exported from chassis-core), tenants, platform table
    kong.ts  compose.ts  realm.ts  clients.ts
    lua/pre.lua  lua/post.lua   # LIFTED from Phase 1's proven kong.yaml, not rewritten
  services.txt            # generated from step 5 (P-7)
deploy/tenants.yaml       # committed; fixed UUID per tenant
kong/kong.yaml            # generated (replaces Phase 1's hand-written file)
keycloak/realm.json  keycloak/realm.test.json   # generated
edge-auth/clients.json    # generated (route part only in this phase)
compose.services.yaml     # generated
services/edge-auth/       # from the platform template, then customised
services/sample/
contracts/edge-auth/ contracts/sample/
scripts/build-local  scripts/edge-check
.github/workflows/ci.yml  # adds generate-check, kong-parse, realm jobs and the reusable-workflow caller
```

### Pattern 1: `edge-auth` is a pure function plus a thin adapter
**What:** `authorize(input, deps)` takes `{authorization, route, method, path}` and injected `{keycloakJwks, clients, tenants, signer, clock}`, returns either `{internalToken, correlationId, budgetMs}` or a Problem value. The Fastify route only parses the body and maps the result to headers or a Problem.
**When to use:** always; this is what makes the IDN-02 refusals hermetically testable (no Keycloak needed) and what limits the R-0 option B blast radius (D-01).
**Example (shape, not final code):**
```typescript
// services/edge-auth/src/authorize.ts  (sketch; claim names verified, see "Verified values")
import { jwtVerify, SignJWT, calculateJwkThumbprint } from 'jose'
export async function authorize(i: AuthorizeInput, d: Deps): Promise<Ok | Refusal> {
  const route = d.clients.routes[i.route]            // keyed by the template Kong sends, never from the body
  if (!route) return refuse(403, 'route-not-declared')
  const { payload } = await jwtVerify(strip(i.authorization), d.keycloakJwks, {
    typ: 'at+jwt', algorithms: d.cfg.keycloakAlgs, issuer: d.cfg.keycloakIssuer,
    audience: d.cfg.edgeClientId, requiredClaims: ['sub', 'client_id', 'jti', 'iat', 'exp'],
    clockTolerance: '30s',
  })                                                 // JWTClaimValidationFailed -> 401; fetch failure -> 503
  const tenant = resolveTenant(payload.organization, d.tenants)   // exactly one org, one tenant_id value, listed, not nil
  return mint(route, payload, tenant, d)             // EdDSA, typ at+jwt, 60 s, aud = route.service
}
```

### Pattern 2: Generator as a pure function with two modes
`generate(inputs) -> Map<path, string>`; `main.ts` either writes the map (atomically: temp file then rename) or, with `--check`, compares each file to disk and exits non-zero listing differing files. Same code path, so a CI pass means the committed files equal fresh output. Output rules: sorted keys, two-space indent, LF, one trailing newline, no timestamps or absolute paths, `yaml` `stringify` with `sortMapEntries: true`, `lineWidth: 0`.

### Pattern 3: Platform-service table inside the generator
`edge-auth` and `keycloak-init` do not fit the declarations model (it needs `idp` as well as `services`, a dependency on `keycloak-init` (P-1), two read-only mounts and a signing-key secret). Keep a small hand-written, typed table in the generator (`platform/generate/platform-services.ts`) for exactly these, sourced from §4.12 (network membership), P-1 and §4.6 (mounts). Do not invent `uses: keycloak` in chassis declarations for this.

### Anti-Patterns to Avoid
- **Reading target service, timeout or callers from the `/v1/authorize` body.** §4.6: `edge-auth` "takes the target service, the timeout and the callers from its own `clients.json`".
- **Deriving the tenant from a top-level `tenant_id` claim.** There is none (Pitfall 2).
- **Layering two Keycloak imports into one realm** (Pitfall 3).
- **Rewriting the Lua.** Lift Phase 1's K-1-proven `pre-function`/`post-function` text verbatim into `platform/generate/lua/` and template only the route string.
- **Putting route templates into Lua unescaped** (Pitfall 7).
- **Giving `edge-auth` a database, events, or `/v1/service-tokens`** in this phase (§6 step 5, D-08).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| JWT verify/sign, JWKS fetch and cache, thumbprint for `kid` | custom crypto or JWT parsing | `jose` | C0006 I-2, I-5, I-7; algorithm and `typ` pinning are exactly what hand-rolled code gets wrong |
| Deterministic YAML output | string concatenation | `yaml` `stringify` with sorted entries | Quoting, block scalars for the Lua |
| Keycloak realm application and organizations | `curl` loops against the admin API | `keycloak-config-cli` (fallback `kcadm.sh`) | §4.6; idempotent reconcile |
| Kong config validation | regexes over `kong.yaml` | `kong config parse <file>` in the pinned image | Command exists in 3.9.1 [VERIFIED: `kong/cmd/config.lua:95` `if args.command == "db_import" or args.command == "parse" then`] |
| Rate limiting, active/passive health checks, plugin ordering | Lua | Kong `rate-limiting` (local), Upstream `healthchecks` | §4.6 |
| Stale-output check | a hash manifest | `generate --check` plus `git diff --exit-code` | Single code path |
| Test tokens | ad-hoc `jose` calls in each test | `chassis-testing` minter (REQ-4.11), made configurable on `alg`, `typ`, `aud`, claims so it can also mint Keycloak-like tokens | One minter, the same one that mints the bad tokens |

**Key insight:** every security-relevant decision in this phase (alg, `typ`, `iss`, `aud`, tenant, header stripping) is a one-line option to a library or a fixed string in generated config. The risk is in the glue (claim shapes, defaults, ordering), not in algorithms, so tests must hit the glue with real artefacts (a real Keycloak token shape, a real `kong config parse`).

## Step 5 Requirements (new; REQ-5.x)

Same style as E04. "Source" cites a file and section. "Where" says which pipeline proves it (chassis CI, Setpiece CI, host). All runs on Node 26 unless noted. Spec choices (not given by any source) are marked **(spec choice)**.

### A. Tenant list, realm, `keycloak-init`

**REQ-5.1 · `deploy/tenants.yaml`.**
Given the file, then it holds `tenants:` entries `{ alias, id, name }`; `id` is a UUID chosen once and never changed; `alias` matches `^[a-z0-9][a-z0-9-]*$` (Keycloak organization aliases cannot contain spaces, [CITED: adorsys.github.io/keycloak-config-cli/organizations/configuration/ "Cannot contain spaces"]); aliases and ids are unique; the nil UUID `00000000-0000-0000-0000-000000000000` is refused; it is validated by a TypeBox schema in the generator and again by `edge-auth` at start-up (a bad file stops start-up and lists every error, as REQ-3.5). The committed file holds one development tenant in this phase (Assumption A14).
Source: §4.4 "The deployment's tenant list is committed as `deploy/tenants.yaml`: a fixed UUID per tenant, chosen once at first install, plus the organisation's alias"; "The reserved platform tenant is `00000000-0000-0000-0000-000000000000`, and `edge-auth` refuses it."
Where/Test: Setpiece CI. Generator unit tests with a table of bad files (duplicate alias, nil UUID, bad alias, missing id); `edge-auth` start-up test with the same table.

**REQ-5.2 · Generated realm and test superset.**
Given `deploy/tenants.yaml`, when `pnpm platform:generate` runs, then it writes `keycloak/realm.json` containing: `organizationsEnabled: true` [VERIFIED: Keycloak `RealmRepresentation.java:225` `protected Boolean organizationsEnabled;`]; one organization per tenant with `alias`, `name` and `attributes: { tenant_id: [<id>] }` (attribute values are lists of strings in the representation [VERIFIED: `OrganizationRepresentation.java:36` `private Map<String, List<String>> attributes;`]); the edge client; and the five settings of §4.6: (1) an audience mapper that puts the edge client in `aud`, (2) `organization` as a default client scope, (3) "Add organization attributes" (`addOrganizationAttributes: "true"`) on the Organization Membership mapper (provider id `oidc-organization-membership-mapper`, [VERIFIED: `OrganizationMembershipMapper.java:59-60` `PROVIDER_ID = "oidc-organization-membership-mapper"`, `ADD_ORGANIZATION_ATTRIBUTES = "addOrganizationAttributes"`]), (4) `access.token.header.type.rfc9068: "true"` on each client [VERIFIED name: `AdvancedTab.tsx:103` `"access.token.header.type.rfc9068"`; effect: `DefaultTokenManager.java:256-258` returns `TokenUtil.TOKEN_TYPE_JWT_ACCESS_TOKEN` when `isUseRfc9068AccessTokenHeaderType()` and `"JWT"` otherwise], (5) a `client_id` claim mapper (the at+jwt setting only changes the header type, so the mapper is still needed, as §4.6 setting 5 says). It also writes `keycloak/realm.test.json`, the same realm plus: test users with passwords taken from a mounted secret file, a test client with direct access grants, a second client without the edge audience scope (for the wrong-`aud` case), and the negative-case organizations of REQ-5.12 (unknown tenant, nil tenant, two `tenant_id` values, a user in no organization, a user in two). The mapper should live on one shared client scope that every client lists, so a new client cannot miss it.
Source: §4.6 "Keycloak realm as code (`keycloak-init`) sets five things"; §4.4; `epics/E03-prove-the-host/notes/spec.md:145` E-1 (hand-written realm, test user password "not in the committed realm").
Where/Test: Setpiece CI: `generate --check`; unit tests assert each of the five settings by JSON path; realm job in REQ-5.22 proves they work.

**REQ-5.3 · `keycloak-init`.**
Given `compose.base.yaml`, then `keycloak-init` is a one-shot container from `adorsys/keycloak-config-cli@sha256:1fafe08…` (6.6.0 or later), on `idp`, `depends_on keycloak: service_healthy`, applying **exactly one** file chosen by `SEED_TEST_USERS` (`realm.test.json` when `true`, else `realm.json`), set `true` by `scripts/up --dev` and CI, never by deploy; it is safe to run on every `scripts/up`; after the import it checks through the Admin API that every organization in `tenants.yaml` exists with its `tenant_id` attribute and exits non-zero otherwise (a silent drop of `organizations` must fail loudly, Pitfall 1); and the real `edge-auth` `depends_on keycloak-init: service_completed_successfully` (P-1). If the organizations spike fails, a `kcadm.sh` script in the same container does the same (§4.6 fallback).
Source: §4.6 "`keycloak-init` runs `keycloak-config-cli` (pinned image) … Step 5 proves that `keycloak-config-cli` manages organisations and their attributes. If it cannot, the fallback is a `kcadm.sh` script in the same container"; "applied only when `SEED_TEST_USERS=true`. That is set by `scripts/up --dev` and CI, and never by deploy"; §4.17 P-1 ("`edge-auth` (the stub, then the real one) depends on `keycloak-init`").
Where/Test: Setpiece CI (realm job, REQ-5.22) for the import and the post-check; host for ordering and idempotency (`scripts/up` twice, nothing duplicated; reuse E03 A-1's listing of realms, organizations, users).

**REQ-5.4 · The Keycloak token shape (K-4 repeated on the generated realm).**
Given the generated test realm, when a test user signs in with the test client, then the access token header has `typ: at+jwt`; the payload has the edge client in `aud`, `client_id`, `iss` equal to the realm's public URL, and `organization` equal to `{ "<alias>": { "tenant_id": ["<tenant id>"] } }`. A user in no organization or in two gets no usable claim (Pitfall 2).
Source: §6 step 1 K-4 (repeated here as step 5's `keycloak-init` "takes over"); §4.4 "Organisation attributes arrive as arrays of strings. `edge-auth` requires exactly one `tenant_id` value (R5-R3, critical)"; Keycloak source for the claim shape (below).
Where/Test: Setpiece CI realm job decodes the token with `jq`; host `scripts/edge-check` repeats it through Kong's Keycloak token route.

### B. `edge-auth`

**REQ-5.5 · The `none-internal` route kind.**
Given `chassis-http`, then a route may declare `auth: 'none-internal'` only when the service name is `edge-auth`; any other service that declares it fails to start; such a route is listed in the service's OpenAPI document; `declarations.json` marks it so the generator never writes it into `kong.yaml` (and fails the run if asked to). Released as chassis `0.1.3` (`0.2.0` stays with step 9 per the E04 plan).
Source: §4.6 "These routes are declared `auth: 'none-internal'`. That route kind is allowed **only in `edge-auth`**. It is never written into `kong.yaml`, and it is listed in `edge-auth`'s OpenAPI document. The chassis refuses it in any other service."; §6 step 5 ("the `none-internal` route kind").
Where/Test: chassis CI unit tests (start `defineService({name:'other'})` with such a route: non-zero exit; name `edge-auth`: starts); Setpiece CI generator test.

**REQ-5.6 · `POST /v1/authorize` contract.**
Given a request body `{ authorization, route, method, path }` (TypeBox, `additionalProperties: false`, body limit 16 KiB **(spec choice)**), then on success it answers 200 with headers `x-chassis-internal-token` (the raw JWT), `x-chassis-correlation-id` and `x-chassis-budget-ms`; the target service, the budget and the allowed callers come only from `clients.json` keyed by `route`; a `route` not in `clients.json` is refused 403 **(spec choice)**, a `method` that differs from the route template's method is refused 400 **(spec choice)**; every refusal is an RFC 9457 Problem using D-09's base; the status mapping is: missing or malformed `authorization`, bad token, expired token, wrong `typ`, `alg`, `iss` or `aud` -> 401; valid token but tenant unknown, reserved, missing or ambiguous, or `callers` not allowing a person -> 403; Keycloak JWKS unreachable -> 503 with `retryable: true` **(spec choice, as REQ-4.6)**. The correlation id is generated by `edge-auth` (`crypto.randomUUID()`), never taken from any request.
Source: §4.6 ("That call is `POST http://edge-auth:8080/v1/authorize` … The body is `{ authorization, route, method, path }`, and the timeout is 2 s"; "`edge-auth` looks up the target service and everything else from `route` in its own `clients.json`"); `epics/E03-prove-the-host/notes/spec.md:163` F-2 ("answers `POST /v1/authorize` with 200 and the headers `x-chassis-internal-token`, `x-chassis-correlation-id` and `x-chassis-budget-ms`"); M0017 (correlation id never trusted from a caller); S1.
Where/Test: Setpiece CI, `inject` tests of `services/edge-auth` with a test Keycloak JWKS.

**REQ-5.7 · Verifying the Keycloak token.**
Given `Authorization: Bearer <token>`, then `edge-auth` verifies with `jwtVerify` and: `typ: 'at+jwt'`, `algorithms` from config (default `['RS256']`, Assumption A4), `issuer` an exact string equal to the realm's public URL (§4.12: "It checks `iss` against the public issuer URL (`KC_HOSTNAME`), not the internal one"), `audience` equal to the edge client id, required claims `sub`, `client_id`, `jti`, `iat`, `exp`, `clockTolerance: '30s'`; the key set is `createRemoteJWKSet` on `http://keycloak:8080/realms/<realm>/protocol/openid-connect/certs` with the defaults of C0006 I-5 (10 min cache, 30 s cooldown, 5 s timeout). An ID token (`typ: JWT`), an HS256 token signed with the realm public key, a token whose `aud` lacks the edge client, an expired token and an unsigned token are each refused 401. The token's own `jku`/`x5u` headers are never followed (`jose` does not).
Source: §4.6 and §4.12 bullet above; C0006 I-2 and I-5; RFC 9068 §4 as cited in C0006.
Where/Test: Setpiece CI, `inject` against a test JWKS with RS256 keys minted by `chassis-testing`; one test per refusal.

**REQ-5.8 · Resolving the tenant.**
Given a verified Keycloak token, then the `organization` claim must be an object with exactly one key; that entry's `tenant_id` must be an array of exactly one string; that string must equal the `id` of the `tenants.yaml` entry whose `alias` equals the key; it must not be the nil UUID. Anything else is 403: no `organization` claim, two or more keys, zero or two `tenant_id` values, an alias missing from the list, an id that does not match the list, the nil UUID.
Source: §4.4 ("`edge-auth` takes the tenant from that attribute. It refuses an organisation that is missing from the list, or whose attribute does not match it"; "`edge-auth` refuses a token that names no organisation or more than one"; reserved tenant); claim shape [VERIFIED: `OrganizationMembershipMapper.java:166-199`, `value.put(o.getAlias(), claims)` with `claims.putAll(o.getAttributes())`, returned as a map when `JSON_TYPE` is `JSON`].
Where/Test: Setpiece CI, table-driven `inject` tests with claim shapes from the table above.

**REQ-5.9 · Minting the internal token.**
Given an authorized request, then `edge-auth` signs with `jose` `SignJWT`, `alg: EdDSA`, header `typ: 'at+jwt'` and `kid` = the RFC 7638 thumbprint of the public key (`calculateJwkThumbprint`), claims `iss` = the configured edge issuer (`http://edge-auth:8080`, D-06), `aud` = the route's target service, `sub` and `client_id` copied from the Keycloak token, `tenant` = the resolved tenant id, `scope` = the Keycloak token's `scope` string (empty string when absent) **(spec choice)**, `jti` = a fresh UUID, `iat` = now, `exp` = `iat` + 60 s. No `act` claim (onward tokens come after the skeleton). The claim set must be accepted by `chassis-http`'s verifier (REQ-4.5: `typ 'at+jwt'`, `algorithms ['EdDSA']`, exact `issuer`, `audience`, `requiredClaims ['sub','client_id','jti','iat']`, `maxTokenAge`, `clockTolerance '30s'`) with no shared test double.
Source: C0006 6.2 table row "Internal access token … 60 s … `sub`, `client_id`, `tenant`, `scope`, `act`, `jti`, `iat`"; REQ-4.5; D-05, D-06; §4.10 (Ed25519 key, PKCS#8 PEM).
Where/Test: Setpiece CI: a contract test in `services/edge-auth` mints with the real minting function and verifies with the **exported verifier of the chassis package** (a chassis package, not `sample`'s source, so ADR 0002's "no service imports another's source" holds); assert `exp - iat === 60`, `aud` equals the route's service, `kid` equals the JWKS entry. Prefer one exported TypeBox `InternalTokenClaims` in `chassis-http`, imported by both verifier and minter.

**REQ-5.10 · JWKS and key loading.**
Given the signing key secret, then `edge-auth` reads it from `/run/secrets/chassis/<name>` (D-10), imports it with `importPKCS8(pem, 'EdDSA')`, derives the public JWK, and serves `GET /.well-known/jwks.json` **(spec choice for the path; D-06 says only "serves its JWKS")** as a JWK set with `kty: 'OKP'`, `crv: 'Ed25519'`, `kid`, `alg: 'EdDSA'`, `use: 'sig'` and `Cache-Control: max-age=60`. A missing, unreadable or non-Ed25519 key stops start-up. The route is `none-internal`. One key only (rotation is after the skeleton, §4.15).
Source: §4.10 secrets list ("`edge-auth`'s signing key is an Ed25519 private key in PKCS#8 PEM, made by `openssl genpkey -algorithm ed25519`"); §4.15 ("`secrets-init` writes one key"); C0006 I-7; D-06, D-10.
Where/Test: Setpiece CI: start with a generated key, fetch the JWKS, verify a minted token against it; start with an RSA key: non-zero exit.

**REQ-5.11 · Stateless, and every issue is logged.**
Given `edge-auth`, then it uses no database and publishes no events (its `defineService` has no `uses`), and each issued token produces one log line with `jti`, audience, tenant and the caller (`sub`, `client_id`), and never the token itself.
Source: §6 step 5 ("stateless: no database and no events in the skeleton; its keys come from secret files, and each token it issues is logged with its `jti`, audience, tenant and caller, never the token itself").
Where/Test: Setpiece CI: capture logs during an `inject` call; assert fields present and that no value matches `/eyJ[A-Za-z0-9_-]{10,}/`.

**REQ-5.12 · `edge-auth`'s own test suite is the IDN-02 set.**
Given the table of REQ-5.7 and REQ-5.8, then `services/edge-auth/test/` has one test per refusal: no token, malformed, expired, `typ: JWT` (ID token), HS256 signed with the public key, `aud` without the edge client, wrong `iss`, unknown tenant, nil tenant, no organization, two organizations, two `tenant_id` values, `callers` not allowing a person. It also asserts the positive path. The generic `conformance()` token checks do not apply to `none-internal` routes (they have no token to refuse); the chassis conformance run for `edge-auth` skips them explicitly and records why.
Source: §6 step 5 ("the conformance suite checks it"); REQ-4.12; ROADMAP Phase 2 criterion 5.
Where/Test: Setpiece CI (`pnpm --filter edge-auth test`).

### C. Generator

**REQ-5.13 · Declarations schema v1.**
Given `chassis declarations export` (REQ-3.16), then the format is a versioned TypeBox schema exported from `chassis-core` and used by both the exporter and the generator, with `schemaVersion: 1` and at least: `service` (`name`, `chassisVersion`); `http` (`port`, `routes[]` with `method`, `path`, `timeoutMs` (default 15000, at most 18000, REQ-4.14), `auth: 'internal' | 'none-internal'`, `callers: 'person' | 'service' | 'both'`, `public: false`, `idempotent`); `uses[]`; `secrets[]` (names, so the generator can mount only those, D-10); `calls[]` (empty in this phase). C0020 20.1 only lists section names, so this shape is fixed here (Open Question 1). The generator refuses a file whose `schemaVersion` it does not know, and a declared `public: true` route (§4.6: "The generator refuses a declared public route **that Kong would serve**").
Source: C0020 20.1 "Still stands" (`docs/chassis/adr/0020-…md` superseded block) and its section table; §4.6 ("No public service routes in the skeleton"); §4.10 generator table.
Where/Test: chassis CI (exporter output validates against the schema, golden file) and Setpiece CI (generator rejects fixtures).

**REQ-5.14 · `pnpm platform:generate` and the stale check.**
Given the inputs, then `pnpm platform:generate` writes `compose.services.yaml`, `platform/services.txt`, `kong/kong.yaml`, `keycloak/realm.json`, `keycloak/realm.test.json` and `edge-auth/clients.json`, deterministically (Pattern 2); `pnpm platform:generate --check` exits non-zero and names every file that differs or is missing; a CI job runs it and `git status --porcelain` (untracked outputs fail too). P-7: the base file's long-running service list comes from `docker compose -f compose.base.yaml config --services`, minus the one-shot containers.
Source: §4.10 "`pnpm platform:generate` reads every `declarations.json` and writes" (table) and "CI fails if any generated file differs from what is committed"; §4.17 P-7; PLAT-03.
Where/Test: Setpiece CI. Negative tests: edit one committed output by one byte; delete a declarations route; change `tenants.yaml`: each turns the job red.

**REQ-5.15 · `kong/kong.yaml`.**
Given declarations, then for every route with `auth: 'internal'` and `callers` including `person`: a Kong Upstream per service with `healthchecks.active.http_path: /readyz` and passive 5xx checks (§4.6); a Kong Service per distinct timeout with `connect_timeout`, `read_timeout`, `write_timeout` = route `timeoutMs` + 1000 (R-7), **`retries` set explicitly** (default is 5 [VERIFIED: `services.lua:33-34` `retries = { … type = "integer", default = 5, …}`]; 0 recommended while there is one instance per service, Assumption A15); a Route with the method, a path built from the template, `strip_path: false` (default is `true` [VERIFIED: `routes.lua:173` `strip_path … default = true`]); plugins `pre-function` (access), `rate-limiting` (`policy: local`, default limits in the generator, §4.6), `post-function` (access), carrying the route template string; and the `prometheus` and `opentelemetry` plugins (§4.6; they are generated now, proven in Phase 6). Plus Keycloak's three scoped path prefixes **without** `pre-function` and `post-function` but with `rate-limiting`; `/admin`, `/realms/master` and `/realms/<realm>/clients-registrations` are never routed. Kong's `upstream_keepalive_idle_timeout` is left at its default of 60 s (D-07, verified below). `none-internal` routes and `/livez`, `/readyz` are never written. The output passes `kong config parse`.
Source: §4.6 (all bullets) and §4.7 "Kong's route timeout is that plus 1 s"; D-07; ADR 0006; R-0.
Where/Test: Setpiece CI: golden file plus `docker run --rm -v … kong:3.9@sha256:… kong config parse /kong.yaml`; host: REQ-5.20/5.21.

**REQ-5.16 · `compose.services.yaml`.**
Given declarations and the platform-service table, then each service gets one entry `<svc>` with: `image: ${IMAGE_<SVC>:?}` (`<SVC>` upper case, `-` -> `_`, §4.10); the networks of §4.12 (`services`; `edge-auth` also `idp`); `restart: unless-stopped`; the exec-form health check of §4.7; `stop_grace_period: 30s`; `depends_on` with `service_healthy` for each declared `uses` and, for `edge-auth`, `keycloak-init` `service_completed_successfully`; each declared secret mounted with long-form `target: /run/secrets/chassis/<name>` (D-10, mechanism verified below); the hardening of §4.12b (`cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`, forced non-root `user:` (distroless `nonroot`), `read_only: true`, `tmpfs: /tmp`, `mem_limit`, `pids_limit`); the `fluentd` log driver with `fluentd-async: "true"` and `mode: non-blocking` (§4.10); and a content-hash label on every container that mounts a generated or deploy file (`edge-auth`: `deploy/tenants.yaml`, `edge-auth/clients.json`; every service: `platform/index.json` once it exists), plus the `kong:` override that holds only the hash label of `kong.yaml`. It emits no `<svc>-migrate` and no `<svc>-connector` (steps 6 and 7).
Source: §4.10 table row and bullets; §4.12, §4.12b; §4.6 "Reloading configuration"; P-1; D-10.
Where/Test: Setpiece CI: golden file; `docker compose -f compose.base.yaml -f compose.services.yaml config` with dummy `IMAGE_*` and hash variables succeeds; a `jq` check per service for each hardening key.

**REQ-5.17 · `edge-auth/clients.json` (route part).**
Given declarations, then the file is `{ schemaVersion: 1, routes: { "<METHOD> <path template>": { service, timeoutMs, callers } } }` for every route Kong will serve; the key equals, byte for byte, the string written into that route's Lua; the file is validated by a TypeBox schema in the generator and by `edge-auth` at start. The `calls` section is absent until step 8. **(spec choice for the JSON shape; §4.6 fixes only "keyed by the route template" and that it holds the target, timeout and callers.)**
Source: §4.6 ("`route` is the declared route template, for example `GET /v1/examples/{id}`. The generator writes it into each route's config"); §4.10 table row `edge-auth/clients.json`.
Where/Test: Setpiece CI: a consistency test parses `kong.yaml`'s Lua, extracts each route string, and asserts each is a key of `clients.json` and vice versa.

**REQ-5.18 · The stub goes, `compose.dev.yaml` shrinks.**
Given step 5 merged, then `compose.base.yaml` has no stub `edge-auth` and does have `keycloak-init`; the real `edge-auth` comes from `compose.services.yaml`; `compose.dev.yaml` holds overrides only (source mount, `node --watch`) and never `image` or `build`; `sample`'s hand-written entry (step 3) is deleted; `platform/services.txt` is generated; a CI check enforces the `compose.dev.yaml` rule.
Source: §4.10 ("From step 5 it holds **overrides only** … and never `image` or `build`. A CI check enforces that."); §6 step 5; E03 spec §2a ("they point at the overlay's echo and target containers, and go when step 5's generator takes over `kong.yaml`").
Where/Test: Setpiece CI (`jq`/`yq` checks on `docker compose config` output); host: `scripts/up` twice.

**REQ-5.19 · `scripts/build-local`.**
Given a clean checkout and the package token in `~/.config/setpiece/packages-token`, then `scripts/build-local` builds every service image (from the repository root, the token only through `RUN --mount=type=secret,id=npm`), tags each by content, writes `IMAGE_<SVC>=<tag>` lines to `.env.dev` (never `.env`; git-ignored), and a second run with no source change leaves every image id unchanged; `scripts/up --dev` runs it on every call and passes `--env-file .env.dev`; `--dev` refuses to run when `/etc/setpiece/deployed` exists. The Docker history of every built image holds no token (REQ-3.4 for each service).
Source: §4.10 "Images by digest", "Building images on the host"; E04 REQ-3.4.
Where/Test: host only (Docker): `docker history --no-trunc` grep, image-id equality across two runs.

### D. Integration (S1's identity half)

**REQ-5.20 · A person's token through Kong (IDN-01).**
Given the stack from `scripts/up --dev` with `SEED_TEST_USERS=true`, when a test user obtains a token from Keycloak through Kong's token route and calls `GET https://<host>/v1/examples/42` with it, then the response is 200 from `sample`; `edge-auth`'s log holds one issue line whose `aud` is `sample`, whose tenant is the user's tenant and whose lifetime is 60 s; and `sample`'s request log line for the same correlation id carries that tenant.
Source: §6 step 5 ("a Keycloak token reaches `sample` as an internal token"); S1 steps 1 to 10 (`checkpoint-scenarios.md`, S1 sequence); ROADMAP Phase 2 criterion 4.
Where/Test: host, `scripts/edge-check s1` (Open Question 4 for the proof of "60 s").

**REQ-5.21 · Bad identities are refused at the edge (IDN-02, host half).**
Given the same stack, then through Kong: no token, a malformed token, an expired token, an ID token, a token from a client without the edge audience, an HS256 token signed with the realm public key, and users in an unknown, nil, absent or doubled organization are each refused with the status of REQ-5.6 and a Problem body, and `sample` receives no request (its request log has no line for that correlation id). With a **valid** token plus forged `x-user-id`, `X-Forwarded-User`, `Cookie`, `x-chassis-internal-token`, `x-chassis-correlation-id: forged` and `x-chassis-budget-ms: 0`, the response is still 200 (if the forged budget header reached `sample` beside the edge's valid internal token, `chassis-http` would answer 504, so 200 proves the header was stripped and replaced).
Source: S1 note "Finding N-2"; §4.6 `pre-function` bullets; REQ-4.7, REQ-4.9 (the budget header is honoured on a request with a valid internal token).
Where/Test: host, `scripts/edge-check refusals`.

**REQ-5.22 · Setpiece CI jobs.**
Given Setpiece CI, then it has: `adr-check` (kept); `generate-check` (REQ-5.14); `kong-parse` (REQ-5.15); `compose-config` (REQ-5.16); `realm` (start the pinned Keycloak with `start-dev`, run keycloak-config-cli with `realm.test.json`, assert REQ-5.2/5.3/5.4 including the organization post-check and the token shape); `services` (per changed service, via the chassis reusable workflow called at a tag, §4.10 "CI"); `actionlint`/`zizmor` on the workflows (REQ-2.7). Every action pinned by SHA, `permissions:` on every job, `packages: read` only where the install needs it.
Source: §4.10 "CI"; REQ-2.7, REQ-2.10; SVC-04; PLAT-03.
Where/Test: Setpiece CI (the jobs are the check; prove red/green with one deliberately broken fixture each).

## E04 requirements that change in this phase

| E04 item | Change | Source |
|---|---|---|
| Q-1 to Q-8 | Closed by D-05 to D-13 | CONTEXT |
| REQ-3.11, REQ-3.13, Q-5 wording ("until step 6", "whether it is an HTTP request depends on Q-5") | `/livez`, `/readyz` and the drain are served by `chassis-http`'s Fastify from the start (D-12); `chassis-core` owns ready/draining state. The E04 plan's issues 7 to 9 (telemetry, health and drain, `defineService`) and 12 (Fastify preset) must be re-ordered so the Fastify instance exists before the drain test. The "test-only fixture" in REQ-3.13 is no longer needed to stand in for a request | D-12 |
| REQ-4.1 `keepAliveTimeout` | 65 000 ms | D-07 (verified) |
| REQ-4.5 `issuer` | `http://edge-auth:8080`, one config value on each side | D-06 |
| REQ-3.5/3.6 secret path | `/run/secrets/chassis/<name>` | D-10 |
| Contract package name | `@outer-pale/sample-contract` | D-11 |
| Problem `type` base | `https://outer-pale.github.io/set-piece-project/problems/<code>` (Harry to confirm) | D-09 |
| E04 plan issue 11 (hand-written `compose.dev.yaml` entry) | Still built (step 3's exit evidence), then deleted by REQ-5.18. If the plan runs steps 3 to 5 in one pass, the planner may skip the hand-written entry and run `sample` from the generated file; the host evidence for REQ-3.9 to 3.15 is unchanged | §4.10, §6 step 3 |
| Chassis versions | `0.1.0` empty, `0.1.1` step 3, `0.1.2` step 4, **`0.1.3` step 5** (none-internal, declarations schema, minter options), `0.2.0` step 9 | E04 plan header; Assumption A12 |

## Common Pitfalls

### Pitfall 1: keycloak-config-cli drops `organizations` without an error
**What goes wrong:** the import "succeeds", the realm has no organizations, every token lacks the `organization` claim, every request is refused 403.
**Why:** before 6.6.0, images built against Keycloak 26.4+ excluded the organization classes and "dropped the `organizations` section with only a DEBUG log line" [CITED: `github.com/adorsys/keycloak-config-cli` `CHANGELOG.md`, `[6.6.0] - 2026-11-24`, "Fix `organizations` being silently ignored on Keycloak 26.4+" (#1655)]. A related 6.5.x-era fix covers more than 10 organizations (#1493); a reporter said in June 2026 they still saw it, so keep the realm small and do not assume.
**How to avoid:** pin `6.6.0-26.8.1` by digest; the post-import Admin API check in REQ-5.3; a Dependabot/Renovate rule that never lowers the tag.
**Warning signs:** `keycloak-init` exits 0 but `GET /admin/realms/<r>/organizations` is empty.

### Pitfall 2: there is no top-level `tenant_id` claim
**What goes wrong:** code or tests read `payload.tenant_id` and find nothing; or Phase 1's K-4 passes on a loose reading ("claims hold … `tenant_id`") that does not match what `edge-auth` needs.
**Why:** with "Add organization attributes" on, the mapper builds `Map<alias, Map<attrName, List<String>>>` and, when `JSON_TYPE` is `JSON`, returns that map as the claim named `organization` [VERIFIED: `OrganizationMembershipMapper.java:166-199`; `config.put(JSON_TYPE, "JSON")` at 233-235]. The mapper only resolves organizations from requested scopes: scope `organization` (blank value, "ANY") resolves to the user's organization only when the user is a member of exactly one [VERIFIED: `OrganizationScope.java` ANY branch `if (organizations.size() == 1) { return organizations.stream(); }`]; otherwise the claim is absent.
**How to avoid:** REQ-5.8's exact reading; add a one-line note to Phase 1's K-4 check (cross-phase coordination, Open Question 3) that it asserts `organization[alias].tenant_id[0]`.
**Warning signs:** a 403 for every valid user.

### Pitfall 3: layering realm imports
**What goes wrong:** the second import deletes things the first created, or the test seed leaks into a deployed realm.
**Why:** keycloak-config-cli tracks resources it created "as realm attributes" and by default "will delete and recreate resources that it initially created in previous runs"; for several types it deletes anything not in the file once the file defines that type [CITED: `docs/MANAGED.md` in the keycloak-config-cli repo].
**How to avoid:** `realm.test.json` is a full superset; `keycloak-init` applies exactly one file (REQ-5.3). Never run both.

### Pitfall 4: organization members and attribute JSON form
**What goes wrong:** organization import fails because members must already exist, or attributes are rejected/misstored.
**Why:** the docs say "Members must be existing Keycloak users" and show `"attributes": { "support-tier": "standard" }` with string values and "No nested objects or arrays" [CITED: `adorsys.github.io/keycloak-config-cli/organizations/configuration/`], while the server representation is `Map<String, List<String>>`. Import order within one file is not documented.
**How to avoid:** the first task of the realm plan is a spike (CI job, Keycloak `start-dev` container) that imports an organization with an attribute and a member in one file and reads it back; record which JSON form works. If it cannot, use the §4.6 `kcadm.sh` fallback. Assumption A6.

### Pitfall 5: Kong defaults that break the design
**What goes wrong:** (a) `strip_path: true` removes the matched prefix, so a regex route forwards a mangled path; (b) `retries: 5` re-sends a failed request up to five times, multiplying the time budget the edge just set and re-sending non-idempotent calls on connection errors; (c) plugin order surprises.
**Why/Verified:** defaults above. Priorities in 3.9.1: `pre-function` 1000000 [VERIFIED: `kong/plugins/pre-function/handler.lua` `return require("kong.plugins.pre-function._handler")(1000000)`], `rate-limiting` 910 [VERIFIED: `RateLimitingHandler.PRIORITY = 910`], `opentelemetry` 14, `prometheus` 13, `post-function` -1000 [VERIFIED: `post-function/handler.lua` `(-1000)`]. Higher runs first in a phase, so strip, then limit, then call, as §4.6 needs. Route path matching: regex paths start with `~`; whether a trailing `$` is needed to anchor is an assumption (A7).
**How to avoid:** generator sets `strip_path: false`, `retries` explicitly, and the golden file pins them; the host check sends a path-parameter request and a request with an extra trailing segment (`/v1/examples/42/extra`) and expects 404 from Kong or `sample`, not a match.

### Pitfall 6: `keepAliveTimeout` and Kong's upstream idle timeout
**What goes wrong:** Kong reuses an upstream connection that `sample` has just closed, giving sporadic 502.
**Verified:** Kong 3.9.1's `kong.conf.default` has `#upstream_keepalive_idle_timeout = 60   # Sets the default timeout (in seconds) for which an upstream keepalive connection should be kept open` [VERIFIED: raw `Kong/kong@3.9.1/kong.conf.default:1006`]. Fastify's own default is 72 000 ms [CITED: `fastify/docs/Reference/Server.md` "keepAliveTimeout … Default: `72000`"], so D-07's explicit 65 000 is above 60 s and below nothing it must exceed. The setting must stay explicit so a Fastify default change cannot lower it.
**Also checked:** REQ-4.1's `connectionTimeout` of 10 s does not close idle keep-alive sockets. A local probe on this environment's Node v26.14.0 (plain `http`, `server.setTimeout(3000)`, `keepAliveTimeout = 65000`) showed the idle socket still open after 5 s; likewise `headersTimeout` smaller than `keepAliveTimeout` did not close an idle socket within 6 s [VERIFIED: local probe, scratchpad `ka/ka.mjs`, `ka/ka2.mjs`, plain Node http, not Fastify]. Add a Fastify-level idle-reuse test to REQ-4.1 anyway (keep one socket idle longer than `connectionTimeout`, reuse it).

### Pitfall 7: injecting route templates into Lua
**What goes wrong:** a path template containing `"` or `\` ends the Lua string; code runs in Kong's sandbox.
**How to avoid:** the generator validates each template against `^[A-Z]+ /[A-Za-z0-9_\-/{}]*$` and emits it as a Lua string with every non-alphanumeric byte escaped (`\ddd`); a unit test feeds hostile templates. Keep the Lua text in checked-in `.lua` files and substitute one constant.

### Pitfall 8: Phase 1's spike routes disappear
**What goes wrong:** the generator takes over `kong/kong.yaml`; Phase 1's `spike-check k1/k2` routes (echo upstream, two K-2 targets) vanish and the G1 evidence cannot be re-run.
**Source:** E03 spec §2a says they live in the hand-written file and "go when step 5's generator takes over".
**How to avoid:** at merge time, move those routes to a Kong file owned by the spike overlay (selected by the overlay's compose file) so G1 stays re-runnable; this is a reconciliation task under D-03, listed in Open Question 3.

### Pitfall 9: declarations drift between repositories
**What goes wrong:** the chassis exporter and the Setpiece generator disagree on field names; the break shows up only when `sample` first meets the generator.
**How to avoid:** REQ-5.13: one schema exported by `chassis-core`, imported by both; a golden `declarations.json` for `sample` committed in the chassis repo's tests and copied as a generator fixture. Fix the schema before E04 issue 9 (`declarations export`).

### Pitfall 10: SUS-by-recency packages versus the install policy
`minimumReleaseAge: 4320` makes the resolver choose older versions than the registry's latest; Renovate's 3-day release age (REQ-2.12) must match or Renovate PRs will not install. Keep both at 3 days.

### Pitfall 11: Keycloak issuer URL and token source
`iss` is the public URL (§4.12). A token fetched inside the `idp` network from `http://keycloak:8080` carries whatever `KC_HOSTNAME` dictates, not the internal URL, only if Phase 1 sets the hostname fully (`KC_HOSTNAME` as a URL, no dynamic backchannel). If Phase 1 leaves it dynamic, `iss` follows the request host and `edge-auth`'s exact match fails for tokens fetched internally. `scripts/edge-check` must fetch tokens through Kong's public route so it exercises the real issuer.

### Pitfall 12: IDN-04 cannot be shown through Kong
The budget is set by the edge from `clients.json` (15 s), never by the client (Kong strips the header), so a spent budget cannot be produced through Kong. IDN-04 is proved at the service with a minted token and `x-chassis-budget-ms: 0` (REQ-4.9, 4.12) in Setpiece CI; REQ-5.21's forged-budget test proves the negative direction.

### Pitfall 13: Phase 6 trap in `jose`'s JWKS cache
`createRemoteJWKSet` has no stale-if-error mode; its `cacheMaxAge` option accepts `Infinity` [VERIFIED: `jose@6.2.18 dist/types/jwks/remote.d.ts:44` `cacheMaxAge?: number | typeof Infinity`]. Phase 6 criterion 3 ("with Keycloak stopped, tokens already issued still verify") will need an explicit decision for `edge-auth`'s JWKS cache; note it now, do not build it now.

## Code Examples

### Verified claim shape (Keycloak 26.8-era source, `main`)
```java
// services/src/main/java/org/keycloak/organization/protocol/mappers/oidc/OrganizationMembershipMapper.java
Map<String, Map<String, Object>> value = new HashMap<>();
for (OrganizationModel o : organizations) {
    Map<String, Object> claims = new HashMap<>();
    if (isAddOrganizationAttributes(model)) { claims.putAll(o.getAttributes()); }   // Map<String,List<String>>
    ...
    value.put(o.getAlias(), claims);
}
```
Resulting token payload: `"organization": { "<alias>": { "tenant_id": ["<uuid>"] } }`. [VERIFIED: file read this session, lines 166-199.]

### Kong route skeleton the generator emits (shape to be golden-tested; plugin order is by priority, not list order)
```yaml
# kong/kong.yaml (GENERATED) -- illustrative; verify with `kong config parse`
_format_version: "3.0"
upstreams:
  - name: sample
    healthchecks:
      active: { type: http, http_path: /readyz, healthy: { interval: 5 }, unhealthy: { interval: 5 } }
      passive: { unhealthy: { http_failures: 3 } }
    targets: [ { target: "sample:8080" } ]
services:
  - name: sample-t15000
    host: sample
    port: 8080
    retries: 0                      # explicit: default is 5
    connect_timeout: 16000
    read_timeout: 16000             # route timeoutMs 15000 + 1000 (R-7)
    write_timeout: 16000
    routes:
      - name: get-v1-examples-id
        methods: [GET]
        paths: ["~/v1/examples/(?<id>[^/]+)$"]
        strip_path: false           # explicit: default is true
        plugins:
          - { name: pre-function,  config: { access: [ "<contents of lua/pre.lua>" ] } }
          - { name: rate-limiting, config: { policy: local, minute: 600 } }
          - { name: post-function, config: { access: [ "<lua/post.lua with ROUTE = 'GET /v1/examples/{id}'>" ] } }
```
The host values, ports, limits and the exact Lua come from Phase 1's proven file (D-03). [ASSUMED: field names beyond what the Kong schema reads confirmed above; `kong config parse` is the check.]

### Secret mount, long form (D-10)
```yaml
secrets:
  - source: edge_auth_signing_key
    target: /run/secrets/chassis/edge_auth_signing_key   # absolute path
```
`target` may be a name under `/run/secrets/` "or absolute path of the file if an alternate location is required"; `uid`, `gid`, `mode` "are not implemented in Docker Compose when the secret source … is a `file`" [VERIFIED: compose-spec `spec.md:2148-2160` (`raw.githubusercontent.com/compose-spec/compose-spec/main/spec.md`)]. File access therefore relies on the host `0444` files of §4.12b.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Kong "free mode" / external-auth plugin | Kong 3.9.x OSS with `pre-function`/`post-function` Lua | R-0, 25 Nov 2026; the OSS line ends at 3.9.x (3.9.5 is the newest tag) | Edge call is hand-written Lua; revisit when 3.9 stops getting patches |
| Keycloak token header `JWT` | Per-client `access.token.header.type.rfc9068` since Keycloak 26.2.0 [CITED: keycloak.org 26.2.0 release notes, "New client configuration for access token header type"] | 26.2.0 | `typ: at+jwt` is a per-client opt-in, off by default |
| keycloak-config-cli without organizations on 26.4+ | 6.6.0 includes them | 2026-11-24 | Pin >= 6.6.0 |
| Registry service (C0020 20.2 to 20.5) | Generated declarations files (M0015) | ADR 0015 | Only C0020 20.1 stands |

**Deprecated/outdated:**
- `@testcontainers/keycloak`: not on npm (SLOP verdict).
- C0001's `/run/secrets/augur/`: replaced by `/run/secrets/chassis/` (D-10).
- C0006's Envoy Gateway wording: replaced by Kong (ADR 0006).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Phase 1 passes: R-0 option A stands, K-1 to K-6 pass (CONTEXT D-01) | whole phase | Kong generator, Lua, gateway container reworked; `edge-auth` core (`authorize()`) survives because of Pattern 1. Option B (Caddy `forward_auth`) calls the auth service with the original request's headers and copies response headers on 2xx; `/v1/authorize` would then be a header-based GET adapter over the same function |
| A2 | Phase 1's names match §4.10 and §4.12: compose services `kong`, `keycloak`, `postgres`; networks `edge`, `idp`, `services`, `data`, `ops`; stub `edge-auth` on 8080; `platform/services.txt`; `platform/secrets.base.yaml`; Keycloak realm name and public hostname fixed by Phase 1 | REQ-5.14 to 5.18 | Rename pass in the generator's platform table and in `keycloak-init` when Phase 1 merges (D-03) |
| A3 | Every chassis service, including `sample` and `edge-auth`, listens on port 8080 (`edge-auth` is 8080 by D-06 and §4.6; the others are not stated) | REQ-5.13, 5.15, 5.16 | One declared `http.port` value per service; the schema already carries it |
| A4 | Keycloak's default access-token signature algorithm is RS256, so `edge-auth` pins `['RS256']` by config | REQ-5.7 | Set the realm's algorithm explicitly in `realm.json` and pin the same value; check from the JWKS `alg` |
| A5 | Exact JSON of the audience mapper (`oidc-audience-mapper`, `included.client.audience`) and of the `client_id` mapper; value form `"true"` for the rfc9068 attribute | REQ-5.2 | The realm CI job fails on first run, fixed there. Only the attribute name and the organization mapper keys were read in source |
| A6 | keycloak-config-cli accepts the `tenant_id` attribute as a list (or coerces a string) and can import an organization with a member in the same file as the user | REQ-5.2, 5.3, Pitfall 4 | Use the §4.6 `kcadm.sh` fallback |
| A7 | Kong regex paths use `~` and need a trailing `$` to avoid prefix matches; `{id}` becomes a named group | REQ-5.15 | Wrong match behaviour; caught by host check and `kong config parse` |
| A8 | Setpiece CI runs on GitHub-hosted runners that have a Docker daemon (so Kong and Keycloak containers can run in CI) | REQ-5.22 | Fall back to host-only checks for REQ-5.2 to 5.4 and 5.15 |
| A9 | The eight chassis packages are private (so D-13's grant is required). If Harry made them public, installs by `GITHUB_TOKEN` would likely need no grant, but a public package cannot be made private again | REQ-2.10 | None for planning; do not change visibility without Harry |
| A10 | Distroless `nonroot` uid/gid is 65532 (E03 B-5 uses uid 65532 for its non-root probe) | REQ-5.16 | One value in the generator |
| A11 | The spec choices marked in REQ-5.x (status mapping 401/403/503, unknown route 403, JWKS path, `scope` passthrough, `clients.json` shape, body limit) are acceptable to Harry | REQ-5.6 to 5.10, 5.17 | Cheap to change before first publish; the JWKS path and the Problem codes become fixed once `sample` is configured |
| A12 | Step 5's chassis changes ship as chassis `0.1.3` | Versions | If step 5 chassis work lands inside 0.1.2, drop one release |
| A13 | Vitest 5 is the test runner for chassis, services and the generator | Standard Stack | `node:test` is the stated alternative (C0018 option B); trade-off is dependency count |
| A14 | The committed `deploy/tenants.yaml` holds one development tenant (alias, UUID chosen now); the production tenant list is set at first install | REQ-5.1 | If Harry wants the real first-customer tenant fixed now, a one-line change, but the UUID goes into every row, event and RLS policy later (§4.4) |
| A15 | `retries: 0` on generated Kong Services while there is one instance per service | REQ-5.15 | Could mask transient connect errors; raise to 1 if the host check shows flakiness |
| A16 | Names: edge client id `setpiece-edge`; test client `setpiece-test`; second client without the edge scope `setpiece-other`; realm `setpiece` | REQ-5.2 | Pure naming; config values |
| A17 | `chassis-testing`'s minter can be made configurable for RS256 and Keycloak-like claim sets without a new package | REQ-5.12 | A small helper moves to `edge-auth`'s tests |

## Open Questions (RESOLVED)

1. **Declarations schema v1 (REQ-5.13).**
   - What we know: C0020 20.1 lists section names only; E04 REQ-3.16 says "in the C0020 20.1 format with the sections the service uses".
   - What's unclear: field names for routes, `timeoutMs`, `callers`, `auth`, secrets and port.
   - Recommendation: define the TypeBox schema in `chassis-core` as the first task of the chassis track, before `chassis declarations export` is built, and use it as the generator fixture format.
   - **RESOLVED:** plan 02-04 Task 1 fixes `DeclarationsV1` and ships `schema/declarations.v1.json`; plan 02-07 vendors it byte for byte; plans 02-17 and 02-20 check parity with the installed `chassis-core`.
2. **Where do `edge-auth`'s non-declarable needs (extra network, mounts, `keycloak-init` dependency) live?**
   - Recommendation: the typed platform-services table in the generator (Pattern 3); not new chassis API.
   - **RESOLVED:** plan 02-08 Task 2 (`platform/generate/platform-services.ts`).
3. **Reconciliation with Phase 1 at merge time** (D-03): (a) the K-1/K-2 spike routes leave `kong/kong.yaml` (Pitfall 8); (b) Phase 1's K-4 assertion should read `organization[alias].tenant_id[0]` (Pitfall 2); (c) `scripts/up` gains the `build-local` call it currently skips (§4.10 "Before `scripts/build-local` exists, `--dev` skips it"); (d) `keycloak-init` and a test-user password secret are added to `compose.base.yaml` and `platform/secrets.base.yaml`; (e) Phase 1's stub `edge-auth` is removed. Recommendation: one reconciliation plan after Phase 1 merges, not edits to Phase 1's files before.
   - **RESOLVED:** (a) and (b) plan 02-22 Task 2 (and plan 02-07 keeps `kong/kong.spike.yaml`); (c) plan 02-22 Task 1; (d) and (e) plan 02-21 Task 2 (deleting only `edge-auth/stub.mjs`).
4. **How `edge-check` proves "a 60 s internal token addressed to `sample`" (REQ-5.20).** Options: the `edge-auth` issue log (`jti`, `aud`, tenant, lifetime) correlated with `sample`'s request log by correlation id, plus the unit contract test of REQ-5.9. The alternative, a response field in the template's example route, would put test plumbing in the template. Recommendation: the log route (no template change).
   - **RESOLVED:** the log route, in plan 02-23 Task 1 (`scripts/edge-check s1`), run on the host by plan 02-25; the unit contract test is plan 02-18 Task 1.
5. **`retries` and passive health on Kong Services** (A15): confirm on the host.
   - **RESOLVED (scheduled):** `retries: 0` is generated by plan 02-07; the host confirmation is a step in plan 02-25 Task 2 ("Q5 Kong retries and passive health").
6. **Who ships the dev tenant and test-user secret to CI?** CI generates a throwaway password per run; `scripts/secrets-init` generates it on the host. No new secret management needed.
   - **RESOLVED:** CI generates a throwaway password per run (plan 02-05); `scripts/secrets-init` writes `keycloak_test_user_password` on the host (plan 02-21).
7. **Commit/PR title epic code for Phase 2 code PRs.** CLAUDE.md prescribes `docs(<EPIC>): …`; Phase 2 is code under GSD with Linear parent OUT-195. Confirm the title form when the first PR opens; research did not guess.
   - **RESOLVED:** CONTEXT D-16: `<type>(02): <what> (OUT-195)`; Setpiece ships as one PR (plan 02-31); chassis PRs are squash-merged by Claude.
8. **D-09 and D-13 still need Harry** (one-way Problem base; human grant step). Both are already planned as checkpoints; nothing here changes that.
   - **RESOLVED:** D-09 is pre-approved and resolved by the orchestrator (D-14, plan 02-11 Task 1); D-13 stays a human action (plan 02-20 Task 2).

## Environment Availability

Probed in this cloud session (`docker info` shows the client section only; the host `harry-msi-server` is not reachable from here and was not probed).

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | generator, services, chassis (Node 26) | yes | v26.14.0 | — |
| npm | registry checks | yes | 11.21.3 | — |
| pnpm | workspace | corepack shim prompts a download (not installed) | 12.25.1 on registry | `corepack enable` / install in CI |
| git, gh, jq, curl | everything | yes | 2.43.0, 2.89.0, jq-1.7, 8.5.0 | — |
| Docker daemon | `kong config parse` locally, realm job locally, all host checks, `scripts/build-local` | **no** (client 29.9.3 only) | — | Run in GitHub Actions (A8) and on `harry-msi-server` |
| uvx / Python | Copier template runs (`uvx copier`) | uvx 0.11.32, Python 3.13.18; `copier` itself absent | — | `uvx copier` fetches it |
| cosign, actionlint, lua/luajit | signing verification, workflow lint, Lua syntax | no | — | CI installs them; Lua is tested through `kong config parse` and the host |
| Keycloak, Kong, Kafka, OpenFGA containers | host checks | on `harry-msi-server` after Phase 1 | per Phase 1 digests | CI containers for the realm and Kong parse jobs |
| `Outer-Pale/chassis` | all chassis work | repository empty, not cloned here | — | A session executing chassis plans needs it attached (CONTEXT, Integration Points) |

**Missing dependencies with no fallback:** none for planning. Execution of the host checks needs `harry-msi-server`, Phase 1's merged files, and Harry for D-09 and D-13.
**Missing with fallback:** Docker locally (use Actions and the host).

## Validation Architecture

(`workflow.nyquist_validation` is `true` in `.planning/config.json`.)

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest 5.x for chassis, `edge-auth`, `sample`, generator (A13); shell checks in `scripts/edge-check` for host runs |
| Config file | none yet; created in Wave 0 (chassis: root `vitest.config.ts`; Setpiece: per-package) |
| Quick run command | `pnpm --filter <pkg> test` (each under 30 s, no containers) |
| Full suite command | `pnpm -r test && pnpm platform:generate --check` |

### Phase Requirements to Test Map
Where: **C** chassis CI, **S** Setpiece CI, **H** host `harry-msi-server`.

| Req ID | Behavior | Test type | Automated command | Where | File exists? |
|--------|----------|-----------|-------------------|-------|-------------|
| SVC-01 | Runs from `.ts` on Node 26 in distroless; health; drain 20 s | integration/host | `docker inspect`, `docker exec sample node -v`, `docker stop` timing (E04 REQ-3.2, 3.12, 3.13); `chassis` unit: ready/draining state | C (state), H (container) | no, Wave 0 |
| SVC-02 | Bad config lists every error; `config describe` hides secrets | unit | `pnpm --filter chassis-core test -- config` (REQ-3.5 to 3.7) | C; H repeat | no |
| SVC-03 | Fixed log fields; fluentd to the store; one report on throw | unit + host | `pnpm --filter chassis-core test -- logger`; LogQL query for `trace_id` field (REQ-3.9); `inject` throwing route (REQ-4.15) | C, S, H | no |
| SVC-04 | CI installs chassis with `GITHUB_TOKEN`; conformance runs | CI | the `services` and install jobs in `ci.yml`; `pnpm --filter sample test` | S | no |
| IDN-01 | Person token through Kong reaches `sample` as 60 s token | unit + host | REQ-5.9 contract test `pnpm --filter edge-auth test -- mint`; `scripts/edge-check s1` | S, H | no |
| IDN-02 (edge) | Bad tokens and tenants refused by `edge-auth` | unit | `pnpm --filter edge-auth test` (REQ-5.12: one test per refusal) | S | no |
| IDN-02 (service) | Forged header ignored; ID token, wrong `aud`, HS256 refused at `sample` | conformance | `pnpm --filter sample test` (names each check, REQ-4.12) | S | no |
| IDN-02 (Kong) | Forged headers stripped; refusals through the real edge | host | `scripts/edge-check refusals` (REQ-5.21) | H | no |
| IDN-04 | Spent budget gives 504 with no onward call, no report | unit | `pnpm --filter sample test -- conformance` (REQ-4.9) | C, S | no |
| PLAT-03 | Generated files match declarations; CI fails when stale | CI | `pnpm platform:generate --check && git status --porcelain` | S | no |
| PLAT-03 (Kong valid) | `kong.yaml` loads | CI | `docker run --rm … kong config parse` | S | no |
| PLAT-03 (compose valid) | generated Compose merges with base | CI | `docker compose -f compose.base.yaml -f compose.services.yaml config` | S | no |
| REQ-5.3, 5.4 | Realm import, organization post-check, token shape | CI integration | the `realm` job | S | no |
| REQ-5.19 | `build-local` caches, writes `.env.dev`, no token in history | host | `scripts/build-local && scripts/build-local`, `docker history --no-trunc` grep | H | no |

### Sampling Rate
- **Per task commit:** the owning package's quick test (under 30 s) and `pnpm platform:generate --check` once the generator exists.
- **Per wave merge:** `pnpm -r test` in the repo being changed, plus the Setpiece CI jobs touched.
- **Phase gate (G2):** every Setpiece and chassis CI job green; `scripts/edge-check` (S1 and refusals) and the E04 host checks green on `harry-msi-server`; evidence recorded in the phase folder; then Harry's go/no-go.

### Wave 0 Gaps
- [ ] Chassis repo: Vitest config, `tsconfig`/ESLint configs (REQ-2.2, 2.3)
- [ ] Setpiece: `pnpm-workspace.yaml`, `package.json`, `.node-version`, `.npmrc`, `ci.yml` jobs
- [ ] `platform/generate/` with fixtures: a declarations fixture for `sample` and `edge-auth`, a `tenants.yaml` fixture, golden outputs
- [ ] `services/edge-auth/test/` token fixtures (RS256 test JWKS, Keycloak-like claim table)
- [ ] `scripts/edge-check` (host) with subcommands `s1`, `refusals`, `token-shape`
- [ ] Realm CI job with a pinned Keycloak container
- [ ] Framework install: `pnpm add -D vitest` through the catalog

## Security Domain

(`security_enforcement` is on; `security_asvs_level` is 1.)

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Keycloak is the IdP (ADR 0014); `edge-auth` verifies with `jose`, pinned `typ`, `alg`, `iss`, `aud` |
| V3 Session Management | partly | Tokens only: 60 s internal tokens, no sessions in the skeleton |
| V4 Access Control | yes | Per-route `callers` in `clients.json`; every service verifies a token addressed to it; no public routes |
| V5 Input Validation | yes | TypeBox schemas on every route (REQ-4.2), `additionalProperties: false`, 16 KiB body limit on `/v1/authorize`, generator input validation |
| V6 Cryptography | yes | Ed25519 via `jose`; key from secret file, never env; never hand-rolled |
| V7 Logging | yes | Fixed fields, secrets removed, token never logged (REQ-5.11), 16 KB cap |
| V14 Configuration | yes | Secrets only from files at `/run/secrets/chassis/…`, images by digest, hardening of §4.12b |

### Known Threat Patterns

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Forged identity or `x-chassis-*` headers from the client | Spoofing | `pre-function` strips them; `chassis-http` reads its own headers only with a valid internal token (REQ-5.21 proves it with the forged-budget test) |
| ID token used as access token | Spoofing | `typ: 'at+jwt'` pin (Keycloak ID tokens are `JWT`: `DefaultTokenManager.java:259-262`) |
| Algorithm confusion (HS256 signed with the public key) | Tampering | `algorithms` pinned; `jose` picks the key from the JWKS |
| Token for another audience | Spoofing | `aud` equals the edge client at the edge, equals the service at each service |
| Tenant spoofing through organization attribute | Elevation | Tenant list in the repository, alias and id must both match; nil UUID refused; exactly one org, one value (REQ-5.8) |
| Lua injection from route templates | Tampering | Template whitelist and escaping (Pitfall 7); Kong `untrusted_lua=sandbox` with `resty.http` only (E03 F-1) |
| Direct calls to `/v1/authorize` from a compromised service | Spoofing | It mints only from a valid Keycloak access token addressed to the edge; services never hold one because Kong strips `Authorization` on every route (S1 Finding N-2). Residual: any container on `services` can call it |
| Signing key exposure | Info disclosure | File `0444` in `0700` directory, mounted only into `edge-auth`; not in env, command, image or logs (E03 B-6) |
| Replay of an internal token within 60 s | Replay | Accepted for the skeleton (short life, `jti` logged); no replay cache |
| Request flood of bad tokens | DoS | `rate-limiting` runs before the `edge-auth` call (priority 910 vs -1000, verified) |
| Realm import silently dropped | Tampering | Post-import check (REQ-5.3) |
| Supply chain: install scripts, brand-new releases | Tampering | `strictDepBuilds`, `minimumReleaseAge: 4320`, `trustPolicy`, provenance attestations (REQ-2.5, 2.9) |

## Recommended plan shape (Claude's Discretion; for the planner)

Parallel tracks, with the checkpoints the sources already require. Each plan becomes a sub-issue of OUT-195. Sizes follow E04's "about 400 lines or fewer" rule.

| Wave | Plans | Repo | Notes |
|------|-------|------|-------|
| 1 | P1 chassis scaffold + shared configs (E04 issues 1); P2 empty packages published `0.1.0` with provenance (2); **declarations schema v1** (new, REQ-5.13, may sit with P2); **Setpiece generator skeleton + `tenants.yaml` + realm generation + fixtures** (REQ-5.1, 5.2, 5.14 skeleton; needs no chassis code) | chassis, Setpiece | Setpiece track runs in parallel with the chassis track |
| 2 | P3 reusable workflow + base image (3); **checkpoint:decision D-09** before any task that fixes the Problem base; Setpiece workspace + CI install (4) behind **checkpoint:human-action D-13** (grant each of 8 packages; no API) and **checkpoint:human-verify** for the SUS lockfile; generator: Kong, compose, clients.json outputs + `kong-parse`, `compose-config`, `realm` CI jobs (REQ-5.3, 5.4, 5.15 to 5.17, 5.22) | chassis, Setpiece | The realm spike (Pitfall 4) goes first in this wave |
| 3 | `chassis-core` (config, logger, telemetry, `defineService`, declarations export) and `chassis-http` re-ordered per D-12 (preset, health and drain, Problems, verification, deadline) (E04 issues 5 to 9, 12 to 15); `chassis-testing` minter and `conformance()` (14, 17); template v1 and v2 (10, 18) | chassis | Release `0.1.1`, `0.1.2` |
| 4 | `none-internal` route kind, `InternalTokenClaims`, minter options, release `0.1.3` (REQ-5.5); `services/edge-auth` (REQ-5.6 to 5.12) | chassis, Setpiece | Contract test of REQ-5.9 joins both |
| 5 | `sample` on template v2 and CI caller (19); stub removal and `compose.dev.yaml` shrink (REQ-5.18); `scripts/build-local` (REQ-5.19); Phase 1 reconciliation (Open Question 3) | Setpiece | Needs Phase 1 merged |
| 6 (host) | E04 host checks (REQ-3.2, 3.4, 3.9 to 3.15 on the host); `scripts/edge-check` (REQ-5.20, 5.21); exit evidence; **gate G2** | host | Harry's go/no-go |

## Sources

### Primary (HIGH confidence)
- `epics/E04-chassis-packages-and-the-first-service/notes/spec.md` and `plan.md` (read in full)
- `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` §1.3 (R-0, R-1, R-5 to R-7, R-15), §3.3, §3.4, §4.4 (lines 494-504), §4.6 (575-613), §4.7 (615-625), §4.10 (637-777), §4.12 and §4.12b (786-815), §4.15, §4.17, §5, §6 (read)
- `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md` S1 (read)
- `docs/adr/0006`, `0012`, `0014`, `0015`; `docs/chassis/adr/0006` (6.2 table and I-1 to I-7), `0020` (20.1) (read)
- `epics/E03-prove-the-host/notes/spec.md` (A-1, B-2, E-1, F-1, F-2, K-1, K-4, §2a) (read)
- Kong 3.9.1 source via `raw.githubusercontent.com/Kong/kong/3.9.1/`: `kong.conf.default`, `kong/plugins/{pre-function,post-function,rate-limiting,opentelemetry,prometheus}/handler.lua`, `kong/cmd/config.lua`, `kong/db/schema/entities/{services,routes}.lua`; `git ls-remote --tags` for 3.9.5
- Keycloak source on `main`: `OrganizationMembershipMapper.java`, `OrganizationScope.java`, `DefaultTokenManager.java`, `OIDCAdvancedConfigWrapper.java`, `RealmRepresentation.java`, `OrganizationRepresentation.java`, admin UI `AdvancedTab.tsx`
- keycloak-config-cli: `CHANGELOG.md`, `docs/MANAGED.md`, `docs/IMPORT.md`, Docker Hub tag API
- compose-spec `spec.md` (secrets long syntax)
- `jose@6.2.18` published types (npm pack)
- npm registry (`npm view`) and `gsd-tools query package-legitimacy check`
- Local probes on Node v26.14.0 (keep-alive behaviour)

### Secondary (MEDIUM confidence)
- `adorsys.github.io/keycloak-config-cli/organizations/configuration/` (field list, limitations) via WebFetch
- `github.com/adorsys/keycloak-config-cli/issues/1493` (organization pagination, status uncertain)
- `docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility` ("Manage Actions access", inheritance, authentication for public packages)
- `docs.github.com/en/rest/packages/packages` (27 endpoints, none for access management)
- keycloak.org 26.2.0 release notes (the `at+jwt` client setting; body text read via search snippet)
- `github.com/orgs/community/discussions/188574` (a request for this API for GHCR; no staff reply)

### Tertiary (LOW confidence, marked `[ASSUMED]` above)
- Keycloak mapper JSON keys for audience and `client_id`; Kong regex path anchoring; GitHub-hosted runner Docker availability; distroless uid; behaviour of public packages with `GITHUB_TOKEN` across repositories

## Metadata

**Confidence breakdown:**
- Standard stack: MEDIUM. Registry versions checked; SUS flags are recency-only.
- Architecture (step 5): MEDIUM. Derived from §4.6/§4.10 and verified against Kong and Keycloak sources; depends on Phase 1's actual files.
- Pitfalls: HIGH for items 1, 2, 3, 5, 6 (source-verified), MEDIUM for 4, 8, 11.
- Steps 2 to 4: HIGH (reviewed E04 spec, answers D-05 to D-13).

**Research date:** 2026-12-01
**Valid until:** 2026-12-08 for Keycloak, keycloak-config-cli and registry versions (fast-moving; Kong 3.9 line is stable); design-derived content holds until Phase 1 reports.
