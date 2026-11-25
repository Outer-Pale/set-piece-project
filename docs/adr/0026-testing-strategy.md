# ADR 0026 · Testing strategy

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry, on my recommendation. It carries through chassis ADR 0018 and adds the front end.
- **Reversal cost:** Low for each tool. High for the conformance suite as an idea: once every service is held to it, it is the definition of "correct".

## Context

With many services built on one chassis, most faults are not in a service's own logic. They are in how it meets the rules every service shares: tokens, tenants, events, retries. Tests have to prove those rules hold in each service, and that a change to an API or an event does not break its readers.

## Decision

Five layers, in the order they run:

| Layer | What it proves | How |
|---|---|---|
| Unit | A service's own logic | Vitest |
| Integration | The service works against the real things it uses: Postgres, Kafka, OpenFGA, Keycloak | The real products in containers, started for the test run. Never fakes for anything the chassis guarantees |
| Contract | A change to an API or an event type does not break its readers | The generated API and event schemas are compared with the committed ones in CI. A breaking change fails the build |
| Conformance | The service follows the chassis rules end to end | One suite, supplied by the chassis, run by every service against itself. Each check is proven against a deliberately broken example, so the suite is itself tested |
| End to end | The main journeys work through the real front end | Playwright, for a small number of journeys only |

Not done until there is a reason:

- **Load testing.** No real traffic yet.
- **Consumer-driven contract tests.** The contract layer above covers a platform where every service is yours.
- **Mutation testing** beyond the chassis's own code.

## Consequences

- **Positive:**
  - A new service is held to the platform's rules from its first commit, by a suite it did not have to write.
  - Tests run against the real database, broker and permission engine, so they fail for the reasons production would.
  - A breaking change is caught at build time, not by a consumer.
- **Negative:**
  - Integration tests need a container runtime and take longer than tests against fakes.
  - The conformance suite is chassis code to maintain, and a wrong check blocks every service.
  - End-to-end tests are slow and break easily, which is why there are few.
- **Against the chassis records:** no deviation, with two changes that follow from other records:
  - Chassis ADR 0018 tests against NATS. It is now Kafka (ADR 0007).
  - The end-to-end layer is new. The chassis records do not cover the front end (ADR 0024).

### Fastify: one built-in feature does most of the route testing

Fastify has a built-in way to send a request to a server without opening a network port, called `inject`. Route tests use it: they are fast, need no port, and exercise the real request handling, including the chassis's token and tenant checks. No plugin is needed. The chassis's testing package builds on it and supplies real signed test tokens, so no test turns token checking off.

### Still open

- 144 of the 291 requirements drawn from the chassis records name no test. Each needs a check in the conformance suite or a reason it has none.
- Which journeys the end-to-end tests cover.

### Revisit when

- There is real traffic. Add load tests.
- An application written by someone else reads the platform's APIs or events. Add consumer-driven contract tests.
