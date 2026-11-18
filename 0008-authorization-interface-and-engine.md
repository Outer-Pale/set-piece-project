# ADR 0008 · Authorization interface and engine

- **Status:** Accepted, 17 Nov 2026. Revised to Harry's direction: **OpenFGA only, called directly by the chassis, with no permissions-service facade.**
- **Batch:** 2 (request path)
- **Chassis package:** `@augur-chassis/authz`
- **Reversal cost:**
  - **High for the `can()` interface**, because every call site uses it.
  - Medium for the engine. OpenFGA-specific code lives only in `@augur-chassis/authz` and the model files, so a later engine change is a chassis major plus a model rewrite. Callers don't change.

## Context and problem

The reference code checks permissions three ways at once:

- `roles.includes('admin')` in handlers
- app scopes cached from the registry
- OpenFGA behind an AuthZEN-shaped permissions service, rolled out in shadow mode

The research brief's rule is to make every service call one `can(principal, action, resource)`, with permissions named by action.

AUGUR's resources, floors and sharing are relationship-shaped. OpenFGA notes that RBAC "breaks down with hierarchy, sharing, or multi-tenancy" ([OpenFGA](https://openfga.dev/docs/authorization-concepts)). PER-451 already holds OpenFGA models of the kernel resources (`kernel-resources.fga`, with test questions in `kernel-resources.questions.fga.yaml`).

## Decision drivers

1. One interface for every check
2. Relationships and hierarchy (tenant, floor, resource, sharing) can be expressed
3. The "new enemy" problem is handled: a revoked user mustn't see content added after the revocation ([Zanzibar](https://www.usenix.org/conference/atc19/presentation/pang))
4. Fail closed
5. Low latency on the request path, with no extra hop
6. Self-hosted, permissive licence, maintained
7. As few platform services as possible

## Options considered (engine and topology)

