# ADR 0006 · Kong as the API gateway

## Status

- **Status:** Accepted, 19 Nov 2026
- **Level:** Architecture
- **Serves:** S-13, S-16 · **Within:** C-2, C-3
- **Reversal cost:** Medium. Services never see the gateway, so only the edge's configuration and the way routes are generated would change.
- **Chassis records affected:** 0006 (Envoy Gateway, a Kubernetes controller, is replaced by Kong; the split between a gateway and `edge-auth`, the token model, and stripping untrusted headers at the edge all stand).

## Context

Requests from outside need one way in ([API gateway](https://microservices.io/patterns/apigateway.html)). The edge has two jobs:

- **Gateway work:** TLS, routing to services, rate limits and proxying.
- **Identity work:** checking who is calling and issuing the short-lived internal token. This belongs to the platform's own `edge-auth` service whichever gateway is used (ADR 0012).

The gateway must run as a plain container on Docker Compose (ADR 0003).

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| **Kong, open-source edition** | A complete gateway: routing, rate limits, health checks, plugins. Runs as one container from a declarative file, with no database. Apache-2.0 | A second system to configure, with plugins in Lua. Its configuration must be generated from the declarations. See the two facts under Consequences |
| A Fastify edge service on the chassis, behind a plain reverse proxy for TLS | Nothing new to learn. `@fastify/http-proxy` and `@fastify/rate-limit` do the gateway work, and the chassis already checks tokens | The platform's own code proxies every request. No plugin catalogue |
| Envoy with a hand-written configuration | Closest to the chassis record. A built-in external authorization filter | Envoy's configuration is hard to write by hand without the Kubernetes controller |

## Decision

**Kong is the API gateway.** It does the gateway work. The identity work stays with `edge-auth`, which Kong calls for each request (ADR 0012).

### Rules

| ID | Rule |
|---|---|
| R-06.1 | Kong is the only container that accepts requests from outside the host |
| R-06.2 | Kong runs without a database, from one declarative file, assembled at release from the services' declarations and the gateway's own hand-written part (ADR 0028, R-28.1 and R-28.2). It has a route only for routes a service declares open to outside callers (ADR 0015, R-15.2). Its admin interface is switched off |
| R-06.3 | Kong forwards to a service only the request headers on a short allowlist, and the internal token from `edge-auth` as `authorization`. Everything else a caller sends, including cookies, identity-like headers and trace headers, is dropped. There are two exceptions: `edge-auth`'s own sign-in routes, which receive the cookies `edge-auth` set (ADR 0027, R-27.9), and Keycloak's pages on their own host name, which the gateway passes through whole (R-06.11). A request with more headers than Kong will list is refused |
| R-06.4 | Kong passes a request on only when `edge-auth` answers 200 with a token. A refusal of 401 or 403 is passed back as it is. No answer, or any other answer, is 503. A route declared public only reads, taking `GET` and `HEAD` and no other method, `edge-auth`'s own sign-in routes apart, since the check against forged requests is made in the call it skips (ADR 0027, R-27.3). It skips the call and nothing else: the allowlist of R-06.3 applies there as on any route, so no cookie reaches a public route's service or the front end's web server. A refusal Kong makes itself has the platform's error shape (ADR 0023, R-23.3) |
| R-06.5 | The Lua that calls `edge-auth` is one small global plugin, with a part for the request and a part for the response's headers (R-06.10), owned by the platform and tested. It takes the audience from the matched service, and passes `edge-auth` the caller's cookie, the request's method, path and origin, the correlation id it has just made (R-06.6), and the header ADR 0027 requires. It never caches an answer. No other custom Lua runs in Kong, and the sandbox allows it `resty.http` and nothing else |
| R-06.6 | Kong starts the trace and mints the correlation id for a request from outside. The trace goes on as a `traceparent` header of Kong's own making (ADR 0016, R-16.4). The correlation id is passed to `edge-auth`, which places it in the internal token (ADRs 0012 and 0017). Kong returns the correlation id as a header on every response, its own refusals included, so a person's report of a failure carries the id that finds it (S-13) |
| R-06.7 | Rate limits and request size limits are set at Kong, per route group. Uploads are streamed, not buffered (ADR 0026) |
| R-06.8 | Kong checks each service's `/readyz` and answers 503 for a service that is not ready (ADR 0003, R-03.6). It finds a replaced container by itself, without a restart of the gateway, within 45 seconds. Its four settings for how long a name is kept, a missing name remembered, an error remembered and an old answer reused are each set to a few seconds |
| R-06.9 | The pinned Kong version belongs to a line that still receives fixes |
| R-06.10 | Only `edge-auth`'s sign-in routes may set a cookie on the platform's origin, and a service's response is data, never a page. Kong therefore removes `Set-Cookie`, any header that lets another origin read the response (`Access-Control-*`) or lets the browser keep it (it sets `Cache-Control: no-store`), and any content security policy or type-guessing header a service sent, from every other service's response, and puts its own in their place: no type guessing, and a policy that lets nothing run. A response whose type a page could load as script, style or WebAssembly is sent on as plain bytes, because the shell's own policy trusts its origin for those (ADR 0024, R-24.8); that is done in the header phase of the gateway's one script (R-06.5), since the header plugin cannot act on a response's type. The front end's own server (ADR 0024, R-24.8) and Keycloak's pages set their own headers |
| R-06.11 | Keycloak's sign-in pages are served on a host name of their own, by routes that skip the call to `edge-auth` and pass Keycloak's own cookies through. Only the paths a sign-in needs, in the platform's own realm, are routed: the authorization endpoint, the sign-in and required-action steps, their static files, and in a deployment the path the organisation's directory sends the browser back to and the step that follows a first sign-in through it (ADR 0014, R-14.6). Keycloak's admin paths, the realm that holds its own administrators, registration, the account console and the token endpoint have no route, and neither does `edge-auth`'s endpoint for the gateway |

## Consequences

- **Positive:**
  - Routing, rate limits, health checks and TLS come from a mature product.
  - Tested, against a stand-in for `edge-auth`: Kong 3.9.4 used about 113 MiB with one worker. One global script called `edge-auth` with the caller's cookie, method and origin, passed on the internal token, dropped every header not on the allowlist, and answered 401, 403 and 503 correctly. With an active health check, a stopped service gave 503 while `edge-auth` was up. A service's response came back marked as data, with the cookie and the looser policy the service had sent taken out, and only the sign-in paths of the platform's realm had a route. Keycloak's pages were served on a host name of their own, and its admin paths had no route (`evidence/capacity-spike/results.md`). Minting the trace and the correlation id (R-06.6) is not built in the spike.
- **Negative:**
  - **The open-source edition has no plugin for calling an external authorization service.** The call to `edge-auth` is custom Lua in the `pre-function` plugin, with the Lua sandbox opened to `resty.http` ([Kong pre-function](https://developer.konghq.com/plugins/pre-function/)). This is permitted by configuration and is not a documented pattern. The platform's sign-in path runs through a script it owns.
  - **The open-source edition's version line stops at 3.9.** Patch releases still appear (3.9.5 on 19 Nov 2026), but no 3.10 or later exists as open source, while the paid edition is at 3.16 ([Kong releases](https://github.com/Kong/kong/releases)). The platform is choosing a gateway that receives fixes but no new features, with no stated end date.
  - One more product to learn, configure, upgrade and secure.
  - Every request makes an extra call to `edge-auth`.
  - A deploy of one service can be about half a minute of 503 for it, because Kong waits about that long before it asks again for a name that had no address for a moment, whatever its settings. Measured over three runs: a restarted service answered through the gateway after 1 to 2 s once every lifetime was set, and after more than 8 s before that; a replaced container at once in one run, after 31 s in another, and after 54 s in a third, where only the address lifetime was set (`evidence/capacity-spike/results.md`).

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-06.1 | R-06.3, R-06.4, R-06.5: a valid session gives 200 with the internal token upstream; an unknown or missing one gives 401; `edge-auth` stopped, or answering 500, gives 503 with the service up; the method, origin and fixed header reach `edge-auth`; no header off the allowlist reaches the service, the cookie included, even behind 99 others, and the same holds on a public route and on the front end's route; a request with more headers than Kong will list is refused | `evidence/capacity-spike/run-tests.sh` section 6 now, against a stand-in for `edge-auth`, for all but the last and for a public route and the front end's route, which the spike does not have; the same, with the last, against the real one on every pull request that touches the gateway or `edge-auth` | Block |
| FF-06.2 | R-06.2: regenerating Kong's file from the declarations gives the committed file, and `kong config parse` accepts it | Generator with `--check` (FF-28.1), on every pull request | Block |
| FF-06.3 | R-06.1, R-06.2: only Kong publishes a port beyond loopback, and `KONG_ADMIN_LISTEN` is off | `scripts/compose-policy.mjs` (FF-03.1) | Block |
| FF-06.4 | R-06.5: exactly one plugin that runs Lua in the Kong configuration, attached globally, and `untrusted_lua_sandbox_requires` equals `resty.http` | Script over the generated Kong file and the Compose files | Block |
| FF-06.5 | R-06.9: the pinned Kong version's line has had a release in the last 12 months | Scheduled monthly script against the project's list of releases | Warn |
| FF-06.6 | R-06.7, R-06.8: a request over a route's size limit is refused; a service failing `/readyz` gets no traffic; a service whose container is replaced answers through the gateway again within 45 seconds, with no restart of the gateway | Gateway test, on every release | Block the release |
| FF-06.7 | R-06.6, R-06.10, R-06.11: a trace id and a correlation id sent by a caller are replaced by the gateway's own, and the gateway's is on the response; a `Set-Cookie`, an `Access-Control-Allow-Origin` and a loose content security policy from a service do not reach the browser, and the gateway's own headers do; a service's response typed as script reaches the browser as plain bytes; a route a service did not declare open to outside callers answers 404; a sign-in through Keycloak's host name completes, and so does one handed on to a stand-in for the organisation's directory and back; Keycloak's admin paths, the realm that holds its own administrators, registration, the account console, the token endpoint, and `edge-auth`'s endpoint for the gateway, answer 404 from outside | Gateway test against real Keycloak, on every pull request that touches the gateway. The routes and the response headers are checked now by `evidence/capacity-spike/run-tests.sh`, section 6, the `Access-Control-*` and `Cache-Control` headers apart | Block |

### Open questions

- How TLS is terminated and certificates renewed on the host.
- The gateway's own log format. A refusal Kong makes itself carries the correlation id to the browser (R-06.6), but Kong's default access log does not hold it and does hold query strings (ADR 0017, R-17.4).

### Revisit when

- FF-06.5 warns: the 3.9 line has stopped receiving fixes. The Fastify edge service is the fallback, and only the edge changes.
- Keeping Kong's configuration in step with the declarations costs more than the gateway work it saves.
