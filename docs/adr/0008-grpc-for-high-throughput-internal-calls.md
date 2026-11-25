# ADR 0008 · gRPC for high-throughput synchronous internal calls

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry. I advise treating it as an exception with a test, not a default; see "Advice recorded with this decision".
- **Reversal cost:** Medium. Each gRPC interface is a contract its callers are written against, but only the services that opt in are affected.

## Context

Most collaboration between services is asynchronous, through events (ADR 0007). Some calls need an answer now ([remote procedure invocation](https://microservices.io/patterns/communication-style/rpi.html)). The chassis records make those HTTP calls with JSON bodies: Fastify on the server, contracts generated as OpenAPI, and one outbound client with deadlines, retries and limits (chassis ADRs 0005, 0009 and 0016).

gRPC sends compact binary messages over long-lived HTTP/2 connections, from contracts written in Protocol Buffers. It is faster per call and adds streaming. It also adds a second contract language and a second way to call.

## Decision

**gRPC is used for synchronous calls between services where high throughput is needed.** JSON over HTTP stays the default for every other synchronous call, and for every call from outside through the gateway (ADR 0006).

## Consequences

- **Positive:**
  - Lower cost per call and per connection on the paths that need it.
  - Contracts are typed and checked at build time.
  - Streaming between services becomes possible.
- **Negative:**
  - **Two contract languages.** Protocol Buffers beside the schemas the HTTP contracts are generated from.
  - **Two sets of conventions.** The HTTP rules for errors, safe retries, version checks and deadlines (chassis ADR 0009) each need a gRPC equivalent, and the two must behave the same.
  - **A second client.** The outbound client's retries, limits and deadlines (chassis ADR 0016) must be matched for gRPC.
  - Harder to inspect by hand than JSON.
- **Against the chassis records:** an addition, and a moderate deviation. No chassis record mentions gRPC. Chassis ADRs 0005, 0009 and 0016 assume HTTP with JSON for every synchronous call, and chassis ADR 0003 (rule T-6) keeps synchronous chains to one hop, which limits how often a high-throughput internal call should arise.

### Fastify can serve it as a plugin

Fastify does not speak gRPC by itself. There are two ways to add it:

| Way | What it means |
|---|---|
| **A plugin on the existing Fastify server**, `@connectrpc/connect-fastify` | The same server serves gRPC and HTTP. Token checks, tenant handling, deadlines and telemetry from the chassis apply to both, because they are the same Fastify hooks. One port, one process, no second server |
| A separate gRPC server in the same service, `@grpc/grpc-js` | A second server and a second port, with the chassis's checks written again for it |

**The plugin is the one to use.** It keeps gRPC inside the chassis instead of beside it. Checked on the npm registry on 19 Nov 2026: `@connectrpc/connect-fastify` 2.3.0, published Oct 2026, Apache-2.0, for Node 22 and later. It has not been tried on Node 26.

### Advice recorded with this decision

- **Make it an exception with a test.** A call path uses gRPC only when a measurement shows JSON over HTTP is too slow or too costly for it. Without that test, "high throughput" becomes a matter of taste and the platform grows two of everything.
- **No service needs it yet.** Nothing in the design so far has a measured high-throughput internal call. This record allows gRPC; it does not ask any service to adopt it.
- **The chassis work can wait** until the first service passes the test.

### Revisit when

- The first call path passes the test. Decide the gRPC equivalents of the HTTP conventions then.
- No call path has passed the test after the first services are built. Consider withdrawing this record.
