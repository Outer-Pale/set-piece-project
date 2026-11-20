# ADR 0024 · React and Vite for the front end

## Status

- **Status:** Accepted, 20 Nov 2026. R-24.5 and R-24.10 were added by review and ruled by the owner on 20 Nov 2026. How the browser signs in is ADR 0027.
- **Level:** Architecture
- **Serves:** S-1, S-13, S-16, S-18 · **Within:** C-1, C-2
- **Reversal cost:** High for React, because every screen is written in it. Low for Vite, which is the build tool.
- **Chassis records affected:** an addition. Chassis ADR 0006 leaves how the browser holds its session outside the chassis.

## Context

The product is one shell (the notification bar, a menu and a file browser) with each application showing its own screens inside it, and the surround never changing (S-16). No earlier record covers the front end.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| **React, built by Vite, as a single-page application** | The most widely used front-end library, with the largest pool of components and examples for agents to draw on. Output is static files any web server can serve. TypeScript throughout, so API contracts give typed clients | Routing, data fetching and state are further choices. First load is slower than server rendering, which matters little behind sign-in |
| A server-rendered framework, such as Next.js | Faster first load | A Node server in the request path for every page, and a second way to reach the platform's data beside the REST APIs |
| Another library, such as Vue or Svelte | Lighter | Smaller ecosystem and less material for agents |
| For an application's screens (R-24.5): load them at run time from the application | An application ships without a new build of the shell | Script from a second source on the one origin, and versions of shell and screens that can drift apart. Applications are not installed at run time in the first release (C-6). Set aside |
| For a platform service's own screens (R-24.10): the shell carries them all | One package fewer for each service, and no screens target in the platform's template | The shell changes with every service, and the platform's screens and an application's are built two ways. Set aside |

## Decision

- **The front end is written in React.**
- **Vite builds it** and runs it in development.
- **It is a single-page application:** the browser loads static files, then calls the platform's REST APIs (ADR 0023) through the gateway (ADR 0006).

### Rules

| ID | Rule |
|---|---|
| R-24.1 | The front end reaches the platform only through the gateway. It never calls a service, Keycloak's admin API, OpenFGA or Kafka directly |
| R-24.2 | API clients are generated from the services' committed OpenAPI documents. No hand-written request types |
| R-24.3 | The front end holds no permission logic. It may hide what a person cannot do, from answers the platform gives; the services still enforce (ADR 0022) |
| R-24.4 | The shell owns the surround, sign-in and navigation. An application supplies its own screens and may not change the surround. Its screens are built against the shell's package for screens, which holds the shell's interface and the components applications take their look from, and is published from the platform repository (ADR 0002, R-02.6) |
| R-24.5 | **An application's screens are built into the one front end at release.** Each application publishes its screens as a package, and the shell is built with the packages the release lists (ADR 0028, R-28.1). Nothing is loaded from an application at run time |
| R-24.6 | The front end holds no token. It relies on the session cookie, and sends the fixed header on every changing request, as ADR 0027 has it |
| R-24.7 | The built front end is static files, served by a small web server container behind the gateway. It is counted in the host's memory budget (ADR 0003) |
| R-24.8 | The front end is served with a content security policy that allows scripts from its own origin only, with no inline script, no `eval` and no `data:` or `blob:` source, allows no plug-in content and no change of base address, and forbids being framed |
| R-24.9 | When a call fails, the shell shows the correlation id that came back with it (ADR 0006, R-06.6), so a person's report of a failure carries the id that finds it (S-13) |
| R-24.10 | **A platform service's screens are a package too.** The screens that administer people, floors, roles and projects belong to the platform service that owns what they show. Each is a package in the platform repository, built against the shell's package for screens and built into the front end like an application's (R-24.5). The shell carries the file browser, which the product makes part of the surround, and no other screen of a service's. The service template therefore has one screens target, for platform services and applications alike |

## Consequences

- **Positive:**
  - Static files, served by anything.
  - One language across services and front end.
- **Negative:**
  - React leaves routing, data fetching and state to other libraries.
  - R-24.5 means a new application screen needs a platform release. That matches the first release, where nothing is installed at run time (C-6), and is the first thing to change when that does.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-24.1 | R-24.1: every network call in the built front end goes to the gateway's origin. Moving the whole page to the sign-in host name, on to the organisation's directory in a deployment, and back is the one exception (ADR 0006, R-06.11) | Lint rule on request code, plus a browser test that fails on a request to any other origin. On every pull request | Block |
| FF-24.2 | R-24.2: regenerating the API clients from the committed OpenAPI documents gives the committed clients | Generator with `--check`, on every pull request | Block |
| FF-24.3 | S-1: the first journey runs end to end in a browser against the Compose stack, including with every service of the library application stopped | Playwright test, on every release | Block the release |
| FF-24.4 | R-24.4, R-24.9, S-16: moving between the library application and the shell's file browser leaves the surround's elements and the session in place; a call made to fail shows its correlation id | Playwright test, on every release | Block the release |
| FF-24.5 | R-24.4, R-24.5, R-24.6, R-24.7, R-24.8, R-24.10: a platform service's screens are a package built in like an application's, and the shell holds no screen of a service's but the file browser; an application's screens import the shell only through its package for screens; the built front end loads no script from another origin or from a service, holds no token in storage, is served by its own container, and carries the content security policy | Browser test (FF-27.1), a lint rule on screens packages and a scan of the built files, on every pull request | Block |
| FF-24.6 | R-24.3: a change that makes the front end decide what a person may do, instead of asking the platform, is turned back | Review checklist: a tool cannot tell this from ordinary display logic | Review |

### Open questions

- How a notification reaches the shell's notification bar. Polling works under ADR 0027; pushing needs more.
- Routing, data fetching, state, a component library and how the front end is tested.

### Revisit when

- Applications written by other people must add screens without a platform release.
- Pages must be found by search engines or load faster on first visit.
