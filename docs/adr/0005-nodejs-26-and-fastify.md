# ADR 0005 · Node.js 26 and Fastify

## Status

- **Status:** Accepted, 19 Nov 2026
- **Level:** Architecture
- **Serves:** S-9 · **Within:** C-1, C-2
- **Reversal cost:** High for the runtime, because every service and the chassis are written for it. Medium for the framework, as long as services reach it through the chassis.
- **Chassis records affected:** none. It is chassis ADR 0002 (Node 26) and chassis ADR 0005, part 5.1 (Fastify 5).

## Context

Every service needs a language runtime and an HTTP framework. One of each across the platform means one chassis, one template and one set of skills for the builder and the agents.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| **Node.js 26 with Fastify** | Runs TypeScript files directly, with no build step ([Node.js TypeScript support](https://nodejs.org/docs/latest-v26.x/api/typescript.html)). Fastify validates requests and responses from schemas, which API contracts are generated from | Erasable TypeScript syntax only. Some libraries do not yet declare Node 26 support |
| Node.js with NestJS | Batteries included | Relies on decorators, which type stripping does not run |
| A second language for some services | Best tool per service | A second chassis, template and skill set |

## Decision

- **Services run on Node.js 26,** in TypeScript, run directly by Node's type stripping.
- **The HTTP framework is Fastify,** reached through the chassis.

### Rules

| ID | Rule |
|---|---|
| R-05.1 | Every service and the chassis target one Node.js major, which the chassis major fixes for every service in a release (ADR 0028, R-28.19). The version is stated once per repository and the Dockerfile, CI and `engines` agree with it |
| R-05.2 | Service code uses erasable TypeScript syntax only: no enums, parameter properties, runtime namespaces or decorators |
| R-05.3 | A service MUST NOT create a Fastify instance. The chassis builds it, so the framework can change in one place |
| R-05.4 | A dependency is added only if it runs on the platform's Node.js major under ESM. Where a package declares no Node range, CI is the proof |
| R-05.5 | One runtime. A service in another language is a new decision record, not an exception |

## Consequences

- **Positive:**
  - One runtime and one framework, so the chassis is written once.
  - No build step for services.
- **Negative:**
  - Every service follows Node's release schedule. Node.js 26 reaches end of life on 30 Apr 2029 ([release schedule](https://github.com/nodejs/Release/blob/main/schedule.json)), so a runtime upgrade is a known future cost.
  - R-05.4 narrows library choice. The Kafka client is the first case (ADR 0007).

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-05.1 | R-05.1, R-05.5: `.node-version`, `engines.node` and the Dockerfile `FROM` name the same major, and every service's Dockerfile builds on the Node.js image | Script, on every pull request | Block |
| FF-05.2 | R-05.2: no non-erasable syntax | `tsc --noEmit` with `erasableSyntaxOnly`, on every pull request | Block |
| FF-05.3 | R-05.3: no import of `fastify` outside the chassis | Lint rule shipped by the chassis, in the editor and on every pull request | Block |
| FF-05.4 | R-05.4: every service starts under plain `node` in its production image | Smoke test per service, on every pull request | Block |

### Revisit when

- Node.js 26 is within a year of end of life.
- A service needs a language other than TypeScript.
