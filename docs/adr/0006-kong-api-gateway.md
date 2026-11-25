# ADR 0006 · Kong as the API gateway

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry, after I advised a Fastify edge service instead.
- **Note:** 25 Nov 2026, by Harry's ruling R-0 on the E01 design checkpoint. The decision stands; one assumption behind it does not. This record assumed an open-source Kong with a future line. Kong's open-source line ends at 3.9.x: there is no 3.10 or later, and the open-source edition has no external-auth plugin (`request-callout` is Enterprise only). The platform uses Kong 3.9.x, DB-less, and calls `edge-auth` from `pre-function` and `post-function` Lua. Revisit when the 3.9 line stops getting patches. See sections 1.3 and 4.6 of `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`.
- **Reversal cost:** Medium. Services never see the gateway, so only the edge's configuration and the way routes are generated would change.

## Context

Requests from outside need one way in ([API gateway](https://microservices.io/patterns/apigateway.html)). The edge has two jobs:

- **Gateway work:** TLS, routing to services, rate limits and proxying.
- **Identity work:** checking the sign-in token and issuing the short-lived internal tokens. Chassis ADR 0006 gives this to a small service of the platform's own, `edge-auth`, whichever gateway is used.

Chassis ADR 0006 chose Envoy Gateway for the first job. Envoy Gateway is a Kubernetes controller, so it cannot be used on Docker Compose (ADR 0003).

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| **Kong** | A complete gateway product: routing, rate limits, plugins, an admin interface. Runs as a container on Docker Compose, from a configuration file or with a database. Apache-2.0 source | A second system to learn and configure, with plugins written in Lua. Its configuration must be kept in step with the service registry. One more container, or two with its database |
| A Fastify edge service on the chassis, with a plain reverse proxy for TLS | Nothing new to learn. `@fastify/http-proxy` and `@fastify/rate-limit` do the gateway work, and the chassis already checks tokens. One fewer product | The platform's own code proxies every request, so its limits matter. No admin interface or plugin catalogue |
| Envoy with a hand-written configuration | Closest to the chassis record | Envoy's configuration is hard to write by hand without the Kubernetes controller |

## Decision

**Kong is the API gateway.** It does the gateway work. The identity work stays with the platform's own `edge-auth` service, which Kong calls for each request.

## Consequences

- **Positive:**
  - Routing, rate limits and TLS come from a mature product, not from the platform's own code.
  - It runs on Docker Compose.
  - The platform's own service at the edge stays small.
- **Negative:**
  - One more product to learn, configure, upgrade and secure.
  - Kong's routes have to be generated from each service's declarations, as the edge's routes would have been for Envoy (chassis ADR 0020).
  - How Kong hands a request to `edge-auth` and passes the issued token on to the service has to be worked out. Chassis ADR 0006 left the same question open for Envoy.
- **Against the chassis records:** a moderate deviation. Chassis ADR 0006 names Envoy Gateway; Kong replaces it. That record was already flagged for rework after ADR 0003. The split between a gateway and `edge-auth`, the token model, and the rule that untrusted headers are stripped at the edge all stand.

### To confirm before building on it

I believe both of these and have not verified either. Each would change how Kong is used:

- Whether Kong's OpenID Connect plugin is in the paid edition only. This no longer matters: ADR 0012 ruled that `edge-auth` validates tokens and Kong's token plugins are not used.
- Whether prebuilt container images of the open-source edition are still published. If not, the image has to be built from source or the free tier of the paid edition used.

### Revisit when

- Keeping Kong's configuration in step with the registry costs more than the gateway work it saves.
- Either point above turns out to block the open-source edition.
