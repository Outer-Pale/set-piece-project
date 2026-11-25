# ADR 0024 · React and Vite for the front end

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry. How the browser signs in and holds its session is open: see "Still open".
- **Reversal cost:** High for React, because every screen is written in it. Low for Vite, which is the build tool and can be swapped.

## Context

The platform needs a web front end. No earlier record covers it; the chassis records are about services.

## Decision

- **The front end is written in React.**
- **Vite builds it** and runs it in development.

This makes the front end a single-page application: the browser loads static files, then calls the platform's REST APIs (ADR 0023) through the gateway (ADR 0006).

## Consequences

- **Positive:**
  - React is the most widely used front-end library, with the largest pool of components, examples and skills.
  - Vite starts fast and rebuilds fast, and its output is plain static files that any web server can serve.
  - TypeScript throughout, as in the services, so the generated API contracts can give the front end typed clients.
- **Negative:**
  - A single-page application renders in the browser, so the first load is slower and search engines see less. That matters little for an application behind sign-in.
  - React leaves routing, data fetching and state to other libraries, each of which is a further choice.
- **Against the chassis records:** an addition. Nothing is reversed. One chassis record touches it: chassis ADR 0006 leaves how the browser holds tokens outside the chassis and suggests a small server-side helper.

### Fastify

| Package | What it does | Use here |
|---|---|---|
| `@fastify/static` (10.1.12, Nov 2026) | Serves static files from a Fastify server | **Optional.** The built files can be served by a small Fastify service, or by Kong or any web server. No need to decide yet |
| `@fastify/vite` (10.0.0, Jul 2026) | The official plugin that joins Vite to Fastify, mainly for rendering pages on the server | **Not needed** for a single-page application. It would matter only if pages were rendered on the server |
| `@fastify/oauth2` (8.3.2, Oct 2026) | Runs the browser sign-in flow against an identity provider | **Needed if** the session is held by a server-side helper. See below |

### Still open

**How the browser signs in and holds its session.** This should be decided before the first screen that needs sign-in. Two ways:

| Way | What it means | Trade-off |
|---|---|---|
| The browser holds the tokens | The React application runs the sign-in flow with Keycloak itself and sends the token with each call | Nothing extra to run. Tokens live in the browser, where a script injected into the page can read them |
| A server-side helper holds the tokens | A small Fastify service runs the sign-in flow and keeps the tokens. The browser gets only a cookie it cannot read | One more small service. Tokens never reach the browser. This is what current OAuth guidance for browser applications recommends, and what chassis ADR 0006 suggests |

Also open: routing, data fetching, state, a component library and how the front end is tested.

### Revisit when

- Pages need to be found by search engines or must load faster on first visit. Rendering on the server would then be worth its cost.
