# ADR 0006 · Identity provider and token model

> **Superseded by** master ADRs 0006, 0012 and 0014, in part. Recorded 25 Nov 2026, in E01 build step 0.
>
> - **No longer stands:** Envoy Gateway as the edge, and the Kubernetes wording.
> - **Replaced by:** master ADR 0006 (Kong as the gateway), master ADR 0012 (`edge-auth` validates tokens at the gateway) and master ADR 0014 (Keycloak). Ruling R-0: Kong 3.9.x open source, DB-less, calls `edge-auth` from `pre-function` and `post-function` Lua.
> - **Still stands:** the split between the gateway and `edge-auth`, the token model in 6.2 (I-1 to I-7), and stripping untrusted headers at the edge. I-1's `public: true` is suspended until a master record allows it. Ruling R-15: the Keycloak user id is the permanent person id.
> - **Read with:** the E01 design checkpoint, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, sections 1.2, 1.3 (R-0, R-15) and 4.6. Where this record and the checkpoint differ, the checkpoint wins.

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet.
- **Flagged for rework:** 19 Nov 2026. Master ADR 0003 (`docs/adr/`) chose Docker Compose over Kubernetes. It relies on Envoy Gateway, a Kubernetes controller. The edge needs a gateway that runs as a plain container. Not yet reworked: the text below still describes Kubernetes.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: Package names are `@outer-pale/chassis-*` (they were `@augur-chassis/*`), per ADR 0019 19.1; "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Amended:** 19 Nov 2026, by Harry's rulings on the second design review: R10, untrusted headers are stripped once, at the edge, and the chassis reads its own headers only on a request with a valid internal token, which answers finding X5; R6, the floor leaves the internal token, because the floor is business logic above the chassis (ruled 18 Nov). Other mentions of the floor in this record describe the earlier design.
- **Batch:** 2 (request path)
- **Chassis package:** `@outer-pale/chassis-http` (verification and request context), `@outer-pale/chassis-core` (the outbound token source)
- **Reversal cost:**
  - **High for the token model.** Every service's trust decision depends on it. It is ranked first in the research brief's day-one list.
  - Medium for the identity provider (IdP), because OIDC is standard and a switch costs mostly migrating users and realm config.

## Context

The chassis has to answer, for every request: *who is calling, on whose behalf, for which tenant, and can I trust that?*

The reference code got the shape right and the plumbing wrong:
- The gateway verified the Keycloak token and minted a 60-second Ed25519 token for each audience.
- The service-side hook then copied the verified caller into mutable `x-user-*` headers.
- Env switches turned verification off, and a missing token meant "no caller" instead of 401.
- The edge's `jwtVerify` pinned no algorithms and didn't check `typ`.

(See the step 1 note.)

### Standards that bind the choice

