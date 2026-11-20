# ADR 0003 · Service topology

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet. Harry: services bounded by domain; one platform repo (Setpiece), later repos for applications.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: T-7 says database, not schema, per ADR 0010 10.3. No decision changed.
- **Amended:** 19 Nov 2026, by Harry's rulings on the independent review: I20, the Authorization row now matches ADR 0008.
- **Batch:** 1 (ground)
- **Reversal cost:** High for the boundaries, because data ownership and APIs are hard to merge or split later. Low to medium for the deployment grouping, provided this ADR's rules hold.

## Context

Harry has asked for a microservice architecture. The chassis must know what a "service" is before it can make one. The question isn't whether to use microservices as a slogan. It is:

- where the boundaries go
- how many deployable units there are
- what forces justify each split

Two published positions pull against each other:

- **Monolith first.** "Almost all the successful microservice stories have started with a monolith that got too big" ([Fowler, MonolithFirst](https://martinfowler.com/bliki/MonolithFirst.html)). DHH calls small teams that copy SOA "cargo culting" ([Majestic Monolith](https://signalvnoise.com/svn3/the-majestic-monolith/)). Shopify runs a modular monolith with "strictly enforced boundaries" ([Shopify](https://shopify.engineering/deconstructing-monolith-designing-software-maximizes-developer-productivity)).
- **Don't start with a monolith.** Monoliths become "extremely tightly coupled", so "refactoring in the large becomes much harder" ([Tilkov](https://martinfowler.com/articles/dont-start-monolith.html)). Shopify's Packwerk retrospective adds that static boundary checks miss implicit dependencies ([Packwerk](https://shopify.engineering/a-packwerk-retrospective)).

Richardson's frame settles it by **forces**. Forces that favour splitting ("dark energy") include team autonomy, independent deployment cadence, and "segregation by characteristics": different scaling, security or availability needs. Forces that resist splitting ("dark matter") include simple interactions, consistency, and minimising runtime coupling ([dark energy and dark matter](https://microservices.io/post/microservices/2021/11/30/dark-matter-dark-energy.html)).

### AUGUR-specific forces

| Force | Present? | Effect |
|---|---|---|
| Team autonomy and independent cadence | Weak: one builder with agents | Little pull to split |
| **Security boundary** | **Strong.** Apps are installable and may come from others; the platform holds identity, grants and audit | Apps MUST be separate deployables from the platform |
| Different scaling profiles | Some: model calls, search indexing and file storage differ from CRUD | Split these when their load is real |
| Different availability needs | The edge, identity and authorization sit on every request's path | Keep them small and separate from heavy work |
| Agent working set | **Strong.** Agents copy the pattern in front of them, and a small repo with one API is easier to change safely | Favours small, bounded codebases |
| Operational cost | One operator | Penalises every extra deployable |

### Options considered

#### A. Modular monolith for the platform, apps separate

- **Benefits:**
  - One deploy and one process for the platform.
  - Calls between modules are function calls.
  - Fewest moving parts.
- **Drawbacks:**
  - Boundaries are only as strong as the lint rules that guard them (the Packwerk lesson).
  - One process failure takes down identity, events and the rest together.
  - Agents work in one large codebase.
- **Industry standard:** the majority published view for small teams.

#### B. Fine-grained microservices: a service per capability

- **Benefits:**
  - Maximum isolation.
  - Each service is tiny.
- **Drawbacks:**
  - The costs of a distributed system land on every interaction.
  - Every service pays for its own ops, chassis upgrades and contracts.
  - Most splits wouldn't be justified by a force in the table above.
- **Industry standard:** widely cited as the failure mode for small teams.

#### C. Coarse-grained services, split only by named force

- Each deployable unit is a **service**: it owns its data, has one public API, its own repo, and is built on the chassis.
- There are few services. **Every split names the force that justifies it.**
- Apps are always separate services.
- **Benefits:**
  - Real process and data isolation where security needs it.
  - Small codebases for agents.
  - The count stays low because each split has to be argued for.
- **Drawbacks:**
  - Still a distributed system: network calls, eventual consistency, sagas (all covered by the collaboration standard).
  - Each service is another thing to operate and upgrade, which is why ADR 0004 matters.

#### D. Encore-style: one codebase, deploy either way

Infrastructure is declared in code, and calls between services are "wired up in-process locally and over the network in production" ([Encore](https://encore.dev/docs/ts)).

- **Benefits:** the topology can change without code changes.
- **Drawbacks:**
  - Ties the platform to one framework's runtime and code generation.
  - In-process mode hides network failure modes during development.
  - It doesn't help apps, which must be separate anyway.


#### E. Services bounded by domain, platform in one repo, apps in their own repos (chosen)

This is C with two changes from Harry: the boundary is a **domain** (a bounded context), and the **repo layout** follows ownership rather than one repo per service.

- **Benefits:**
  - Domain boundaries are the ones least likely to move, because they follow the business language, not technical layers ([Fowler, BoundedContext](https://martinfowler.com/bliki/BoundedContext.html); [Richardson, decompose by subdomain](https://microservices.io/patterns/decomposition/decompose-by-subdomain.html)).
  - One platform repo lets one change land atomically across platform services and their contracts. With one builder, that is most changes.
  - Apps still get their own repos, which matches the security boundary and lets others build apps.
- **Drawbacks:**
  - In one repo, a boundary holds only if tooling enforces it. Shopify found static checks miss implicit dependencies. The stronger test is whether a module boots and runs its tests in isolation ([Packwerk](https://shopify.engineering/a-packwerk-retrospective), as summarised in the research brief).
  - A monorepo needs workspace tooling and CI that builds only what changed.
  - Platform services can drift towards a distributed monolith if they all release together.
- **Industry standard:** a common pattern. A platform monorepo with independently deployable services plus separate repos for extensions mirrors how hosted-app platforms separate their core from third-party apps (Forge, Shopify).

## Decision

**Option E.** AUGUR is a set of **services, each bounded by one domain**.

- The platform's services live in **one repo, Setpiece** (the main platform app), as they do today.
- Applications live in **their own repos** as they arrive.
- Every service, in either kind of repo, is built on the chassis and deploys independently.

### Starting domains (examples, not locked)

This ADR doesn't fix the list. The domains below show the intended grain. Each one is confirmed in its own design when it is built.

| Domain | Kind | Why it is its own service |
|---|---|---|
| Gateway (edge) | Platform | On every request's path. Token verification and routing. Availability force |
| Identity | Platform | People, organisations, tenants and sign-in. Security boundary |
| Authorization | Platform | OpenFGA run as platform infrastructure for checks, a permissions service that is the only writer (ADR 0008, as changed on 18 Nov), and the base model module in Setpiece. Every service uses both through the chassis |
| Resources (files and objects) | Platform | Storage and the resource model. Different scaling profile |
| Knowledge graph, and similar large domains | Application | A large domain with its own data and load. Its own repo |

### Rules

| Rule | Detail |
|---|---|
| T-1 | A service MUST own its data privately (collaboration standard, DB-1 and DB-2) and expose one versioned API plus its published events |
| T-2 | **A service is one domain.** A new service MUST name its domain and the language it owns. Splitting *within* a domain MUST also name a force: security boundary, scaling profile, availability need or failure isolation |
| T-3 | Applications MUST run as separate services from the platform and from each other, and live in their own repos |
| T-4 | Services MUST NOT share code beyond the chassis and published contract packages. No shared domain library ([Richardson, minimise design-time coupling](https://microservices.io/post/architecture/2023/03/26/dark-energy-dark-matter-force-descriptions.html)). **This holds inside Setpiece too** |
| T-5 | **Repo layout.** Setpiece holds the platform services plus their contract packages. Each application has its own repo. The chassis lives in `augur-chassis` |
| T-6 | A synchronous call chain on a request path SHOULD be at most one hop deep (edge, then service, then at most one more). Deeper needs go through events or composition |
| T-7 | **Boundaries inside Setpiece are enforced, not trusted.** No service imports another's source; only its published contract package is allowed. Each service has its own database and DB roles (ADR 0010, 10.3), builds, tests and boots alone in CI, and has its own version and deploy. Enforced by dependency-cruiser or ESLint boundary rules (ADR 18) |
| T-8 | Platform services MAY release together in a platform release, but MUST each stay deployable alone. A change that forces two services to deploy at the same moment breaks T-1 or T-4 |

**Why one platform repo:** one builder changes platform services together most of the time. Atomic commits across a service and its contract package are worth more than repo-level isolation. T-7 recovers the isolation.

**Why separate repos for applications:** apps sit across a security boundary, may be built by others, and release on their own cadence. A separate repo makes "only the chassis and contracts are shared" physically true.

**Why not A (modular monolith):** the security boundary and the separate availability needs of the edge, identity and permissions are real forces, so those domains get separate processes.

**Why not D (Encore-style):** apps must be separate deployables regardless, and the platform shouldn't bind to one framework's runtime.

## Consequences

- **Positive:**
  - Boundaries follow domains, which are stable.
  - Platform changes are atomic in one repo.
  - Apps are isolated in theirs.
  - Agents work inside one service's folder with one API.
- **Negative:**
  - Distributed-systems costs from day one. This is why the outbox, inbox, timeouts and deadlines must be in the chassis.
  - Setpiece needs workspace tooling, affected-only CI and boundary checks (ADR 2, ADR 18).
  - Two repo shapes for the template to support (ADR 4).
- **For the chassis:** every concern a service needs to be a good citizen MUST be provided by the chassis: identity, tenancy, `can()`, data isolation, events, telemetry, health and resilience. Otherwise each service re-implements it.

### Revisit when

- Two platform services always change and deploy together. Merge them into one domain.
- A platform service's owner becomes someone other than Harry's agents. Consider giving it its own repo.
- Setpiece CI time or boundary violations become a recurring cost.
