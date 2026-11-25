# ADR 0005 · Node.js 26 and Fastify

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry.
- **Reversal cost:**
  - **High for the runtime.** Every service and the chassis are written for it.
  - Medium for the framework, as long as services use it through the chassis and not directly.

## Context

Every service needs a language runtime and an HTTP framework. One of each across the platform means one chassis, one template and one set of skills (chassis ADR 0004).

## Decision

- **Services run on Node.js 26.**
- **The HTTP framework is Fastify.**

## Consequences

- **Positive:**
  - One runtime and one framework for every service, so the chassis is written once.
  - Node 26 runs TypeScript files directly, so services need no build step (chassis ADR 0002).
  - Fastify validates requests and responses against schemas, which is what the API contracts are built from (chassis ADR 0005).
- **Negative:**
  - Every service is tied to Node's release schedule. Chassis ADR 0002 records that Node 26 reaches end of life on 30 Apr 2029, so a runtime upgrade is a known future cost.
  - Some libraries have not declared support for Node 26 yet. The chassis records list each one they found.
  - A second language for a service is not possible without a second chassis.
- **Against the chassis records:** no deviation.
  - Node 26 is chassis ADR 0002.
  - Fastify is chassis ADR 0005, part 5.1, which fixes version 5 and wraps it: services reach Fastify through the chassis, so the framework can change without rewriting every service.
  - This record names neither a Fastify version nor a schema library. Those stay with the chassis record.

### Revisit when

- Node 26 approaches end of life.
- A service needs a language other than TypeScript.