- **RFC 9068 §4.** A resource server MUST check:
  - `typ` is `at+jwt`
  - `iss` matches exactly
  - `aud` contains this server
  - the signature verifies and `alg` isn't `none`
  - `exp`, with a small leeway

  It also requires `iss`, `exp`, `aud`, `sub`, `client_id`, `iat` and `jti` ([RFC 9068](https://www.rfc-editor.org/rfc/rfc9068)).
- **RFC 8725.** Validators "MUST NOT use any other algorithms" than an allowed set. Explicit typing is RECOMMENDED, and it only disambiguates if *every* validator checks `typ` ([RFC 8725 §3.1, §3.11](https://www.rfc-editor.org/rfc/rfc8725)).
- **RFC 9700.** Access tokens "SHOULD be audience-restricted to a specific resource server or… a small set", and a server "MUST refuse" tokens not meant for it ([RFC 9700 §2.3, §4.10.2](https://www.rfc-editor.org/rfc/rfc9700)).
- **NIST SP 800-207.** "Network location alone does not imply trust" ([NIST](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-207.pdf)).

### Decision drivers

1. Each service checks a token addressed to it. Nothing else is identity
2. Fail closed: no token, or a bad token, means 401 unless the route is explicitly public
3. The IdP isn't on the path of every internal hop
4. Tenant and floor are verified once, at the edge, and carried signed
5. Use a standard IdP and standard token formats. Build as little as possible
6. Self-hostable on Kubernetes, with a licence that suits a product operators install

## Decision

### 6.1 Identity provider

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. Keycloak 26.8** | Apache-2.0, CNCF Incubating ([CNCF](https://www.cncf.io/projects/keycloak)). **Organizations** fully supported since 26.0, with an `organization` token claim and an IdP per organisation ([26.0](https://www.keycloak.org/2024/10/keycloak-2600-released); [admin guide](https://www.keycloak.org/docs/latest/server_admin/index.html)). A per-client "Use at+jwt as access token header type" setting since 26.2 ([release notes](https://www.keycloak.org/docs/latest/release_notes/index.html)). Standard token exchange since 26.2. DPoP supported since 26.4. Already used in augur | Heavy JVM (memory). Only the latest minor gets fixes, with no LTS line. The `at+jwt` header is **off by default**. Token exchange has limits: "Both clients must be in the same realm", `audience` can only narrow, and there is "not yet… support for the `resource` parameter" ([token exchange](https://www.keycloak.org/securing-apps/token-exchange)) |
| B. Zitadel v4 | Native multi-tenancy (instances and organisations). Written in Go, so light | **AGPL-3.0 since v3** (March 2025) ([Zitadel](https://zitadel.com/blog/apache-to-agpl)), which needs a licence review for a product others install. `at+jwt` support not confirmed. Token exchange lacks resource indicators |
| C. authentik | MIT core | Multi-tenancy sits behind a flag, and the embedded outpost doesn't support it ([authentik](https://docs.goauthentik.io/sys-mgmt/tenancy/)). Enterprise features are licensed separately |
| D. Ory Kratos and Hydra | Apache-2.0, cloud-native | Self-hosted multi-tenancy needs the Ory Enterprise Licence ([Ory](https://www.ory.com/docs/self-hosted/oel)) |
| E. Managed (Auth0, WorkOS, Entra) | No IdP to run | Breaks self-hosting by operators |

**Decided: A, Keycloak.** It is the only option that is permissively licensed, CNCF-governed, multi-tenant through Organizations, and able to emit RFC 9068 `at+jwt` tokens.

Required realm settings, provisioned as code:
- `at+jwt` turned on for every client
- an audience mapper per client
- the `organization` scope
- lightweight access tokens where possible

### 6.2 Token model inside AUGUR

| Option | How it works | Benefits | Drawbacks |
|---|---|---|---|
| A. Forward the Keycloak token unchanged | Every service validates the user's Keycloak token against Keycloak's JWKS | Nothing to build. Standard. The research brief's suggestion | The token's `aud` must list every service it might reach, which breaks RFC 9700's audience restriction. A token stolen from one service works at all of them. Tenant and floor come from IdP claims, and floor membership isn't an IdP concept |
| B. Per-hop exchange at Keycloak (RFC 8693) | Each hop swaps its token for one addressed to the next service | Standard, with narrow audiences | Puts Keycloak on every internal hop (latency, and an availability coupling). `audience` only narrows and `resource` isn't supported, so the first token still has to carry the broad audience |
| **C. Edge-minted internal tokens (the Access Token pattern)** | The edge verifies the Keycloak token once, resolves tenant and floor, then mints a short-lived, per-audience, RFC 9068-shaped token signed by the platform. Onward hops get a new token from the same token service | Narrow audience per hop. Keycloak only on the edge. Tenant and floor verified once and signed. Matches microservices.io's Access Token pattern ([Access Token](https://microservices.io/patterns/security/access-token.html)). Proven design in augur | AUGUR runs a small token service: key management, rotation, a JWKS endpoint. It is a high-value component |
| D. Phantom token | Clients get opaque tokens, and the edge introspects them and forwards a JWT ([Curity](https://curity.io/resources/learn/phantom-token-pattern/)) | Clients never see claims | One introspection per new token. It can be added later on top of C |

**Decided: C.** This is the one piece of identity AUGUR builds itself, because no off-the-shelf piece meets RFC 9700's audience restriction without putting the IdP on every hop. It is small: `jose` signs, rotates keys and serves a JWKS. augur already has a working version.

#### The tokens

| Token | Issued by | `aud` | `typ` | Life | Carries |
|---|---|---|---|---|---|
| User access token | Keycloak | `augur-edge` only | `at+jwt` | Keycloak default (5 min) | `sub`, `client_id`, `organization`, scopes |
| **Internal access token** | AUGUR token service (part of the edge) | One target service | `at+jwt` | 60 s | `sub`, `client_id`, `tenant`, `scope`, `act` (the calling service, on onward hops; [RFC 8693 §4.1](https://www.rfc-editor.org/rfc/rfc8693)), `jti`, `iat` |
| Service token (no user) | Keycloak, client credentials | One target service, through an audience mapper | `at+jwt` | Keycloak default | `client_id`, `tenant` when acting for one |

#### Edge shape

| Option | Benefits | Drawbacks |
|---|---|---|
| A Node edge service built on the chassis, proxying with `@fastify/reply-from` | One language. Full control. augur's approach | AUGUR maintains a proxy (streaming, websockets, timeouts) |
| **Envoy Gateway (Gateway API) for ingress, plus an `edge-auth` service on the chassis through external authorization** | Envoy handles TLS, routing, rate limits and proxying. The Node service only verifies, resolves and mints. Gateway API is the Kubernetes standard ([Gateway API](https://kubernetes.io/blog/2025/11/06/gateway-api-v1-4/)) | Two components. Envoy Gateway's own JWT filter can't check `typ` or pin algorithms ([jwt_types.go](https://github.com/envoyproxy/gateway/blob/main/api/v1alpha1/jwt_types.go)), so verification has to happen in `edge-auth` anyway |

**Decided: Envoy Gateway plus `edge-auth`.** In the skeleton, confirm that Envoy Gateway's external-auth policy can forward the minted token from `edge-auth` to the backend as a header.

#### Rules the chassis enforces

| Rule | Detail |
|---|---|
| I-1 | Every route needs a verified token. `public: true` on a route is the only exception, and it is listed in the OpenAPI document |
| I-2 | Verification uses `jose` `jwtVerify` with `typ: 'at+jwt'`, `algorithms: ['EdDSA']` (internal) or the realm's algorithm (Keycloak), exact `issuer`, `audience: <this service>`, `requiredClaims: ['sub','client_id','jti','iat']`, `maxTokenAge` and `clockTolerance: '5s'` (was 30 s; Harry, 12 Dec 2026, skeleton review) ([jose options](https://github.com/panva/jose/blob/main/docs/jwt/verify/interfaces/JWTVerifyOptions.md)) |
| I-3 | The verified caller is a frozen, typed `req.caller`. The **edge** strips every `x-user-*`, `x-augur-*` and forwarded-identity header from a request that comes from outside. Inside the platform, the chassis reads its own headers (the deadline, the correlation id and the onward token) only on a request that carries a valid internal token, and ignores them otherwise (ruled 19 Nov, R10). No code path reads identity from headers |
| I-4 | No configuration or environment variable turns verification off. Tests mint real tokens with `@outer-pale/chassis-testing` against a test JWKS |
| I-5 | JWKS comes from `createRemoteJWKSet`, with its defaults kept (10 min cache, 30 s cooldown for unknown `kid`, 5 s timeout). Fetch failure gives 503, not 401 |
| I-6 | Outbound calls through the chassis client get a token for the target audience from the token source: a refreshed internal token for user context, or a client-credentials token for service context. Services never forward their inbound token |
| I-7 | Keys are Ed25519 with a `kid`. Signing keys are mounted as secret files (ADR 14). A next key is published before it is used |

**Browser sessions:** how the shell holds tokens is outside the chassis's scope. The UI design should consider a backend-for-frontend, as the OAuth for browser-based apps guidance recommends.

## Consequences

- **Positive:**
  - Every hop has a narrow, typed, short-lived token that it checks itself.
  - Identity can't come from headers.
  - Keycloak is off the internal hot path.
  - Tenant and floor are signed facts.
- **Negative:**
  - AUGUR owns a token service and its keys.
  - Envoy Gateway is another component.
  - Keycloak needs realm config as code.
  - Keycloak has no LTS line, so minor upgrades have to keep pace.
- **Fixes from the reference code:** header round-tripping, env bypass switches, no-token-means-anonymous, unpinned algorithms and missing `typ`.

### Confirm in the walking skeleton

- A forged `x-user-id` header is ignored.
- A Keycloak ID token is rejected (`typ`).
- A token for service A is rejected by service B (`aud`).
- An HS256 token signed with the public key is rejected.
- Envoy forwards the token minted by `edge-auth`.

### Revisit when

- Keycloak supports `resource` in token exchange. Reconsider option B for onward hops.
- Zero-trust or mTLS requirements arrive (the "can wait" list). Add workload identity such as SPIFFE under these tokens.
