# ADR 0021 · Identity for work without a request

## Status

- **Status:** Proposed, 18 Nov 2026. Written at Harry's request after the 18 Nov review (finding M2). Nothing here is decided. **On 19 Nov Harry ruled 21.1: every event carries an actor, set by the chassis.** On 19 Nov he also ruled 21.2: the context a piece of work receives. 21.3 and 21.4 are still proposed.
- **Amended:** 19 Nov 2026, by Harry's rulings on the second design review: R4, part 21.2 is decided: every piece of work carries a context with a kind, a tenant and an actor. A saga or job also stores the correlation id. 21.3 and 21.4 are still proposed.
- **Amended:** 19 Nov 2026, by Harry's rulings on the independent review: I9, a chassis helper runs a job once per tenant; I10, a reserved platform tenant holds data that belongs to the deployment; I16, a permission refusal in a handler is final; I4, the actor is carried in the CloudEvents auth context attributes; I20, a rule number corrected.
- **Batch:** 5 (cross-cutting, from the 18 Nov review)
- **Chassis package:** `@outer-pale/chassis-core` (the context), `@outer-pale/chassis-events`, `@outer-pale/chassis-db`, `@outer-pale/chassis-authz`
- **Reversal cost:** **High.** The envelope attribute is permanent once events are stored (ADR 0012), and every handler is written against the context it receives.

## Context

ADR 0006 gives every HTTP request a verified caller, and ADR 0008 Z-1 says the subject of a permission check "is always `req.caller`". Internal tokens live 60 seconds. Four kinds of work have no request and no caller:

- an event or command handler (ADR 0012, N-1)
- a saga step or background job (ADR 0013)
- the chassis's own loops: the outbox relay, the reconcile job (ADR 0008, W-5), pruning
- start-up tasks

The records leave three things open for them:

1. **Who is acting.** The event envelope carries the tenant (ADR 0007) but no person, so a consumer cannot tell who caused an event.
2. **What `can()` means there**, and whether a handler may call it at all.
3. **How the database is reached.** `db.tx(ctx, fn)` is the only way to query and sets the tenant from the context (ADR 0010, 10.7). The relay must read every tenant's outbox rows, and row-level security forbids that for the service role (ADR 0007; review finding X13).

### Decision drivers

1. A handler never runs with more authority than the request that caused it
2. A permission that is revoked stops applying to work still in flight
3. No token is stored in an event, a saga or a queue
4. Cross-tenant access is possible only in code the chassis owns
5. A handler author can see from the type what authority they have

## Decision

Nothing below is decided. Each numbered part gives the options and what is proposed.

### 21.1 Who is acting in a handler

| Option | Benefits | Drawbacks |
|---|---|---|
| A. The service only. A handler acts as its service and nothing records the person | Simplest. Nothing added to the envelope | No audit of who caused a change. A handler cannot apply the person's permissions |
| **B. The envelope carries the actor as an attribute, set by the outbox from the producing context** | Consumers know who caused the event. Filled by the chassis, never by the caller, like `tenantid` (ADR 0012, O-4). No secret is stored | One more permanent attribute. The actor is an identifier, not proof: a consumer trusts the producer for it |
| C. The event carries a token for the person | The consumer can verify it | A token in a replayable log. It would expire in 60 s, or need a long life, which ADR 0006 rules out |

**Decided (Harry, 19 Nov 2026): B.** The person is an opaque id, never a name or an email address (ADR 0025, U-2). The CloudEvents extension `actor` holds the subject (`sub`) and the client (`client_id`) of the producing context (21.2), or the producing service when there was no person. C is rejected by driver 3. **Encoding (ruled 19 Nov, I4):** the actor travels in the CloudEvents auth context attributes `authtype` and `authid`, as ADR 0012 12.1 sets out, not in a custom `actor` attribute.

### 21.2 The context a piece of work receives

**Decided (Harry, 19 Nov 2026):** one `ctx` type with a `kind`, so the type shows the authority. These four kind names are the only ones; other records use them:

| `ctx.kind` | Tenant from | Actor from | Typical work |
|---|---|---|---|
| `request` | The verified token (ADR 0006) | The verified token | HTTP handlers |
| `message` | The envelope's `tenantid` (ADR 0007) | The envelope's `actor` (21.1) | Event and command handlers |
| `job` | Stored with the saga or job when it was created | Stored with the saga or job | Saga steps, background jobs |
| `system` | The reserved platform tenant (21.4) | The service itself | The relay, reconcile, pruning, start-up |

