# ADR 0008 · gRPC for high-throughput synchronous internal calls

## Status

- **Status:** Accepted, 19 Nov 2026
- **Level:** Architecture
- **Serves:** none yet. No scenario on `scenarios.md` needs it at the stated scale · **Within:** C-2
- **Reversal cost:** Medium. Each gRPC interface is a contract its callers are written against, but only services that opt in are affected.
- **Chassis records affected:** an addition. Chassis ADRs 0005, 0009 and 0016 assume JSON over HTTP for every synchronous call.

## Context

Most collaboration between services is asynchronous (ADR 0007). Some calls need an answer now ([remote procedure invocation](https://microservices.io/patterns/communication-style/rpi.html)), and those are REST calls with JSON bodies (ADR 0023). gRPC sends compact binary messages over long-lived HTTP/2 connections, from contracts written in Protocol Buffers. It is cheaper per call and adds streaming. It also adds a second contract language, a second set of conventions and a second client.

At the stated scale (under 50 requests a second at the gateway) no call path is known to need it.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| JSON over HTTP only | One contract language, one client, one set of conventions | No answer if a path is later measured as too slow |
| gRPC for all internal calls | Typed contracts and lower cost everywhere | Two of everything from the first service, for no measured need |
| **gRPC allowed, by measured exception** | The option exists. Nothing is built until a path proves the need | The exception needs a test, or it becomes a matter of taste |

## Decision

**gRPC may be used for a synchronous call between services where high throughput is measured to need it.** JSON over HTTP is the default for every other synchronous call and for every call from outside through the gateway.

### Rules

| ID | Rule |
|---|---|
| R-08.1 | A call path uses gRPC only after a recorded measurement shows that JSON over HTTP misses a stated target for that path. The measurement is kept with the service |
| R-08.2 | gRPC is never exposed through the gateway (ADR 0006) |
| R-08.3 | gRPC is served and called through the chassis, so token checks, tenant handling, deadlines and telemetry are the same code as for HTTP |
| R-08.4 | The gRPC equivalents of the REST conventions (errors, safe retries, version checks, deadlines) are decided in one record before the first gRPC interface ships |
| R-08.5 | No chassis work is done for gRPC until a path passes R-08.1 |

## Consequences

- **Positive:**
  - A lower-cost path is available without reopening the API style.
  - Nothing is paid until it is needed.
- **Negative:**
  - Once used, two contract languages and two clients exist, and the conventions must behave the same in both.
  - Harder to inspect by hand than JSON.
- **Implementation note.** `@connectrpc/connect-fastify` adds gRPC to a Fastify server as a plugin. It serves the gRPC protocol over HTTP/2 only; over HTTP/1.1 it serves the Connect protocol and no bidirectional streaming ([Connect server plugins](https://connectrpc.com/docs/node/server-plugins/)). A Fastify server speaks either HTTP/1.1 or cleartext HTTP/2 on a port, not both, so a service that serves gRPC needs a second listener, or uses the Connect protocol on its existing port. This is settled under R-08.4.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-08.1 | R-08.1: no `.proto` file and no gRPC or Connect import exists in a service that has no recorded measurement | Script: a service with gRPC artefacts must have a `grpc-justification.md` in its own folder, naming the path, the target and the measured result. On every pull request | Block |
| FF-08.2 | R-08.2, R-08.3: no gateway route points at a gRPC listener, and no service imports a gRPC or Connect package except through the chassis | Check on the generated gateway configuration (ADR 0015), and a lint rule | Block |
| FF-08.3 | R-08.4, R-08.5: the first change that adds a gRPC interface comes after the record of gRPC conventions exists, and no chassis work for gRPC was done before a path passed R-08.1 | Review checklist: no tool can tell when work was done | Review |

### Revisit when

- The first call path passes R-08.1. Write the record R-08.4 asks for.
- No path has passed after the first services are built. Withdraw this record.
