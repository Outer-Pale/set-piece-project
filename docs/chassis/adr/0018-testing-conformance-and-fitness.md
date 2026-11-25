# ADR 0018 · Testing, conformance and fitness functions

> **Superseded by** master ADRs 0015 and 0026, in part. Recorded 25 Nov 2026, in E01 build step 0.
>
> - **No longer stands:** checks against a service registry. The check that code and declarations agree runs at build time only.
> - **Replaced by:** master ADR 0015 (generated declarations files) and master ADR 0026 (testing strategy).
> - **Still stands:** unit, integration, contract, conformance and end-to-end tests, and the fitness rules. Under ruling R-8, chassis ADR 0008's check that a service's own credential cannot write is recorded as known failing.
> - **Read with:** the E01 design checkpoint, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, sections 1.2 and 6 (step 9). Where this record and the checkpoint differ, the checkpoint wins.

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet.
- **Flagged for rework:** 20 Nov 2026. Master ADR 0015 (`docs/adr/`) withdrew the service registry. The check that code and declarations agree runs at build time only. Not yet reworded.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: Package names are `@outer-pale/chassis-*` (they were `@augur-chassis/*`), per ADR 0019 19.1; "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Amended:** 19 Nov 2026, to follow ADR 0024 (accepted in drafting, 19 Nov): the conformance suite gains the exception checks, and the fitness rules gain "no tracker SDK import in service code".
- **Amended:** 19 Nov 2026, by Harry's rulings on the independent review: I20, the conformance suite gains checks for ADR 0023 and ADR 0025. Checks for ADRs 0020, 0021 and 0022, and the permissions service, registry and token service as test dependencies, are added when those records are ruled.
- **Batch:** 4 (operations and assurance)
- **Chassis packages:** `@outer-pale/chassis-testing` (helpers, conformance suite) and `@outer-pale/chassis-eslint-config` (fitness rules)
- **Reversal cost:** Low per tool. High for the conformance suite as a concept: once services are held to it, it *is* the chassis's definition of "correct".

## Context