A saga or job records the tenant, the actor and the correlation id (ADR 0015) of the context that created it, and its steps run with those.

### 21.3 Permission checks outside a request

| Option | Benefits | Drawbacks |
|---|---|---|
| A. No checks outside a request. The check happened when the request was accepted | Simple and fast | A permission revoked a second later still applies to work in flight (against driver 2) |
| **B. Each subscription and job declares whose authority it uses: `actsFor: 'actor'` or `actsFor: 'service'`** | `'actor'`: `ctx.can` checks the actor's permissions as they are *now*, so a revoke stops queued work. `'service'`: the handler maintains the service's own data (a projection, a counter) and makes no check. The choice is visible and reviewable | Authors must choose. A check on a stale actor may now fail, and the message then parks |
| C. Always check the actor | Uniform | Projections and other internal reactions have no meaningful actor permission to check |

**Proposed: B.** `actsFor` is part of the declarations (ADR 0020), and a subscription without it fails to register. ADR 0008 Z-1 would then read: the subject is the verified caller in a request, and the declared actor elsewhere; callers still never pass a user.

**Ruled 19 Nov (I16), within option B:** when a handler acts for the actor and the check is refused, that is a final, expected outcome. The message is dropped with an audit record. It is not parked, so later events for the same key are not held behind it, and it is not reported as a failure (ADR 0008, W-9).

### 21.4 Reaching the database with no tenant

| Option | Benefits | Drawbacks |
|---|---|---|
| A. Give the service role `BYPASSRLS` for chassis work | Simple | Removes the protection ADR 0007 exists to give |
| **B. A separate chassis-only call, `db.system(fn)`, limited to tables marked global** | Cross-tenant reads are possible only on the chassis's own tables. Service code cannot use it (lint, ADR 0018) | The chassis tables must be marked `-- augur:global` and reviewed. A second database entry point |
| C. Loop over tenants, running `db.tx` for each | No special case | The relay would poll once per tenant. It needs a list of tenants, which a service does not have |

**Proposed: B.** `augur_outbox`, `augur_inbox`, `augur_parked` and the idempotency table are marked global and have no row-level security; the tenant in each row is data, not a filter. This settles review finding X13. Tenant-owned tables stay unreachable from a `system` context.

**Ruled 19 Nov (I10): a reserved platform tenant.** Data that belongs to the deployment and to no tenant, such as the registry's own records, uses one reserved tenant value. The tenant stays required everywhere; it is never made optional.

**Ruled 19 Nov (I9): work across tenants.** The chassis gives a helper that runs a job once for each tenant, each run in its own `job` context. For now the list of tenants comes from the deployment's configuration, because there is one organisation per deployment (ADR 0007). Revisit when several tenants share a deployment. System work never reads tenant-owned tables directly.

## Consequences

- **Positive, if accepted:**
  - Every piece of work has a stated identity and tenant.
  - A revoke reaches queued work that acts for a person.
  - The chassis tables have a defined status under row-level security.
- **Negative:**
  - The envelope gains a permanent attribute that names a person. It is an identifier and must be treated as personal data in retention and logs (ADR 0015).
  - Authors must choose `actsFor` for each subscription.
  - A second database entry point exists, guarded only by lint and review.
- **Changes to other records, if accepted:** ADR 0008 Z-1; ADR 0012 12.1 (the `actor` attribute) and O-4; ADR 0007 (the list of global tables); ADR 0010 10.7 (`db.system`); ADR 0013 (sagas store tenant and actor).

### Confirm in the walking skeleton

- An event's `actor` equals the caller of the request that produced it.
- With `actsFor: 'actor'`, revoking the actor's permission before the handler runs makes the handler's `can()` fail.
- Service code that calls `db.system` fails lint.
- From a `system` context, a query on a tenant-owned table returns nothing or errors.

### Revisit when

- A regulator or customer requires proof, not attribution, of who caused an asynchronous change. Reconsider a signed actor assertion.
- Tenants are pooled (ADR 0007). Re-check that global chassis tables leak nothing between tenants through operator tooling.
