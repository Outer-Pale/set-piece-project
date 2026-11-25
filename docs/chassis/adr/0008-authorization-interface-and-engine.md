# ADR 0008 · Authorization interface and engine

> **Superseded by** master ADRs 0015 and 0022, in part. Recorded 25 Nov 2026, in E01 build step 0.
>
> - **No longer stands:** "registered declarations": master ADR 0015 withdrew the service registry.
> - **Replaced by:** the generated declarations files (master ADR 0015). Master ADR 0022 governs authorization.
> - **Still stands:** OpenFGA, `can()` called straight from the service, the permissions service as the only writer, and fail closed. Ruling R-8 (interim): services hold the OpenFGA key, and lint forbids writes outside `permissions`. Ruling R-12: one refusal audit record per minute. Ruling R-16: the store-first, converge write path goes to OUT-5 as its starting design.
> - **Read with:** the E01 design checkpoint, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, sections 1.2, 1.3 (R-8, R-12, R-16) and 4.5b. Where this record and the checkpoint differ, the checkpoint wins.

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet. Revised to Harry's direction: **OpenFGA only, called directly by the chassis for checks.** Writes go through a permissions service (see the amendments below).
- **Flagged for rework:** 20 Nov 2026. Master ADR 0015 (`docs/adr/`) withdrew the service registry. Where this record says "registered declarations", it means the generated declarations files. Not yet reworded.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: "Running OpenFGA" no longer contrasts with a schema per service; package names are `@outer-pale/chassis-*` (they were `@augur-chassis/*`), per ADR 0019 19.1; "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Amended:** 18 Nov 2026, **decision changed** by Harry's ruling (B1): a platform **permissions service is the only writer** to OpenFGA, following the Zanzibar model. Services still check OpenFGA directly. This reverses "no permissions-service facade" for writes only. "Writing tuples" is rewritten; rules W-2, W-4, W-5 and W-6 there are proposed, not ruled. The design is to be stressed and interrogated in Linear issue OUT-5 before anything is built on it.
- **Amended:** 19 Nov 2026, to follow ADR 0025 (accepted in drafting, 19 Nov): rule Z-9 added, so a refused check is audited.
- **Amended:** 19 Nov 2026, by Harry's rulings on the second design review: R1, the chassis never makes a network call while a database transaction is open, so a revoke is called before the transaction opens; R7, refusal audit events are bounded. That a late grant can undo a revoke (finding I1) is not solved by this and stays with issue OUT-5.
- **Amended:** 19 Nov 2026, by Harry's rulings on the independent review: I1, I6 and I14, permission writes are decided as one design: every write carries a version, a grant is a direct call after the commit with the outbox as fallback, and the permissions service publishes an event for every write; I8, a view may check relations on another service's types; I16, a refusal in a message handler is final. Still to be stressed in issue OUT-5.
- **Batch:** 2 (request path)
- **Chassis package:** `@outer-pale/chassis-authz`
- **Reversal cost:**
  - **High for the `can()` interface**, because every call site uses it.
  - Medium for the engine. OpenFGA-specific code lives only in `@outer-pale/chassis-authz` and the model files, so a later engine change is a chassis major plus a model rewrite. Callers don't change.

## Context

The reference code checks permissions three ways at once:

- `roles.includes('admin')` in handlers
- app scopes cached from the registry
- OpenFGA behind an AuthZEN-shaped permissions service, rolled out in shadow mode

The research brief's rule is to make every service call one `can(principal, action, resource)`, with permissions named by action.

AUGUR's resources, floors and sharing are relationship-shaped. OpenFGA notes that RBAC "breaks down with hierarchy, sharing, or multi-tenancy" ([OpenFGA](https://openfga.dev/docs/authorization-concepts)). PER-451 already holds OpenFGA models of the kernel resources (`kernel-resources.fga`, with test questions in `kernel-resources.questions.fga.yaml`).

### Decision drivers

1. One interface for every check
2. Relationships and hierarchy (tenant, floor, resource, sharing) can be expressed
3. The "new enemy" problem is handled: a revoked user mustn't see content added after the revocation ([Zanzibar](https://www.usenix.org/conference/atc19/presentation/pang))
4. Fail closed
5. Low latency on the request path, with no extra hop
6. Self-hosted, permissive licence, maintained
7. As few platform services as possible

### Options considered (engine and topology)

