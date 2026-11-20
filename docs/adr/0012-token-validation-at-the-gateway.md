# ADR 0012 · Token validation at the gateway, with OAuth 2 and OpenID Connect

## Status

- **Status:** Accepted, 20 Nov 2026. R-12.2, R-12.3, R-12.7 and R-12.9 follow ADR 0029 as the owner ruled it on 20 Nov 2026: no token exchange in the first release, and keys read at start-up.
- **Level:** Architecture
- **Serves:** S-2, S-5 · **Within:** C-3
- **Reversal cost:** High. Every caller, every service and the gateway are built around how identity is proved.
- **Chassis records affected:** none in the decision. It is chassis ADR 0006 with Kong in Envoy's place.

## Context

Every request from outside must prove who is making it. The standard way is OAuth 2 with OpenID Connect: a person signs in with an identity provider, which issues a signed token, and the caller sends it with each request.

Where the token is checked matters. If every service checks the outside token itself, a token stolen from one service works at all of them, and every service depends on the identity provider. If it is checked once at the edge and exchanged, the outside token goes no further ([access token](https://microservices.io/patterns/security/access-token.html)).

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| Every service validates the identity provider's token | No exchange step | One stolen token works everywhere. Every service depends on the identity provider's keys |
| The gateway validates, and services trust the network | One check | Anything that reaches a service another way is trusted |
| **The edge validates and exchanges; every service validates what it receives** | The outside token stops at the edge. Access to one service is not access to all | An extra call per request, and a token-issuing service to own |

For the edge check itself:

| Way | What it means |
|---|---|
| **Kong calls the platform's `edge-auth` service** | `edge-auth` validates the outside token against the identity provider's published keys, so key rotation is handled, and issues the internal token. One place is responsible for both |
| Kong's own JWT plugin | No call out, but keys are given by hand, so a rotation needs a configuration change, and it cannot issue the internal token |

## Decision

- **People and clients sign in through OAuth 2 and OpenID Connect.**
- **Every request from outside is validated at the gateway, by `edge-auth`.** A browser proves itself with a session cookie, as ADR 0027 has it. A request with no valid proof is refused there and never reaches a service. A bearer token for a client that is not a browser is the same check and is not built until such a client exists.
- **`edge-auth` exchanges the outside token for a short-lived internal token addressed to one service.** Every service validates that internal token on every request.

### Rules

| ID | Rule |
|---|---|
| R-12.1 | The identity provider's token never passes the gateway |
| R-12.2 | The internal token is signed by `edge-auth`, names exactly one audience, and lives for at most two minutes. It carries the person, as Keycloak's subject id, which is never used again for anyone else and which no service maps to another; the tenant; the session it came from, by an id that `edge-auth` accepts as proof of nothing, being neither the cookie's value nor worked out from it; the correlation id; and that the gateway presents it. A token a service signs for itself carries the service, one audience, one tenant and no person, and lives no longer (ADR 0029, R-29.9). Every token carries an id of its own and names its kind: a person's, which only the gateway presents, or a service's own (ADR 0029, R-29.8 and R-29.9). A checker reads the kind first and takes only the kinds its route is declared for. The trace is not in the token: it travels as a `traceparent` header (ADR 0016, R-16.2) |
| R-12.3 | Every service validates the internal token on every request: signature, audience, expiry, algorithm, and that the token was issued for no longer than the lives stated in R-12.2. No setting, environment variable or network position turns the check off. No route takes a request without an internal token except these: a route declared public, `edge-auth`'s sign-in routes, the health routes that Compose and the gateway probe, and `edge-auth`'s endpoint for the gateway, which makes the token and is guarded by the network it listens on (ADR 0029, R-29.1) |
| R-12.4 | A service reads the caller only from the validated token, through the chassis. Identity never travels in a plain header |
| R-12.5 | A request with no valid token is answered 401, unless the route is declared public (ADR 0015). It is never treated as an anonymous caller |
| R-12.6 | `edge-auth` validates the outside token's issuer, audience, type, algorithm and expiry, against keys fetched from the identity provider |
| R-12.7 | A call from one service to another carries a token for that hop, which the caller signs itself (ADR 0029, R-29.9). A service never forwards the token it received, and none is given a token that names a person (ADR 0029, R-29.8) |
| R-12.8 | Kong's own token plugins are not used |
| R-12.9 | `edge-auth` signs with a key that has an id. Its public keys reach each service in the folder of public keys that apply writes, not by a call to `edge-auth`, and the chassis reads that folder at start-up (ADR 0029, R-29.4). During a rotation two keys are valid, so tokens signed with the old one are accepted until they expire |

## Consequences

- **Positive:**
  - One place enforces sign-in, and no service can forget to check.
  - A token taken from one service is useless at another.
  - A standard protocol, so any compliant identity provider works.
- **Negative:**
  - `edge-auth` is on every request and must be fast. It is a single point of failure, which is accepted (C-4).
  - `edge-auth` holds a signing key, which must be rotated and kept as a secret file (ADR 0013).
  - `edge-auth` validates tokens against fetched keys, not by asking Keycloak, so a person disabled in Keycloak keeps access until their token is next refreshed: at most five minutes (ADR 0027, R-27.8).
  - `edge-auth` does two jobs: it checks callers from outside and holds browser sessions (ADR 0027). It is the most security-critical code the platform owns.
- **Implementation note.** The chassis validates and signs with the `jose` library. `@fastify/jwt` does the validation half only, so it is not added.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-12.1 | R-12.3, R-12.4, R-12.5: each service refuses a forged identity header, a token for another audience, an expired token, an unsigned token, a token signed with the wrong algorithm, and no token | Conformance test, per service, on every pull request | Block |
| FF-12.2 | R-12.1, R-12.6: `edge-auth` refuses a wrong issuer, wrong audience, an identity token in place of an access token, and an expired token; the upstream request never carries the outside token | Gateway test (FF-06.1) against real Keycloak | Block |
| FF-12.3 | R-12.3: no setting or environment variable in the chassis or a service disables validation | Lint rule and a search of the config schema for a named list of forbidden switches | Block |
| FF-12.4 | R-12.7: a service that forwards its incoming token to another service is refused there, because the audience is wrong | Conformance test | Block |
| FF-12.5 | R-12.2: internal tokens issued in the gateway test have one audience and a lifetime of at most 120 seconds | Gateway test | Block |
| FF-12.6 | R-12.9: after a key rotation, a token signed with the previous key is accepted until it expires, and one signed with an unknown key is refused | Integration test on `edge-auth` and one service | Block |
| FF-12.7 | R-12.2, R-12.5, R-12.8: every route with no declared public flag refuses a request with no token, and the generated Kong file has no token plugin; a token presented by the gateway is refused on a route declared for services only | Script over the declarations and the generated Kong file, plus the gateway test | Block |

### Open questions

- The lifetimes and formats behind R-12.7 (ADR 0029; chassis ADRs 0021 and 0022).

### Revisit when

- Applications written by other people call the platform. Their tokens and scopes need deciding then.
