# ADR 0009 · Synchronous API conventions

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: R-2 says database, not schema, per ADR 0010 10.3; package names are `@outer-pale/chassis-*` (they were `@augur-chassis/*`), per ADR 0019 19.1; "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Amended:** 19 Nov 2026, to follow ADR 0023 (accepted in drafting, 19 Nov): C-1 and C-2 name the aggregate helper as the source of the version.
- **Amended:** 19 Nov 2026, by Harry's rulings on the second design review: R9, an exhausted deadline returns 504, and 503 is kept for an unavailable dependency.
- **Batch:** 2 (request path)
- **Chassis package:** `@outer-pale/chassis-http` (server side) and the outbound client in `core`
- **Reversal cost:** Medium to high. Conventions become client expectations, and an API that is already published can't easily change shape. Each convention is cheap to add at birth and costly to add across N services later.

## Context

Services call each other, and the UI calls services. Without shared conventions, each service invents its own versioning, errors, retries, pagination and concurrency control, and agents copy whichever they saw last.

The reference code already had two error shapes, `{error, message}` and RFC 9457, and it retried POST requests that had no idempotency key.

### Decision drivers

1. Prefer a published standard wherever one exists
2. A retry is always safe
3. A lost update is impossible
4. The chassis implements each convention, so services get it by default
5. Spectral rules and conformance tests can check each convention

## Decision

### 9.1 Versioning

