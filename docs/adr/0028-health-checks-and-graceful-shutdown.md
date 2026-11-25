# ADR 0028 · Health checks and graceful shutdown

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry, on my recommendation: keep the chassis's health routes and wire them to Docker Compose.
- **Reversal cost:** Low. The routes live in the chassis, and how Compose uses them is a few lines per service.

## Context

Something must know whether a service is alive, and whether it is ready to take work ([health check API](https://microservices.io/patterns/observability/health-check-api.html)). The two are different: a service waiting for its database is alive and not ready. When a service is stopped, requests already in progress should finish.

Chassis ADR 0016 designed this for Kubernetes, which has separate checks for alive, ready and started, and takes an unready instance out of rotation. Docker Compose (ADR 0003) has one health check per container, and does not route traffic.

### Options considered

| Option | What it means | Trade-off |
|---|---|---|
| **A. Keep the chassis routes, wire them to Compose** | Each service keeps its alive and ready routes. Compose uses the ready route as its health check and to order start-up. The gateway uses it to decide where to send requests | A little wiring per service. Keeps the difference between alive and ready |
| B. One Compose health check only | One simple check per container | Less to build. No way to say "alive but not ready", so a service waiting on its database looks either broken or fine |

## Decision

**Option A.**

- **Every service has two routes,** supplied by the chassis: one that says the process is alive, and one that says it is ready, which also checks each thing the service declares it uses.
- **Docker Compose uses the ready route as the container's health check,** and starts a service only after the things it depends on report healthy.
- **Kong uses the ready route to decide which instances get requests,** so an unready instance receives none.
- **On a stop signal a service drains:** it reports not ready, stops taking new requests, lets requests in progress finish within a time limit, stops its consumers, closes its connections, sends its last telemetry and exits.
- **Compose is told to wait longer than the drain** before it kills the container.

## Consequences

- **Positive:**
  - A service that is starting, or has lost its database, gets no traffic and is not restarted for it.
  - Start-up order comes from each service's declared dependencies, not from a hand-written list.
  - A deploy does not cut off requests in progress.
- **Negative:**
  - Compose restarts a container only when its process exits. A process that is alive but stuck is not restarted automatically, as it would be on Kubernetes. The alive route is there for an outside check or a person to use.
  - With one instance of a service, a restart is a short outage whatever the drain does.
  - The ready route must not be too strict. If it fails whenever a dependency blips, the whole platform flaps.
- **Against the chassis records:** a small deviation, forced by Docker Compose. The routes and the drain steps in chassis ADR 0016 (parts 16.1 and 16.2) stand. What changes is what reads them:

| Chassis ADR 0016 has | Now |
|---|---|
| Three Kubernetes probes | One Compose health check on the ready route. The start-up check folds into it |
| Kubernetes takes an unready instance out of rotation | Kong does, through its own health checks |
| A pause before shutdown so traffic stops arriving first | The service reports not ready first, and Kong stops sending |
| The relay releases its lease | No relay (ADR 0010) |

Two older findings still apply and are not settled here: whether a service should be unready when the broker is down (X9), and a request allowed 30 seconds against a 20-second drain (X10).

### Fastify

- **Shutdown is built in.** Fastify has a `close` method that stops accepting connections, waits for requests in progress and runs each plugin's clean-up in order. The chassis calls it on the stop signal. No plugin is needed.
- **`@fastify/under-pressure` is already in the chassis** (chassis ADR 0016). It can also expose a status route, but the chassis has its own two routes, so that feature is not used.

### To confirm before building on it

- That the open-source edition of Kong runs health checks against its upstream instances. I believe it does and have not verified it.

### Revisit when

- A stuck-but-alive process causes a real outage. Add something that restarts on the alive route.