The research brief: "What makes all of this hold for a team of agents is **fitness functions**: automated architectural checks that act as pipeline gates." A fitness function describes "how close an architecture is to achieving an architectural aim" ([Thoughtworks](https://www.thoughtworks.com/insights/articles/fitness-function-driven-development)).

Agents follow the code in front of them, and the gates make that code hard to get wrong. Every ADR so far has listed checks for the walking skeleton and the conformance suite. This ADR decides the tools, and where each check runs.

Reference code:

| Kept | Avoided |
|---|---|
| Real-Postgres tests | Silent skips without `DATABASE_URL` |
| Playwright contract specs | About 40 bespoke `scripts/*.mjs` checks |
| API Extractor | A regex import scanner |
| oasdiff | |
| Additive-only migrations | |

### Decision drivers

1. Each rule in the ADRs has a check, and each check fails on a deliberately broken fixture
2. Off-the-shelf tools before bespoke scripts
3. Checks ship as chassis packages, so every service gets new ones by version bump
4. Fast feedback: the editor, then pre-commit, then CI
5. Tests run against real dependencies (Postgres, NATS, OpenFGA, Keycloak), never fakes for things the chassis guarantees

## Decision

### 18.1 Test runner

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. Vitest 5** | Node 26 declared (`>=26.0.0`). Fast watch mode, coverage, snapshots, mocks. A Stryker runner exists ([Vitest 5](https://vitest.dev/blog/vitest-5.html)). Proven in augur | It transforms TypeScript with Vite, so tests don't run under Node's own type stripping. A non-erasable construct could pass in tests and fail at run time |
| B. `node:test` | Built in. Runs `.ts` through type stripping, so tests execute exactly as production does. Snapshots and mock timers are stable in 26 | Watch mode and coverage are still experimental. Module mocking is "early development" behind a flag ([node:test](https://nodejs.org/docs/latest-v26.x/api/test.html)). Weaker reporting |

**Decided: A, Vitest**, with ADR 2's `erasableSyntaxOnly` `tsc` check closing the gap. Every PR also runs the service's **smoke test under plain `node`**, which boots it with type stripping and runs the conformance probes. Revisit B when its coverage and watch mode are stable.

### 18.2 Test layers

| Layer | What it proves | Tooling |
|---|---|---|
| Unit | Domain logic | Vitest |
| Integration | Repositories, outbox and inbox, RLS, migrations, against real dependencies | Vitest plus `@testcontainers/*` for Postgres 18, NATS, OpenFGA and Keycloak (`@outer-pale/chassis-testing` starts them once per run and snapshots the database). **A missing container runtime fails the run** |
| API contract | Responses match the committed OpenAPI. Problems, pagination, `ETag` and `Idempotency-Key` behave as in ADR 9 | Vitest plus an OpenAPI response validator against the committed spec. **Schema-based, no Pact broker** (Pact JS 17 is the revisit path if consumer-driven contracts become necessary) |
| Event contract | Published events match their schemas. Consumers tolerate unknown fields | Vitest plus the TypeBox schemas. `@asyncapi/diff` and the JSON Schema compatibility check in CI (ADR 12) |
| **Conformance** | The service meets the chassis's rules end to end | `@outer-pale/chassis-testing`'s `conformance()` suite, run against the booted service |
| Mutation (chassis only) | The chassis's own tests catch real faults in the relay, inbox, parking, `can()` and verification | StrykerJS 10 with the Vitest runner ([Stryker](https://stryker-mutator.io/docs/stryker-js/vitest-runner/)), nightly |
| Load (platform) | ADR 16's defaults hold under load | k6 (AGPL, a dev tool only, never shipped) in the platform repo, before releases |

### 18.3 The conformance suite

Every service runs it in CI by calling `conformance(service)`. It is the walking-skeleton checks from every ADR, made permanent:

| Area | Checks (examples; the full list is built with the skeleton) |
|---|---|
| Identity (ADR 6) | A forged `x-user-id` is ignored. An ID token is rejected. Wrong `aud` is rejected. HS256 confusion is rejected. No token on a non-public route gives 401 |
| Tenancy (ADR 7) | Every tenant table has a leading `tenant_id` and enabled RLS. A query with no `WHERE` sees one tenant only. The runtime role isn't the owner |
| Authorization (ADR 8) | A cross-tenant check is denied. OpenFGA down gives 503. Only the service's own types are written |
| API (ADR 9) | Problem shape. Idempotent replay, 422 and 409. `If-Match` gives 412 and 428. An exhausted deadline gives 503 |
| Events (ADRs 11, 12) | A rollback publishes nothing. A duplicate has no second effect. A poison key parks alone. Redrive keeps order. Publishing on a foreign subject is refused |
| Health (ADR 16) | `/livez` stays green while `/readyz` goes red with the database cut. SIGTERM drains with no 5xx |
| Config (ADR 14) | Startup fails listing all errors. No secret in logs or the environment |
| Telemetry (ADR 15) | `traceparent` continuity, including across the outbox |
| Exceptions (ADR 24) | A handler that throws gives one report. A request refused with 403 or 422 gives none. A report holds no request body and no secret |
| Aggregates and views (ADR 23) | Two writers at the same version: one is refused. A commit that changed an aggregate and published nothing fails. A view fed each event twice and out of order comes out the same, deleted rows included |
| Audit (ADR 25) | A change appears as one audit record with the caller's id. A rolled-back change leaves none. A refused check appears once per minute at most |
| Declarations | Code and `defineService` declarations agree: no undeclared event, relation or dependency |
| Chassis version (ADR 4) | No more than one major behind |

Each check has a **broken fixture** in the chassis repo that it must fail on, so the suite itself is tested.

### 18.4 Static fitness functions

| Rule | Tool |
|---|---|
| No imports across service folders in Setpiece, only through contract packages (ADR 3, T-7) | **dependency-cruiser** 18 `forbidden` rules ([dependency-cruiser](https://github.com/sverweij/dependency-cruiser)), plus `eslint-plugin-boundaries` for in-editor feedback |
| No `process.env` outside config. No `pg`, NATS or `@openfga/sdk` imports outside the chassis. No `fetch` or `undici` outside the chassis client. No `.roles` checks. No `sql.raw` | Custom typed ESLint rules (`ESLintUtils.RuleCreator`, [typescript-eslint](https://typescript-eslint.io/developers/custom-rules)) in `@outer-pale/chassis-eslint-config` |
| Workflow determinism (ADR 13) | Custom ESLint rule on workflow files |
| Erasable syntax only | `tsc --noEmit` with `erasableSyntaxOnly` (ADR 2) |
| Public API surface | API Extractor reports (ADR 4) |
| OpenAPI conventions and breaking changes | Spectral plus `oasdiff` (ADRs 5, 9) |
| Migration safety | squawk (ADR 10) |
| Secrets in code | gitleaks (kept from augur) |
| Patterns ESLint can't express across files | **Opengrep** (LGPL-2.1, a fork of Semgrep 1.100, [Opengrep](https://github.com/opengrep/opengrep)) with AUGUR's own rules only. Semgrep's registry rules moved to a restrictive licence in Dec 2024, so they aren't used |

All of them run from one `pnpm check`, provided by the chassis, and from one reusable CI workflow (ADR 19). Bespoke scripts are allowed only where no tool exists, and they live in the chassis with their own tests.

## Consequences

- **Positive:**
  - Every ADR rule has an automated check that is itself tested.
  - Checks reach services by version bump.
  - Real dependencies in tests.
  - Agents get feedback in the editor.
- **Negative:**
  - Testcontainers for four dependencies makes CI slower, which snapshotting reduces.
  - Vitest's TypeScript path differs from production's, which the smoke test covers.
  - Custom ESLint rules and fixtures are chassis code to maintain.
  - Nightly mutation testing costs CI time.

### Revisit when

- `node:test` coverage and watch mode become stable.
- A service gets external consumers. Consider Pact for consumer-driven contracts.