| Option | Benefits | Drawbacks |
|---|---|---|
| A. Roles table in a service | Simplest | Breaks down with hierarchy and sharing, which AUGUR has on day one |
| B. OpenFGA behind an AuthZEN permissions service | Engine hidden behind a standard API ([AuthZEN 1.0](https://openid.net/specs/authorization-api-1_0-final.html), Final since Jan 2026) | An extra hop and an extra service on every request. Two places to change for every model change |
| **C. OpenFGA, called directly by the chassis** | One hop. No extra service. OpenFGA's own API (`Check`, `BatchCheck`, `ListObjects`, conditions) without translation. CNCF Incubating since Oct 2025 ([CNCF](https://www.cncf.io/blog/2025/11/11/openfga-becomes-a-cncf-incubating-project/)), Apache-2.0, v1.22. **Modular models** let each service own its types and `extend type` shared ones ([modular models](https://openfga.dev/docs/modeling/modular-models)) | Every service talks to OpenFGA, so the engine's API is AUGUR's API at one remove. **No consistency tokens**, only `MINIMIZE_LATENCY` or `HIGHER_CONSISTENCY` ([consistency](https://openfga.dev/docs/interacting/consistency)). The Node SDK is pre-1.0 (0.9.8). OpenFGA doesn't limit which client may write which tuples, so the chassis must |

SpiceDB, Cedar and OPA were considered and are not carried forward. The decision is OpenFGA only.

## Decision (proposed): C

### The interface services use

```ts
await ctx.can('edit', { type: 'folio_document', id });            // throws Forbidden (403 problem)
const ok = await ctx.allowed('view', { type: 'folio_document', id }); // boolean
const ids = await ctx.which('view', 'folio_document');               // ListObjects, for lists
```

`@augur-chassis/authz` turns these into OpenFGA calls: `user` is the caller, `relation` is the action and `object` is the resource. It adds the caller's tenant and floor as **contextual tuples** or **condition context**.

### Rules

| Rule | Detail |
|---|---|
| Z-1 | The subject is always `req.caller`, the verified one from ADR 6. Callers never pass a user. An acting app or service is modelled as its own OpenFGA user type, and checked as well where its declared scopes require it |
| Z-2 | Actions are OpenFGA relations on the service's own types. Every relation a service checks is declared in its `defineService` declarations. An undeclared relation fails startup |
| Z-3 | **Tenant isolation is in the model and in the chassis.** Every resource type relates to a `tenant`. The model grants nothing across tenants. Before calling OpenFGA, the chassis refuses any check where the resource's tenant (from the service's own row) differs from `req.caller.tenant`. Two layers, because the model is shared and an agent can get it wrong |
| Z-4 | No role, scope or group check in service code. Lint rule: no `.roles`, no `.includes('admin')`, no direct `@openfga/sdk` import outside the chassis (ADR 18) |
| Z-5 | **Fail closed.** If OpenFGA is unreachable or times out, the request fails with 503. It is never allowed |
| Z-6 | Decisions are memoised **within one request only**. No cross-request cache, because a cache is exactly where the new-enemy problem lives |
| Z-7 | Lists use `which()` (ListObjects) or `BatchCheck`, never N single checks |
| Z-8 | App OAuth scopes are a coarse gate at the edge (ADR 6). They never replace `can()` |

### Consistency (the new-enemy problem without zookies)

- Each relation declares its sensitivity in the service's `defineService` declarations.
- Checks on `sensitive` relations, and every check in the same request after the service has written tuples, use `HIGHER_CONSISTENCY`. Every other check uses `MINIMIZE_LATENCY`.
- This is weaker than Zanzibar's zookies. It is accepted, because OpenFGA is the chosen engine.

### Writing tuples

There is no permissions service, so the owners write their own relationships:

| Rule | Detail |
|---|---|
| W-1 | A service writes tuples **only for objects of its own types**, and only through the chassis |
| W-2 | Tuple writes go through the **transactional outbox** (ADR 12) in the same transaction as the domain change. The relay applies them to OpenFGA, ignoring duplicates on replay. They are never a dual write from the request handler (collaboration standard, EV-2) |
| W-3 | A reconcile job per service compares its rows against its tuples, repairing drift and reporting it |
| W-4 | OpenFGA authentication uses OIDC client credentials, one Keycloak client per service, so writes are attributable in OpenFGA's logs. W-1 is enforced by the chassis and by a conformance check that each service writes only its own types. OpenFGA itself has no per-client write scoping. Confirm whether its experimental access-control feature can close that gap |

### Models

| Rule | Detail |
|---|---|
| M-1 | Shared platform types (`tenant`, `floor`, `user`, `app`) live in the platform's base module in Setpiece |
| M-2 | Each service owns one module file for its types, and may `extend type` the shared ones. It ships in the service's repo and is referenced from its `defineService` declarations |
| M-3 | A deploy step (a Kubernetes Job in the platform release) composes `fga.mod` from the installed services' modules, writes the model, and publishes the resulting `authorization_model_id`. Services read that id from config and pin it. They never use "latest" |
| M-4 | Each module has `fga model test` questions in CI, as PER-451's `.questions.fga.yaml` files already do, and they include a cross-tenant denial |
| M-5 | One OpenFGA store per deployment for now, which matches silo tenancy (ADR 7). Revisit a store per tenant when tenants are pooled |

### Running OpenFGA

- OpenFGA runs on Postgres with at least two replicas. It is on every request's path.
- It gets its own database and role (ADR 10), not a service schema.

## Consequences

- **Positive:**
  - One hop per check.
  - One fewer platform service.
  - OpenFGA's full API is available, conditions and ListObjects included.
  - Models are tested in CI.
  - The chassis is the only place that knows OpenFGA.
- **Negative:**
  - Every service depends on OpenFGA's availability and on a pre-1.0 SDK. The chassis pins and wraps it.
  - Tuple ownership (W-1) is enforced by AUGUR's code, not by OpenFGA.
  - The new-enemy protection is the weaker form.
  - Model composition is a deploy-time job AUGUR has to run.
- **Changed from the reference code:** there is no permissions service and no AuthZEN layer. Handlers can't check roles. Tuples are fed by outbox, not by an identity projection.

## Confirm in the walking skeleton

- p95 of `can()` to OpenFGA within the cluster is under 10 ms.
- A revoke followed by a check on newly added content is denied with `HIGHER_CONSISTENCY`.
- OpenFGA down gives 503.
- A cross-tenant check is denied even when a tuple exists.
- A service that tries to write another service's type is refused by the chassis.
- A model change from a new app module composes and deploys without touching other services.

## Revisit when

- OpenFGA gains per-client write scoping. Move W-1 enforcement into OpenFGA.
- OpenFGA adds consistency tokens. Adopt them in the chassis.
- Tenants are pooled. Decide on a store per tenant.
