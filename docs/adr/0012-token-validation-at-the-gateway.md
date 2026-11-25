# ADR 0012 · Token validation at the gateway, with OAuth 2 and OpenID Connect

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry, who ruled the same day that Kong calls the platform's `edge-auth` service to do the validation.
- **Reversal cost:** **High.** Every caller, every service and the gateway are built around how identity is proved.

## Context

Every request from outside must prove who is making it. The standard way is OAuth 2 with OpenID Connect: a person signs in with an identity provider, which issues a signed token (a JWT), and the caller sends that token with each request.

Where the token is checked matters. If every service checks the outside token itself, a token stolen from one service works at all of them, and every service depends on the identity provider. If it is checked once at the gateway, the outside token goes no further ([access token](https://microservices.io/patterns/security/access-token.html)).

## Decision

- **People and clients sign in through OAuth 2 and OpenID Connect.**
- **The gateway validates the token on every request from outside.** A request with a missing, expired, wrongly signed or wrongly addressed token is refused at the gateway and never reaches a service.

## Consequences

- **Positive:**
  - One place enforces sign-in. No service can forget to.
  - The identity provider's token stops at the edge.
  - A standard protocol, so any compliant identity provider and any client library work.
- **Negative:**
  - The gateway is on every request and must be fast and available.
  - If the gateway is the only check, anything that reaches a service another way is trusted. See "What stays from the chassis records".
- **Against the chassis records:** no deviation in the decision. Chassis ADR 0006 already has the edge verify the identity provider's token once, with Keycloak as the provider. The product that sits at the edge changed with ADR 0006 (Kong), which is why how this is done needs care.

### What stays from the chassis records

Validating at the gateway is **in addition to** each service checking what it receives, not instead of it. Chassis ADR 0006 has the edge exchange the outside token for a short-lived internal token addressed to one service, and every service checks that internal token on every request (rules I-1, I-2 and I-4: no setting can turn the check off). That is what makes access to one service not mean access to all, which was Harry's stated aim on 18 Nov. This record does not change it.

### How the gateway does it: Kong, and where Fastify comes in

Kong (ADR 0006) can check a token in two ways. **Decided (Harry, 20 Nov 2026): Kong calls `edge-auth`.**

| Way | What it means |
|---|---|
| **Kong calls the platform's `edge-auth` service for each request** | `edge-auth` is a Fastify service on the chassis. It validates the outside token against the identity provider's published keys, then issues the internal token. This is the design in chassis ADR 0006, with Kong in Envoy's place. Key rotation is handled, because the keys are fetched |
| Kong's own JWT plugin validates the token | No call out. But the open-source plugin is given keys by hand, so a key rotation at the identity provider needs a configuration change, and it cannot issue the internal token. Kong's OpenID Connect plugin would do more; I believe it is in the paid edition only, which is unverified |

The internal token has to be issued by `edge-auth` whichever way is chosen, so letting it validate as well keeps one place responsible. Kong's own token plugins are not used.

**Fastify plugins that apply:**

- The chassis already checks tokens in every service with the `jose` library (chassis ADR 0006, rule I-2). Nothing needs adding for services.
- `@fastify/jwt` is the official Fastify plugin for the same job (version 10.2.8, published Nov 2026). The chassis record chose `jose` directly because it also signs tokens, rotates keys and publishes them, which `edge-auth` needs. Using both would be two libraries for one job, so there is no reason to add the plugin.

### To confirm before building on it

- How Kong passes a request to `edge-auth` and forwards the internal token to the service. Chassis ADR 0006 left the same question open for Envoy.

### Revisit when

- Applications written by other people call the platform. Their tokens and scopes need deciding then.
