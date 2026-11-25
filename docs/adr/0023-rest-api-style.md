# ADR 0023 · REST as the API style

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry. The conventions are carried through from chassis ADR 0009.
- **Reversal cost:** Medium to high. Every client, and the gateway's routes, are written against the style and its conventions.

## Context

Outside callers and other services need one predictable way to use a service's API. The main styles are REST over HTTP with JSON, GraphQL, and gRPC. gRPC is already allowed for measured high-throughput calls between services (ADR 0008).

## Decision

**Service APIs are REST: resources addressed by URL, HTTP methods, JSON bodies.** This is the style for every call from outside and the default for calls between services.

The conventions, from chassis ADR 0009 and chassis ADR 0005:

| Topic | Rule |
|---|---|
| Versions | The major version is in the path, `/v1/…`. Within a major only additive changes are allowed. A new major runs beside the old one for at least one platform release |
| Errors | One shape for every error: Problem Details (RFC 9457), with a stable code and a flag for whether to retry |
| Safe retries | Every request that creates or changes something accepts an `Idempotency-Key`, so a repeat does not act twice |
| Concurrent edits | A read returns the record's version as an `ETag`. An update must send it back in `If-Match`, and is refused if the record has changed |
| Lists | Paginated from the first version, by cursor, with no total count by default |
| Deadlines | The time left for a request travels with it. A request that runs out gets 504 |
| Work that finishes later | `202 Accepted`, with a resource the caller can poll |
| Naming | `camelCase` JSON, timestamps in UTC, opaque ids, `/v1/<plural-noun>/{id}` |
| The contract | An OpenAPI document generated from the service's code, committed, and checked in CI so a breaking change cannot slip through |

## Consequences

- **Positive:**
  - The most widely understood style, with the widest tool support. Kong routes it natively (ADR 0006).
  - Easy to call and inspect by hand.
  - One set of conventions means a client written for one service works the same against another.
- **Negative:**
  - Chattier than GraphQL for screens that need many related things. Read models answer that (ADR 0011).
  - Less efficient than gRPC per call, which is why ADR 0008 allows gRPC where it is measured to matter.
  - The conventions only help if every service follows them. The chassis enforces most of them.
- **Against the chassis records:** no deviation. It is chassis ADR 0009 and the contract style in chassis ADR 0005.
- **Fastify:** REST is what Fastify is built for, and no plugin is needed for the style itself. The chassis already registers the pieces: request and response checking from schemas, the error shape, idempotency keys and the generated OpenAPI document. Two official plugins do the last part, `@fastify/swagger` for generating the document and `@fastify/swagger-ui` for browsing it; whether the chassis uses them is a chassis detail.

### Still open in the chassis

- The idempotency record cannot be built as written (review finding X4).
- Lists that are both paginated and filtered by permission (review finding M5).

### Correction to an earlier finding

The review of the collaboration standard said chassis ADR 0009 has no convention for a request that finishes later (finding S13). That was wrong in part: part 9.7 has one, `202 Accepted` with a resource to poll. What is still missing is how a saga's outcome is reported through it.