| Option | Source | Benefits | Drawbacks |
|---|---|---|---|
| **Major version in the path (`/v1/…`)** | Google: "must not expose minor or patch version numbers" ([AIP-185](https://google.aip.dev/185)) | Visible. Routes easily at the gateway. One OpenAPI document per major | The URL changes on a major |
| Dated `api-version` query parameter | [Microsoft Azure](https://github.com/microsoft/api-guidelines/blob/vNext/azure/Guidelines.md) | Fine-grained evolution | Built for a vast external client base. Heavy to run |
| Media-type versioning, or avoid versioning | Zalando: "SHOULD avoid versioning", "MUST not use URL versioning" ([Zalando](https://opensource.zalando.com/restful-api-guidelines/)) | Pushes towards compatible change | Hard to route and to see. Poor tool support |

**Decided: the major in the path.** Within a major, only additive changes are allowed, and ADR 5's `oasdiff` gate enforces it. A new major runs alongside the old one for at least one platform release.

### 9.2 Errors

**RFC 9457 Problem Details, as the only error shape**, sent as `application/problem+json` ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457.html)):

- `type` is a stable URI per error, such as `https://augur.dev/problems/folio/document-locked`, and is listed in the service's OpenAPI document. `status` MUST match the HTTP status.
- Extension members:
  - `code`: a stable machine code
  - `tenant`: never; omitted on purpose
  - `errors[]`: validation failures, each with a JSON Pointer
  - `retryable`: a boolean
- The chassis maps every thrown `Problem`, validation failure, 401, 403, 404, 409, 412, 422, 429, 503 and 504 to this shape. Unknown errors become a 500 with no internal detail.

### 9.3 Idempotent retries

The standard is the IETF **Idempotency-Key** header, **draft-08** (22 Oct 2026; a working-group draft, not yet an RFC) ([datatracker](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/)). It matches Stripe's model ([Stripe](https://docs.stripe.com/api/idempotent_requests)).

| Rule | Detail |
|---|---|
| R-1 | Every POST or PATCH that creates or changes something MUST accept `Idempotency-Key`. Routes declare `idempotent: 'required'` or `'optional'` |
| R-2 | The chassis stores the key, a hash of the request, and the status and body of the response, in the service's own database, inside the handler's transaction, for 24 hours |
| R-3 | Same key and same request: replay the stored response, including errors. Same key, different request: **422**. Same key with the first request still running: **409**. Key missing where required: **400** (all as draft-08) |
| R-4 | The chassis outbound client generates the key once per logical call and reuses it across retries. **It never retries a POST or PATCH without one.** This fixes augur's `callService` |

### 9.4 Optimistic concurrency

| Rule | Detail |
|---|---|
| C-1 | Reads of an aggregate return `ETag: "<aggregate version>"`, the same version the collaboration standard puts on events (§3.2, rule 3). It is the root row's version, kept by the aggregate helper (ADR 0023, 23.1) |
| C-2 | Updates and deletes of an aggregate MUST send `If-Match`. Missing gives **428**. Mismatch gives **412** ([RFC 9110 §13.1.1](https://www.rfc-editor.org/rfc/rfc9110.html)). The version check and the update are one SQL statement, made by `trx.change` (ADR 0023, A-2) |

### 9.5 Pagination

Lists are paginated from the first version ([AIP-158](https://google.aip.dev/158): "must provide pagination at the outset"). They are cursor-based, not offset-based (Zalando, "SHOULD prefer cursor-based pagination"):

- The request takes `pageSize`, with a declared default and maximum, and `pageToken`.
- The response returns `items[]` and `nextPageToken`. The token is opaque and URL-safe, and the chassis signs it so clients can't build their own.
- **No total count by default** (Zalando #254). A route may offer one explicitly when it is cheap.

### 9.6 Deadlines and timeouts

No standard HTTP deadline header exists. gRPC uses `grpc-timeout`, and Envoy uses `x-envoy-expected-rq-timeout-ms` ([Envoy router](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/router_filter)). Google propagates one deadline across the call tree, and shows how unbounded waits cascade ([SRE book](https://sre.google/sre-book/addressing-cascading-failures/)).

**[AUGUR] decision:** `x-augur-timeout-ms`, a *relative* budget in milliseconds. Relative avoids clock skew between pods.

- The edge sets it from the route's declared timeout.
- The chassis turns it into an `AbortSignal` for the handler and its database queries.
- The chassis outbound client sends the remaining budget minus a margin to the next hop.
- A request arriving with no budget left gets **504**, with `retryable: false` (ruled 19 Nov, R9). 503 is kept for a dependency that is unavailable.
- The header is a hint between trusted services. The edge strips it from clients.

ADR 16 sets the timeout and retry numbers.

### 9.7 Shape and naming

| Item | Rule |
|---|---|
| JSON names | `camelCase` (Google's JSON mapping, and natural in TypeScript) |
| Time | RFC 3339 strings in UTC |
| Identifiers | Opaque strings. ADR 10 sets the format |
| Resource paths | `/v1/<plural-noun>/{id}`. Custom actions are `POST /v1/<noun>/{id}:<verb>` (Google's custom-method form) |
| Long operations | `202 Accepted` with an operation resource the client can poll (the [AIP-151](https://google.aip.dev/151) idea in REST form) |
| Rate limits | `429` with `Retry-After` now. The IETF `RateLimit` fields (draft-11, not final) are adopted when they become an RFC |
| Tracing | W3C `traceparent` in and out on every request (ADR 15) |

## Consequences

- **Positive:**
  - Retries are safe by construction.
  - Lost updates are blocked.
  - There is one error shape.
  - Every list paginates.
  - Deadlines bound every chain.
- **Negative:**
  - The idempotency store costs a table and a write per mutating request.
  - `If-Match` makes clients carry versions.
  - The deadline header is AUGUR's own, not a standard.
  - Idempotency-Key is still a draft, so it may change before it becomes an RFC.

### Conformance checks (for ADR 18)

- Spectral rules: path majors, problem responses on every route, pagination parameters on every list, `If-Match` on every update.
- Runtime checks: a replayed POST returns the stored response; a changed body under the same key returns 422; a stale `If-Match` returns 412; an exhausted budget returns 504; the outbound client refuses to retry a POST without a key.

### Revisit when

- Idempotency-Key or RateLimit become RFCs. Align with the final text.
- An external developer API appears. Reconsider dated versions for that API alone.
