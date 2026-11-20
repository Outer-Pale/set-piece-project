# ADR 0027 · The browser's session is held by edge-auth

## Status

- **Status:** Accepted, 20 Nov 2026. Raised by the review of this folder and ruled by the owner on 20 Nov 2026.
- **Level:** Architecture
- **Serves:** S-1, S-16 · **Within:** C-2, C-3
- **Reversal cost:** Medium. Only `edge-auth`, the gateway's script and the front end's sign-in code are involved. Services see the internal token either way.
- **Chassis records affected:** 0006 (it left the browser's session outside the chassis and suggested a server-side helper).

## Context

A person signs in through Keycloak (ADR 0014). Something then has to hold the tokens Keycloak issues, for a single-page application that runs in the browser (ADR 0024). The choice decides what `edge-auth` receives on each request, whether another service exists, and how a download link proves who is asking (ADR 0026).

### Options considered

| Option | What it means | Trade-off |
|---|---|---|
| The browser holds the tokens | The React application runs the sign-in flow and sends a bearer token with each call | Nothing extra to run. A script injected into the page can read the tokens. RFC 10017 lists this pattern last, as open to every attack it describes |
| A separate session service holds the tokens | A small service runs the flow and keeps the tokens; the browser holds a cookie | Tokens never reach the browser. One more service to build and run |
| **`edge-auth` holds the tokens** | `edge-auth` already sits on every request. It runs the flow, keeps the tokens, and resolves the cookie to the internal token in the same call | Tokens never reach the browser, and no new service. `edge-auth` now keeps state |

RFC 10017 strongly recommends keeping tokens on a server for business applications ([RFC 10017](https://www.rfc-editor.org/rfc/rfc10017.html)).

## Decision

**`edge-auth` runs the sign-in flow with Keycloak, keeps the tokens on the server, and gives the browser a session cookie only.** On each request the gateway passes the cookie to `edge-auth`, which resolves it to the internal token (ADR 0012).

### Rules

| ID | Rule |
|---|---|
| R-27.1 | The browser never holds an access token or a refresh token |
| R-27.2 | The session cookie is `Secure`, `HttpOnly` and `SameSite=Strict`, with path `/`, no `Domain`, and a `__Host-` name |
| R-27.3 | Every request from the browser that changes something carries a fixed custom header, and `edge-auth` refuses one without it or with a foreign `Origin`, with 403. The gateway passes `edge-auth` the request's method, path, origin and that header, and never answers this check from a cache. Signing out is such a request: a `POST`, which `edge-auth` checks itself, since its own sign-in routes skip the gateway's call |
| R-27.4 | The front end and the APIs are served from one origin, through the gateway, so the cookie is first-party and no cross-origin rules are needed. Keycloak's own pages are on a separate host name of the same site (ADR 0006, R-06.11) |
| R-27.5 | The gateway passes the session cookie to `edge-auth` only. No service ever receives it (ADR 0006, R-06.3) |
| R-27.6 | The session cookie is the only proof `edge-auth` accepts from outside in the first release. A bearer token for a client that is not a browser is not built until such a client exists |
| R-27.7 | Sessions are stored in `edge-auth`'s own database, with a stated idle limit and a stated absolute limit. The stored form of a session id cannot be used as one, and the Keycloak tokens kept with a session are stored encrypted under a key held as a secret file, so neither a copy of the database nor the replication role can use them. Signing out deletes the session and ends it at Keycloak. A password is the directory's business, or Keycloak's on a bench, so `edge-auth` does nothing when one changes; a person who is stopped loses their sessions as R-27.8 has it |
| R-27.8 | Keycloak's access tokens live at most five minutes, and `edge-auth` refreshes them. A person disabled in Keycloak is refused at the next refresh. A refresh that fails or gets no answer never stretches a session: once the token it holds has run out, the session's requests are refused until a refresh succeeds |
| R-27.9 | The sign-in flow uses a proof key, a state value and a nonce, and a session gets a new id when a person signs in. The state value is tied to the browser that began the sign-in, by a short-lived cookie of `edge-auth`'s own. It has the session cookie's attributes, so that no other page on the site can set it, but for one: it is `SameSite=Lax`, because a sign-in through the organisation's directory comes back from another site (ADR 0014, R-14.6), and a `Strict` cookie would not be sent with it. A sign-in begun in one browser therefore cannot be finished in another. Where the browser is sent after signing in or out is a path that resolves against the platform's own origin to that same origin, with no backslash or control character in it, kept with the state value, never an address taken from the request |

## Consequences

- **Positive:**
  - A script injected into the page has no token to steal.
  - No new service.
  - A plain download link works, because the browser sends the cookie with it.
- **Negative:**
  - `edge-auth` now has a database, a sign-in flow and session handling. It was a small token exchanger.
  - Cookies bring cross-site request forgery, which R-27.3 has to hold off on every changing route.
  - A disabled person keeps access for up to five minutes (R-27.8). Permissions are different: a revoke bites on the next request (ADR 0022).
  - `edge-auth` becomes the piece whose loss stops everyone, signed in or not. That is accepted (C-4).
  - Tests and scripts have to sign in as a browser does, until R-27.6 changes.
  - With `SameSite=Strict`, a person who follows a link from an email or another site arrives without the cookie, and the shell has to load once more from its own origin before they are signed in.
- **Implementation note.** `@fastify/oauth2` runs the authorization-code flow against an identity provider, and `@fastify/cookie` sets the cookie. Five minutes is Keycloak's default access-token lifetime.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-27.1 | R-27.1: after sign-in, no token is in local storage, session storage, a readable cookie or any response body the page receives | Browser test on the Compose stack, on every pull request to the front end or `edge-auth` | Block |
| FF-27.2 | R-27.2, R-27.4, R-27.9: the session cookie has every required attribute; the session id differs before and after sign-in; a sign-in reply with a wrong state value is refused, and so is a right one finished in another browser; a sign-in that passes through Keycloak's host name and back completes, and so does one that goes on to a stand-in directory on another site; a person arriving from another site ends signed in; a sign-in asked to return to another site, as an address, as `//host`, as `/\host` or in an encoded form, returns to the platform; a state cookie planted by another page on the site is not accepted | Browser test against real Keycloak | Block |
| FF-27.3 | R-27.3: through the gateway, a changing request with a valid cookie and no custom header, or with a foreign `Origin`, is refused; a request whose method is missing or unknown is treated as changing | Gateway test | Block |
| FF-27.4 | R-27.4, R-27.5, R-27.6: the upstream request never carries a `cookie` header, on a public route and the front end's route as on any other; a bearer token from outside is refused; the front end makes no request to another origin, the move to the sign-in host name, on to the organisation's directory, and back apart | Gateway test (FF-06.1) and browser test (FF-24.1) | Block |
| FF-27.5 | R-27.8: a person disabled in Keycloak is refused within five minutes, and so is everyone once Keycloak has been stopped for that long | Integration test against real Keycloak, nightly | Block the release |
| FF-27.6 | R-27.7: a session survives a restart of `edge-auth`, is refused after its limits, and neither a session id nor a Keycloak token read from the database can be used, nor a session id taken from an internal token and sent as the cookie | Integration test | Block |

### Open questions

- The idle and absolute session limits.
- Whether a notification in the shell is fetched by polling, which works under these rules, or pushed.

### Revisit when

- A client that is not a browser, such as a mobile application or another system, needs to call the platform. Build the bearer path then.
- Applications written by other people serve their own front ends from other origins.
