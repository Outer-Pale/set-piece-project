# ADR 0004 · Chassis, template and how upgrades reach services

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet. 4.4 notes the two repo shapes from ADR 0003.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: 4.2 says database, not schema, per ADR 0010 10.3; package names are `@outer-pale/chassis-*` (they were `@augur-chassis/*`), per ADR 0019 19.1; "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Amended:** 19 Nov 2026, to follow ADR 0023 (accepted in drafting, 19 Nov): the package list gains the aggregate helper in `chassis-db` and the optional `chassis-views` package.
- **Batch:** 1 (ground)
- **Reversal cost:** High. Once services are generated, the split between "in the library" and "copied into the repo" determines how every later fix reaches them.

## Context

ADR 0003 makes AUGUR a set of independently deployable services, kept in the Setpiece platform repo and in separate application repos. The two named failure modes are:

- **Template drift.** A template is "glorified copy and paste" and a "maintenance nightmare", because "services created at different points in time will diverge" ([Service Template](https://microservices.io/patterns/service-template.html)). The result is "snowflake services", where fixes don't flow down and improvements don't flow up ([Hodgson](https://blog.thepete.net/blog/2020/09/25/service-templates-service-chassis/)). Backstage templates have no update path for services already generated; their only follow-up feature is "Start Over" ([Backstage](https://backstage.io/docs/features/software-templates/)).
- **The bloated kit.** augur's `service-kit` grew to 34 `export *` statements, 2,041 lines of API report with 317 undocumented exports, and React, nodemailer and DBOS in every service (FD review, step 1 note).

A chassis is "a versioned library" covering cross-cutting concerns, upgraded by bumping a version ([Microservice Chassis](https://microservices.io/patterns/microservice-chassis.html)). .NET Aspire's `AddServiceDefaults` is the reference shape: one call wires telemetry, health, discovery and resilience ([Aspire](https://aspire.dev/get-started/csharp-service-defaults/)).

### Decision drivers

1. A fix in cross-cutting code reaches every service through a version bump, not by hand
2. Whatever is copied into a service repo is as small as possible, and can be updated too
3. The chassis's public surface is small, documented and checked for breaking changes
4. Services pull in only the parts they use
5. Agents meet the right pattern first (the "secure and observable by default" path)
6. No bespoke tooling where an existing tool does the job

## Decision

### Decisions and options

#### 4.1 What goes where

| Lives in the **chassis** (versioned packages) | Lives in the **template** (copied once, then updated) | Lives in the **service** (owned) |
|---|---|---|
| Bootstrap, config loading, the secret-file reader, telemetry, logging, health, drain, the request context, token verification, `can()` client, the DB pool and migration runner, outbox and inbox, the outbound client, problem responses, test helpers, the conformance suite | `package.json` (dependencies only), a one-line `tsconfig.json` that extends the shared config, an `eslint.config.ts` that imports the shared one, the Dockerfile or its `FROM` line, the deploy chart's values, the CI workflow that calls a reusable workflow, `src/main.ts` with a `defineService()` call, an example route and test | Domain code, routes, migrations, event schemas, saga handlers |

**Rule C-1:** if two services would hold the same non-domain code, it belongs in the chassis or in shared config, never in the template. The template holds only what *must* differ per service, or what tools need to find at a fixed path.

**Rule C-2:** the chassis is purely technical. No domain types. Shared contracts such as event schemas or API clients live in separate contract packages owned by the producing service ([Richardson force descriptions](https://microservices.io/post/architecture/2023/03/26/dark-energy-dark-matter-force-descriptions.html)).

#### 4.2 Chassis packaging

| Option | Benefits | Drawbacks |
|---|---|---|
| One package | Simple to depend on | Every service carries everything, which is augur's React-in-every-service problem |
| **Modular packages on one shared version** | Pull only what you use. One version number answers "which chassis is this service on?" | More `package.json` files to maintain. Needs a "fixed" group in changesets |
| Modular packages, each on its own version | Finest-grained releases | A compatibility matrix across packages, which one builder can't maintain |

**Decided: modular packages on one shared version** (changesets `fixed` group). The starting set is below. **Amended 17 Nov 2026 (ADR 19):** packages publish to GitHub Packages, under the Outer-Pale org, as `@outer-pale/chassis-<x>`. That is the name in `package.json` too, with no renaming.

- `@outer-pale/chassis-core`: `defineService`, config, secrets, telemetry, logging, health, lifecycle, request context, errors
- `@outer-pale/chassis-http`: the HTTP server preset, token verification, the problem handler, idempotency keys (ADRs 5, 6 and 9)
- `@outer-pale/chassis-db`: pool, transactions, the migration runner, database and role conventions (ADR 10), and the aggregate helper (ADR 23)
- `@outer-pale/chassis-events`: outbox, relay, inbox and envelope (ADRs 11 and 12), payload kinds and the snapshot route (ADR 23)
- `@outer-pale/chassis-views` (optional, added by a service that owns a view): the view helper (ADR 23)
- `@outer-pale/chassis-authz`: the `can()` client (ADR 8)
- `@outer-pale/chassis-testing`: test containers, fixtures, the token minter, and **the conformance suite**
- `@outer-pale/chassis-tsconfig` and `@outer-pale/chassis-eslint-config`: shared config (ADR 2)
- `create-augur-service`: the template, run through the tool chosen in 4.4

Each package declares a **public API checked with API Extractor**. An export not in the report fails CI, which is the fix for "317 undocumented". No `export *` is allowed in entry points.

#### 4.3 The service-facing API

Each service has one entry point, modelled on Aspire's service defaults. The defaults are secure, observable and fail closed:

```ts
// src/main.ts — the whole bootstrap a service owns
import { defineService } from '@outer-pale/chassis-core';
import { http } from '@outer-pale/chassis-http';
import { postgres } from '@outer-pale/chassis-db';
import { events } from '@outer-pale/chassis-events';
import { routes } from './routes.ts';
import { migrations } from './migrations/index.ts';

export default defineService({
  name: 'folio',
  config: { /* typed schema, ADR 14 */ },
  uses: [postgres({ migrations }), events({ publishes: [...], subscribes: [...] })],
  http: http({ routes }),
});
```

How it behaves:

- A missing required dependency or setting **stops startup**. It never logs a warning and carries on, which is the augur defect.
- No environment variable switches off verification.
- Anything a service can't express through `defineService` is a gap in the chassis, to be raised, not worked around.

#### 4.4 The template mechanism

| Option | How updates reach existing services | Benefits | Drawbacks |
|---|---|---|---|
| GitHub template repo or a one-off `create-*` generator | Not at all | Simplest | Drifts by construction (the Backstage "Start Over" problem) |
| **Copier** | `copier update` re-renders the template at a newer tag and three-way-merges it with the service's own changes, using `.copier-answers.yml` ([Copier CLI](https://copier.readthedocs.io/en/v9.3.0/reference/cli/)) | A real update path for copied files. Tagged template versions. Mature | A Python tool in a Node shop (run with `uvx copier`, no install needed). Merge conflicts on files the service edited |
| Projen | Files are generated from `.projenrc.ts` and regenerated on every run. Generated files are not edited by hand ([projen](https://github.com/projen/projen)) | Node-native. No drift in managed files | Owns `package.json` and config files outright, so it fights any other tool editing them, Renovate included. A whole-project framework to learn |
| Nx generators and migrations | `nx migrate` runs codemods | Strong codemod story | Built for monorepos. Heavy for single-package service repos |

**Decision: a thin template run with Copier.** Shared config sits in packages (C-1), so the template stays at around ten small files. Copier updates those files. Everything else updates through a dependency bump. Nothing bespoke gets built.

**Two targets, one template** (ADR 0003, T-5). A Copier question picks the shape:

- **`platform`** generates a service folder inside Setpiece, at `services/<name>/`, and a contract package at `contracts/<name>/`. It skips repo-level files (CI, Renovate, root config) because Setpiece owns those once. Copier keeps one `.copier-answers.yml` per generated folder, so each service updates on its own.
- **`app`** generates a whole application repo, including CI, Renovate and root config.

#### 4.5 Versioning and upgrade policy

| Rule | Detail |
|---|---|
| V-1 | Semver across the shared chassis version. Breaking public API, or a changed default behaviour, means a major |
| V-2 | Deprecate first: a deprecated export warns for at least one minor release before the next major removes it. The API Extractor report marks it `@deprecated` |
| V-3 | **Every major ships codemods** (`ts-morph`), run by `npx @outer-pale/chassis-upgrade <from> <to>`, plus an upgrade note. A Copier template tag goes with each chassis major |
| V-4 | Renovate groups all `@outer-pale/chassis-*` packages into one PR per repo. In Setpiece, that one PR covers every platform service, kept on one chassis version through a pnpm catalog. Minor and patch updates may automerge on green, conformance suite included. Majors wait for approval |
| V-5 | Support window: the current major and the one before it. The conformance suite fails a service more than one major behind |
| V-6 | Contract packages, such as event schemas and clients, are versioned separately from the chassis by their owners |

Release artefacts are signed and pinned the way augur-kit already does it. That is decided in ADR 19.

## Consequences

- **Positive:**
  - Fixes reach services by version bump and Renovate.
  - The template shrinks to about ten files, which Copier can update.
  - The public surface is checked.
  - Agents meet one bootstrap call.
- **Negative:**
  - Copier brings a Python tool into the workflow.
  - A small, strict `defineService` will sometimes feel limiting. That is deliberate.
  - Codemods have to be written for each major.
- **Follow-ups:**
  - Each later ADR names which chassis package carries its decision.
  - ADR 18 defines the conformance suite that `/testing` ships.

### Confirm in the walking skeleton

- Generate a service, then release chassis 0.2.0 with one change in a package and one in the template. `renovate` and `copier update` should bring the service to 0.2.0 with no manual edits.

### Revisit when

- Copier merges conflict on most updates. Move more files into packages, or try projen.
- `defineService` blocks a legitimate need twice. Widen the API, don't let services bypass it.
