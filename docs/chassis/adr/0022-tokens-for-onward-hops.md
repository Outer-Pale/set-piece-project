# ADR 0022 · Tokens for onward hops

> **Superseded by** master ADR 0015, in part. Recorded 25 Nov 2026, in E01 build step 0.
>
> - **No longer stands:** declared calls read from a registry.
> - **Replaced by:** master ADR 0015: a service's declared calls come from the generated declarations files.
> - **Still stands:** the record, as ruled. Ruling R-4: 22.1 option B, after the skeleton. Ruling R-5: 22.2 option B, with a client-secret file written by `scripts/secrets-init` in place of a Keycloak client.
> - **Read with:** the E01 design checkpoint, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, sections 1.3 (R-4, R-5) and 4.6. Where this record and the checkpoint differ, the checkpoint wins.

## Status

- **Status:** Proposed, 18 Nov 2026. Written at Harry's request after the 18 Nov review (finding M3). Nothing here is decided.
- **Flagged for rework:** 20 Nov 2026. Master ADR 0015 (`docs/adr/`) withdrew the service registry. A service's declared calls come from the generated declarations files, not from a registry. Not yet reworded.
- **Amended:** 19 Nov 2026, by Harry's rulings on the independent review: I7, calls to platform services use the service's own identity; I13, a service-context token carries `sub`, following RFC 9068.
- **Batch:** 5 (cross-cutting, from the 18 Nov review)
- **Chassis package:** `@outer-pale/chassis-core` (the outbound token source), and the `edge-auth` token service
- **Reversal cost:** **High.** It is part of the token model (ADR 0006), which every service's trust decision depends on.

## Context

ADR 0006 decided that every hop carries a short-lived token addressed to one service. Rule I-6 says outbound calls "get a token for the target audience from the token source: a refreshed internal token for user context, or a client-credentials token for service context", and that a service never forwards its inbound token. The token service is part of the edge.

The review found that this leaves the protocol open:

- **How does a service get the token for the next hop?** If it asks the token service each time, `edge-auth` is on every call between services. ADR 0006 rejected option B (exchange at Keycloak) for exactly that: "latency, and an availability coupling".
- **What does the service present, and what entitles it to a token for that audience?**
- **Service tokens carry "`tenant` when acting for one"**, issued by Keycloak client credentials. Nothing verifies that claim, so any service could assert any tenant.
- **Work with no request** (ADR 0021) has no inbound token to exchange.

ADR 0003 T-6 limits the depth: a request path goes from the edge to a service and at most one service further.

### Decision drivers

1. Each hop still gets a token addressed to it alone (RFC 9700, as ADR 0006 quotes it)
2. No shared component on the path of every call between services
3. A service can get a token only for services it declares it calls
4. A compromised service cannot name an arbitrary person or tenant to another service
5. Build as little as possible

## Decision

Nothing below is decided. Each numbered part gives the options and what is proposed.

### 22.1 Calls made while handling a request

