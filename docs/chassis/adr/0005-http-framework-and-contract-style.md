# ADR 0005 · HTTP framework and API contract style

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: Package names are `@outer-pale/chassis-*` (they were `@augur-chassis/*`), per ADR 0019 19.1; "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Batch:** 2 (request path)
- **Chassis package:** `@outer-pale/chassis-http`
- **Reversal cost:**
  - The framework is medium to change: routes and hooks are framework-shaped, but the domain code under them isn't.
  - The schema library is high, because every route, event and config schema is written in it.
  - The contract style is medium.

## Context

Every service exposes an HTTP API. That API is typed and documented with OpenAPI, so clients (augur-kit's `openapi-fetch` style and other services) can be generated.

ADR 0002 sets the constraints:
- Node 26 with type stripping, so no decorators.
- ESM only.

### Decision drivers

1. Runs on Node 26 under type stripping, and is tested on it upstream
2. A schema is written once and used for validation, TypeScript types and OpenAPI
3. Has the hooks a chassis needs: a request lifecycle, per-request context, encapsulated plugins
4. Safe defaults can be set centrally: timeouts, body limits, proxy trust
5. Maintained, with a published support policy
6. Agents can write routes correctly from one example

## Decision

### 5.1 Framework

#### Options

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. Fastify 5** | See below | See below |
| B. Hono 4 on `@hono/node-server` | Built on web-standard `Request` and `Response`. Light. Zod or Standard Schema OpenAPI through `@hono/zod-openapi` or `hono-openapi` | Its README says "Hono wasn't designed for Node.js". It has no plugin encapsulation model. OpenAPI depends on Zod-based middleware. Lower throughput on Node than Fastify (74k against 79k req/s in the same run) |
| C. Express 5 | Ubiquitous | No schema, validation or OpenAPI built in. About 54k req/s in the same run. Weakest lifecycle model |
| D. NestJS | Batteries included | Needs decorators ("The @Controller() decorator… is required"). Node type stripping turns decorators into a "parser error" ([Nest](https://docs.nestjs.com/controllers); [Node](https://nodejs.org/api/typescript.html)). **Ruled out by ADR 0002** |

**Fastify 5, benefits:**
- v5 is tested on Node "20, 22, 24, 26" ([LTS.md](https://github.com/fastify/fastify/blob/main/docs/Reference/LTS.md); [5.x CI](https://github.com/fastify/fastify/blob/5.x/.github/workflows/ci.yml)).
- Plugin encapsulation lets the chassis scope hooks and decorators ([Encapsulation](https://github.com/fastify/fastify/blob/main/docs/Reference/Encapsulation.md)).
- Official TypeBox and Zod type providers.
- `@fastify/swagger` generates OpenAPI 3.1 or 3.2 from route schemas.
- Fastest framework in the [fastify/benchmarks](https://github.com/fastify/benchmarks) run of 14 Nov 2026 (79k req/s against raw `node:http` at 81k). Fastify runs that benchmark, so it isn't neutral.
- Proven in augur.

**Fastify 5, drawbacks:**
- Its defaults are unsafe for a service: `connectionTimeout` and `requestTimeout` default to `0` ("no timeout" and "no limit"), and `bodyLimit` is 1 MiB ([Server.md](https://github.com/fastify/fastify/blob/5.x/docs/Reference/Server.md)).
- v6 is in alpha (6.0.0-alpha.6), so a major upgrade is coming.
- Its plugin model takes some learning.

**Industry standard:** Fastify and Express are the two mainstream Node server frameworks. Fastify is the usual choice where schemas and performance matter.

#### Decision: Fastify 5, wrapped by the chassis

Services never call `fastify()` themselves. `http({ routes })` in `defineService` builds the instance with:

| Setting | Chassis default | Why |
|---|---|---|
| `requestTimeout` | 30 s, overridable per service | Fastify's default is unlimited |
| `connectionTimeout` | 10 s | Same |
| `keepAliveTimeout` | Above the ingress idle timeout | Avoids 502s from a proxy reusing a closed socket |
| `bodyLimit` | 1 MiB, overridable per route | Explicit, not inherited |
| `trustProxy` | Only the ingress CIDR from config, never `true` | Client IP and protocol can't be spoofed |
| `return503OnClosing` | On | Works with the drain behaviour |
| Request id | The W3C `traceparent` trace id. A client's `x-request-id` is never trusted | Fixes augur's trusted request id |
| Logger | The chassis's pino instance (ADR 15) | One log shape |
| Error handler | RFC 9457 problems (ADR 9) | One error shape |

**Plan for v6:** the chassis owns the Fastify version (V-1 in ADR 0004). A Fastify major therefore lands as a chassis major with codemods, and services don't migrate by hand.

### 5.2 Schema library

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. TypeBox 1.x (`typebox`)** | The schema *is* JSON Schema: 1.x is "ESM only" with "native JSON Schema 2020-12 support" ([TypeBox](https://github.com/sinclairzx81/typebox)). OpenAPI 3.1 and AsyncAPI use the same dialect, so route, event and config schemas share one language with no conversion step. Fastify validates it natively. Proven in augur | Not natively Standard Schema; that needs `@sinclair/typemap`. More verbose than Zod for transforms |
| B. Zod 4 | The most popular choice. Implements Standard Schema. `z.toJSONSchema()` targets 2020-12 ([Zod](https://zod.dev/json-schema)) | JSON Schema is a conversion output, and some Zod features (transforms, refinements) don't convert. Validation runs Zod at run time instead of Fastify's compiled validator |
| C. Valibot or ArkType | Small and fast | Smaller ecosystem, and still a conversion to JSON Schema |

**Decided: A, TypeBox.** AUGUR publishes event schemas (`dataschema`, ADR 12), config schemas (ADR 14) and API schemas. All of them must be JSON Schema documents that other tools read. With TypeBox the source and the published artefact are the same thing.

**Confirm in the skeleton:** Fastify's built-in Ajv validates TypeBox 1.x 2020-12 output correctly, or the chassis sets the TypeBox compiler as the validator.

### 5.3 Contract style

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. Code-first, spec committed and gated** | One source of truth: the route schemas. The OpenAPI file is generated, committed and reviewed in the PR diff. `oasdiff` blocks breaking changes. Agents change one place. Proven in augur | The design happens in code. Without review, an API can grow by accident |
| B. API-first with TypeSpec | Zalando: "MUST follow API first principle" ([Zalando](https://opensource.zalando.com/restful-api-guidelines/)). TypeSpec has been stable since 1.0 (May 2025) and emits OpenAPI 3.0, 3.1 or 3.2 ([TypeSpec openapi3](https://github.com/microsoft/typespec/tree/main/packages/openapi3)) | A second language, and a generation step into TypeBox or types that can drift from the handlers |
| C. Contract libraries (ts-rest, oRPC) | Shared TypeScript contract | ts-rest is "no longer maintained" ([ts-rest](https://github.com/ts-rest/ts-rest)). oRPC is young. Both couple the client and server to one library |

**Decided: A.** The published guidance favours API-first because it puts design before code. AUGUR gets the same review point another way: the generated OpenAPI diff is part of every PR, and API changes need a changeset that names them. The cost of B is a second source of truth, which agents will let drift.

#### Contract rules

| Rule | Detail |
|---|---|
| H-1 | Every route MUST declare schemas for params, query, body and each response code. The chassis refuses to register a route without them |
| H-2 | OpenAPI **3.1** is generated to `contracts/<service>/openapi.yaml` and committed. CI fails on drift |
| H-3 | `oasdiff breaking` runs against the last release, and a breaking change needs a new major path (ADR 9) |
| H-4 | Spectral lints the spec against AUGUR's ruleset (naming, problems, pagination) |
| H-5 | Clients are generated with `openapi-typescript` and published as the service's contract package (`@setpiece/<service>-contract`, ADR 0003 T-4). Services call other services only through these |
| H-6 | OpenAPI 3.2 is adopted when `openapi-typescript`, Spectral and `oasdiff` all support it. Until then, 3.1 |

## Consequences

- **Positive:**
  - One schema language across APIs, events and config.
  - Safe server defaults are set in one place.
  - Typed clients exist for every service.
  - Breaking API changes are caught in CI.
- **Negative:**
  - TypeBox is more verbose than Zod.
  - Fastify v6 will be a chassis major.
  - Code-first relies on reading the PR's spec diff to review the API design.

### Revisit when

- Fastify v6 is released. Plan the chassis major.
- An API becomes public to outside developers. Consider TypeSpec for that API.
- Standard Schema becomes the interchange point for the tools the chassis uses.
