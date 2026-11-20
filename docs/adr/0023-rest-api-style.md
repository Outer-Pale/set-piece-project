# ADR 0023 · REST as the API style

## Status

- **Status:** Accepted, 20 Nov 2026
- **Level:** Architecture
- **Serves:** S-8, S-10 · **Within:** C-1
- **Reversal cost:** Medium to high. Every client and the gateway's routes are written against the style and its conventions.
- **Chassis records affected:** none. It is chassis ADR 0009 and the contract style in chassis ADR 0005.

## Context

Outside callers and other services need one predictable way to use a service's API. With agents writing most clients and handlers (C-1), one set of conventions matters more than the best style for any single call.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| **REST over HTTP with JSON** | The most widely understood style, with the widest tooling. Kong routes it natively. Easy to call and inspect by hand | Chattier than GraphQL for screens that need many related things |
| GraphQL | One request for a whole screen | A gateway-level schema that joins services, which works against data ownership (ADR 0001) |
| gRPC everywhere | Typed, compact | Not callable from a browser without a translation layer. See ADR 0008 |

## Decision

**Service APIs are REST: resources addressed by URL, HTTP methods, JSON bodies.** This is the style for every call from outside, and the default for calls between services.

### Rules

| ID | Topic | Rule |
|---|---|---|
| R-23.1 | Contract | An OpenAPI document is generated from the service's code and committed. The code is the source; the document is checked, never edited |
| R-23.2 | Versions | The major version is in the path, `/v1/…`. Within a major only additive changes are allowed. A new major runs beside the old one for at least one platform release |
| R-23.3 | Errors | One shape for every error: Problem Details ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html)), with a stable code, a flag for whether to retry, and the correlation id, which the gateway also returns as a header on every response (ADR 0006, R-06.6) |
| R-23.4 | Safe retries | Every request that creates or changes something accepts an `Idempotency-Key`, so a repeat does not act twice. The record of a key belongs to one caller and one route. |
| R-23.5 | Concurrent edits | A read returns the record's version as an `ETag`. An update must send it back in `If-Match` and is refused if the record has changed |
| R-23.6 | Lists | Paginated from the first version, by cursor, with no total count by default |
| R-23.7 | Deadlines | The time left for a request travels with it. A request that runs out is answered 504 |
| R-23.8 | Later work | `202 Accepted`, with a resource the caller can poll. A saga reports its outcome this way (ADR 0009) |
| R-23.9 | Naming | `camelCase` JSON, timestamps in UTC, opaque ids, `/v1/<plural-noun>/{id}`. A plural noun belongs to one service, so no two services serve one outside path (ADR 0015, R-15.6) |
| R-23.10 | Public routes | A route needs a verified caller unless it is declared public (ADR 0012, R-12.5) |
| R-23.11 | Safe methods | `GET` and `HEAD` change no domain data. The one thing they may write is an audit record, through the outbox (ADR 0017, R-17.9); in `edge-auth`, which holds sessions and no domain data, they may also write a session (ADR 0027). The check against forged requests relies on this (ADR 0027, R-27.3) |

## Consequences

- **Positive:**
  - A client written for one service works the same against another.
  - The front end gets typed clients generated from the same contracts (ADR 0024).
  - A breaking change is caught before merge (S-10).
- **Negative:**
  - A screen that needs many related things makes several calls. Read models answer that (ADR 0011).
  - The conventions help only if every service follows them, so the chassis must provide them and CI must check them.
- **Implementation note.** `@fastify/swagger` generates the document from route schemas. Whether the chassis uses it is a chassis detail.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-23.1 | R-23.1: regenerating the OpenAPI document gives the committed file | Chassis command with `--check`, on every pull request | Block |
| FF-23.2 | S-10, R-23.2: no breaking change against the last released document of the same major | `oasdiff breaking`, on every pull request | Block |
| FF-23.3 | R-23.2, R-23.6, R-23.9, R-23.11: path, pagination and naming conventions hold, and no `GET` or `HEAD` route is declared as changing data | Spectral rule set shipped by the chassis, on every pull request | Block |
| FF-23.4 | R-23.3, R-23.4, R-23.5, R-23.11: error shape, idempotent replay, and `If-Match` answers of 412 and 428 behave as stated; a key used by one caller does nothing for another; a `GET` changes no table but the outbox, and in `edge-auth` the session table | Conformance test, per service | Block |
| FF-23.5 | R-23.1, R-23.7, R-23.8, R-23.10: responses match the committed document, including the 504 for a spent deadline and the 202 with a resource to poll; a route not declared public refuses a request with no caller | Response validation against the document in the service's integration tests | Block |

### Open questions

- How an idempotency record is stored. The chassis design for it cannot be built as written (chassis review finding X4). A convention that needs no store was not weighed here and could be: a create as a `PUT` to an id the client makes, with `If-Match` covering updates as it already does.
- Lists that are both paginated and filtered by permission. ADR 0022, R-22.14 proposes how; the file browser in S-1 is the first such list.
- Fields an admin adds to the standard object model (product definition). The contract is generated from code, so a field added at run time has no place in it yet. Deferred on purpose (ADR 0025).

### Revisit when

- Screens routinely need more calls than a read model can save.