| Option | How it works | Benefits | Drawbacks |
|---|---|---|---|
| A. Ask the token service on each onward call | The service presents its inbound token and its own credential, and receives a token for the target | Simple to reason about. The token service sees and can refuse every hop | The token service is on every onward call (against driver 2). A cache keyed by inbound token and audience softens it for 60 s only |
| **B. The edge mints the onward tokens up front** | When it mints the token for the first service, the edge also mints one for each service that service declares it calls (ADR 0020, `calls`), and sends them together. The service attaches the matching one | No token-service call inside the cluster. Audiences are still single. The set is fixed by declarations (driver 3). Fits T-6: there is at most one further hop | Larger request headers. Tokens are minted for calls that may not happen (60 s life, one audience each). A service that calls many others carries many tokens |
| C. Each service signs its own onward token | The service mints a token for the target with its own key, naming the person | No central component at all | The target must trust the caller's word about who the person is, so one compromised service can act as anyone to its neighbours (against driver 4). Every service holds a signing key |
| D. One transaction token for the whole call chain | A token service issues one short-lived token that every service in the chain accepts, as in the IETF Transaction Tokens draft ([datatracker](https://datatracker.ietf.org/doc/draft-ietf-oauth-transaction-tokens/)) | A draft standard exists. One token | Its audience is the whole trust domain, not one service, which gives up ADR 0006's per-service audience. Still a working-group draft |

**Proposed: B.** Each onward token carries the same `sub`, `tenant`, `floor` and `scope` as the first, the target as `aud`, and `act` naming the first service (ADR 0006's token table). The first service cannot widen them, because it never mints. If a service must call something it did not declare, the call fails for want of a token, which is the intent.

### 22.2 Calls made with no request

Work in a `message`, `job` or `system` context (ADR 0021) has no inbound token.

| Option | Benefits | Drawbacks |
|---|---|---|
| A. Keycloak client-credentials tokens, as ADR 0006's table says | Nothing to build | The `tenant` claim on such a token is the service's own assertion. Keycloak is on the path. One Keycloak audience mapper per pair of services |
| **B. The token service issues service-context tokens** | The service authenticates to `edge-auth` with its Keycloak client-credentials token and asks for a token for a target and a tenant. The token service checks the target is in the service's declared `calls`, sets `tenant`, and sets `act` to the calling service. It can also carry the envelope's actor as an unverified `on_behalf_of` claim for audit | One issuer and one token shape for every internal call. The audience rule is enforced centrally | The token service is on the path of calls that start from messages and jobs. Cached per target and tenant for the token's life |

**Proposed: B.** These calls are off the request path, so the coupling in driver 2 matters less here than in 22.1. **Ruled 19 Nov (I13):** the token's `sub` is the calling service's own id, with a claim that marks it as a service, as RFC 9068 does for client-credentials tokens. ADR 0006 I-2 requires `sub`, so a token without one would be refused. A target tells a service-context call from a person's call by that claim, and decides by its own rules whether to accept it.

### 22.3 Rules, if 22.1 B and 22.2 B are accepted

| Rule | Detail |
|---|---|
| P-1 | A service receives onward tokens only for services in its registered `calls` list (ADR 0020). The chassis client refuses to call any other service |
| P-2 | Onward tokens travel in one request header set by the edge, are held in memory for the request only, are never logged, and are stripped from the request before the handler sees it |
| P-3 | A token in a `request` context is never reused in a `message` or `job` context. Work that outlives the request uses 22.2 |
| P-4 | The token service refuses a service-context token for a tenant that does not exist, and records every issue with the calling service, target and tenant |
| P-5 | A target treats a token whose `sub` is marked as a service as a service-context call. Routes declare whether they accept one (`callers: 'person'`, `'service'` or `'both'`) |
| P-6 | The token service runs at least two replicas and is part of the edge's availability target |
| P-7 | **Ruled 19 Nov (I7):** a call to a platform service (the permissions service, the registry) uses the service's own service-context token (22.2), in any context including a request. The token is cached for its 60 seconds. These calls do not count against the one-hop limit (ADR 0003, T-6) |

## Consequences

- **Positive, if accepted:**
  - Calls between services during a request need no token service and no identity provider.
  - A service cannot obtain a token for a service it does not declare.
  - The tenant on a service-context token is set by the issuer, not by the caller.
- **Negative:**
  - The edge must know each service's declared calls, so it depends on the registry (ADR 0020).
  - Request headers grow with the number of declared calls.
  - Calls that start from messages and jobs depend on the token service being up.
  - ADR 0006's token table changes: the service token is issued by the token service, not by Keycloak.
- **Changes to other records, if accepted:** ADR 0006 (the token table and I-6); ADR 0003 T-6 becomes a hard limit, because tokens exist for one further hop only.

### Confirm in the walking skeleton

- With the token service stopped, a request that needs one onward call still succeeds.
- A service calling a service it did not declare is refused by the chassis client, and by the target if the client is bypassed.
- A service-context token asking for an undeclared target is refused by the token service.
- The first service cannot use its onward token at any service but the one it names.

### Revisit when

- Call chains need more than one further hop. Reconsider option A or D for the deeper hops.
- The Transaction Tokens draft becomes an RFC and per-service audiences prove costly.
- Workload identity (SPIFFE) arrives under these tokens (ADR 0006's revisit list).