| Option | Benefits | Drawbacks |
|---|---|---|
| A. Roles table in a service | Simplest | Breaks down with hierarchy and sharing, which AUGUR has on day one |
| B. OpenFGA behind an AuthZEN permissions service | Engine hidden behind a standard API ([AuthZEN 1.0](https://openid.net/specs/authorization-api-1_0-final.html), Final since Jan 2026) | An extra hop and an extra service on every request. Two places to change for every model change |
| **C. OpenFGA, called directly by the chassis** | One hop. No extra service. OpenFGA's own API (`Check`, `BatchCheck`, `ListObjects`, conditions) without translation. CNCF Incubating since Oct 2025 ([CNCF](https://www.cncf.io/blog/2025/11/11/openfga-becomes-a-cncf-incubating-project/)), Apache-2.0, v1.22. **Modular models** let each service own its types and `extend type` shared ones ([modular models](https://openfga.dev/docs/modeling/modular-models)) | Every service talks to OpenFGA, so the engine's API is AUGUR's API at one remove. **No consistency tokens**, only `MINIMIZE_LATENCY` or `HIGHER_CONSISTENCY` ([consistency](https://openfga.dev/docs/interacting/consistency)). The Node SDK is pre-1.0 (0.9.8). OpenFGA doesn't limit which client may write which tuples, so the chassis must |
| **D. C for checks, plus a platform permissions service that is the only writer** (added 18 Nov) | Checks keep one hop. One owner for the authorization store, as the collaboration standard's §7.1 asks. No service holds a credential that can write any tuple. Matches Zanzibar, where clients write their own relationships through one central service that scopes them | One more platform service, on the path of every permission change. A domain change and its permission change are no longer one transaction |

SpiceDB, Cedar and OPA were considered and are not carried forward. The decision is OpenFGA only.

## Decision

### Decision: C for checks, D for writes

Decided 17 Nov: C. Changed 18 Nov (Harry, B1): checks stay as C, and writes follow D.

#### The interface services use

```ts
await ctx.can('edit', { type: 'folio_document', id });            // throws Forbidden (403 problem)
const ok = await ctx.allowed('view', { type: 'folio_document', id }); // boolean
const ids = await ctx.which('view', 'folio_document');               // ListObjects, for lists
```

`@outer-pale/chassis-authz` turns these into OpenFGA calls: `user` is the caller, `relation` is the action and `object` is the resource. It adds the caller's tenant and floor as **contextual tuples** or **condition context**.

#### Rules

| Rule | Detail |
|---|---|
| Z-1 | The subject is always `req.caller`, the verified one from ADR 6. Callers never pass a user. An acting app or service is modelled as its own OpenFGA user type, and checked as well where its declared scopes require it |
| Z-2 | Actions are OpenFGA relations on the service's own types. Every relation a service checks is declared in its `defineService` declarations. An undeclared relation fails startup **Exception (ruled 19 Nov, I8):** a service that owns a view may check, but never write, relations on the owning service's types, for the views it declares (ADR 0023, Q-6) |
| Z-3 | **Tenant isolation is in the model and in the chassis.** Every resource type relates to a `tenant`. The model grants nothing across tenants. Before calling OpenFGA, the chassis refuses any check where the resource's tenant (from the service's own row) differs from `req.caller.tenant`. Two layers, because the model is shared and an agent can get it wrong |
| Z-4 | No role, scope or group check in service code. Lint rule: no `.roles`, no `.includes('admin')`, no direct `@openfga/sdk` import outside the chassis (ADR 18) |
| Z-5 | **Fail closed.** If OpenFGA is unreachable or times out, the request fails with 503. It is never allowed |
| Z-6 | Decisions are memoised **within one request only**. No cross-request cache, because a cache is exactly where the new-enemy problem lives |
| Z-7 | Lists use `which()` (ListObjects) or `BatchCheck`, never N single checks |
| Z-8 | App OAuth scopes are a coarse gate at the edge (ADR 6). They never replace `can()` |
| Z-9 | A refused check is recorded as an audit event by the chassis, in its own short transaction, at most once per actor, action and object per minute (ADR 0025, N-1) |

#### Consistency (the new-enemy problem without zookies)

- Each relation declares its sensitivity in the service's `defineService` declarations.
- Checks on `sensitive` relations, and every check in the same request after the service has asked for a tuple change, use `HIGHER_CONSISTENCY`. Every other check uses `MINIMIZE_LATENCY`.
- This is weaker than Zanzibar's zookies. It is accepted, because OpenFGA is the chosen engine.

#### Writing tuples

**Decided (Harry, 18 Nov 2026):** a platform service, `permissions`, is the only writer to OpenFGA. Services ask it to write relationships for their own object types. A service or app that needs its own permission logic keeps that logic: it decides *when* to grant or revoke, and the permissions service decides whether the write is allowed.

The permissions service itself is a platform service, designed a level above the chassis. This record fixes only what the chassis does.

| Rule | Detail | State |
|---|---|---|
| W-1 | A service asks for tuple changes **only for objects of its own types**, and only through the chassis (`trx.grant` inside the transaction, `ctx.revoke` before it opens). It holds no credential that can write to OpenFGA | Ruled |
| W-2 | **A revoke** is a direct call to the permissions service, made **before the database transaction opens**. The chassis never makes a network call while a transaction is open (R1). If the call fails, the request fails. **A grant** is a direct call made straight **after the commit**, so a new resource is readable at once. If that call fails, the grant falls back to a command in the outbox, written in the same transaction as the change (ADR 12). Both carry an idempotency key and the version in W-7 | Ruled 19 Nov (R1, I1, I6) |
| W-3 | The permissions service refuses a tuple whose object type is not owned by the calling service, according to that service's registered declarations (ADR 0020, `authz`). The caller is identified by its service token (ADR 6) | Ruled |
| W-4 | The owning service checks, with `can()`, that the caller may change the permission before it asks for the change. The permissions service does not repeat that check | Proposed |
| W-5 | The permissions service owns reconciliation, because it owns the store. Each service offers, through the chassis, the tuples it expects for its own types. The permissions service compares, repairs drift and reports it | Proposed |
| W-6 | A service's access to OpenFGA is **read-only**: check, batch check and list. OpenFGA has no per-client write scoping, so this is enforced in front of OpenFGA, by network policy on the write endpoints or by OpenFGA's experimental access control. Which one is to be confirmed. If neither works, checks must also go through the permissions service | Proposed |
| W-7 | **Every grant and revoke carries the version of the aggregate change that caused it** (ADR 0023). The permissions service stores the last version applied for each relationship and drops a write that is older. A late or replayed grant therefore cannot undo a later revoke. A permission change must come from a change to an aggregate, so that it has a version | Ruled 19 Nov (I1) |
| W-8 | **The permissions service publishes an event for every grant and revoke it applies**, with the actor that caused it. Permission changes therefore enter the audit trail (ADR 0025) without code in any service | Ruled 19 Nov (I14) |
| W-9 | A permission refusal inside a message handler is a final, expected outcome (ADR 0021, 21.3). The message is dropped with an audit record. It is not parked and not reported as a failure | Ruled 19 Nov (I16) |

#### Models

| Rule | Detail |
|---|---|
| M-1 | Shared platform types (`tenant`, `floor`, `user`, `app`) live in the platform's base module in Setpiece |
| M-2 | Each service owns one module file for its types, and may `extend type` the shared ones. It ships in the service's repo and is referenced from its `defineService` declarations |
| M-3 | A deploy step (a Kubernetes Job in the platform release) composes `fga.mod` from the installed services' modules, writes the model, and publishes the resulting `authorization_model_id`. Services read that id from config and pin it. They never use "latest" |
| M-4 | Each module has `fga model test` questions in CI, as PER-451's `.questions.fga.yaml` files already do, and they include a cross-tenant denial |
| M-5 | One OpenFGA store per deployment for now, which matches silo tenancy (ADR 7). Revisit a store per tenant when tenants are pooled |

#### Running OpenFGA

- OpenFGA runs on Postgres with at least two replicas. It is on every request's path.
- It gets its own database and role (ADR 10), as every service does.
- The permissions service runs at least two replicas. It is on the path of every permission change, not of every request.

## Consequences

- **Positive:**
  - One hop per check.
  - OpenFGA's full API is available, conditions and ListObjects included.
  - Models are tested in CI.
  - In a service, the chassis is the only place that knows OpenFGA.
  - One owner for the authorization store, and no service holds a credential that can write any tuple.
- **Negative:**
  - Every service depends on OpenFGA's availability and on a pre-1.0 SDK. The chassis pins and wraps it.
  - One more platform service to build, run and secure.
  - A domain change and its permission change are not one transaction. A revoke that succeeds before a failed commit leaves less access than the data says, which is the safe direction; reconciliation repairs it.
  - Read-only access to OpenFGA (W-6) is not something OpenFGA gives by itself.
  - The new-enemy protection is the weaker form.
  - Model composition is a deploy-time job AUGUR has to run.
- **Changed from the reference code:** there is no AuthZEN layer, and the permissions service does not sit on checks. Handlers can't check roles. Tuples are written by the permissions service at the owning service's request, not by an identity projection.
- **Changes to other records, made on 19 Nov 2026:** ADR 0012 no longer has an `fga-tuple` outbox kind; a grant is a command (O-1, O-5), and its skeleton check is on the grant command. Finding X1 and question Q1 are answered by this change.

### Confirm in the walking skeleton

- p95 of `can()` to OpenFGA within the cluster is under 10 ms.
- A revoke followed by a check on newly added content is denied with `HIGHER_CONSISTENCY`.
- OpenFGA down gives 503.
- A cross-tenant check is denied even when a tuple exists.
- A service that asks the permissions service to write another service's type is refused.
- A service's own OpenFGA credential cannot write a tuple.
- A revoke that the permissions service refuses fails the request.
- A model change from a new app module composes and deploys without touching other services.

### Revisit when

- OpenFGA gains per-client write scoping. Reconsider whether services write their own types directly.
- Issue OUT-5 finds a flaw in the write path. Re-run this record.
- OpenFGA adds consistency tokens. Adopt them in the chassis.
- Tenants are pooled. Decide on a store per tenant.
