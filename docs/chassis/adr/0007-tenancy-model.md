# ADR 0007 · Tenancy model

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Batch:** 2 (request path)
- **Chassis packages:** `core` (the tenant in the request context, logs and traces), `db` (columns, RLS, keys), `events` (envelope)
- **Reversal cost:** **High.** Adding a tenant id later means backfilling every table and auditing every query (research brief, day-one rank 2). Choosing *how* tenants are deployed (silo or pool) stays cheap, as long as the id is everywhere.

## Context

AUGUR runs one organisation per deployment today. The reference code has no tenant id at all ("org:this"). Inside an organisation it has **floors**: personal, team and org workspaces, which act as scopes for access and data.

Published practice treats the single-tenant deployment as **the silo case of a multi-tenant design**:

- AWS: "each user that accesses your application must be connected with a tenant", bound as token claims so services "acquire and apply tenant context without requiring a roundtrip" ([AWS SaaS Lens](https://docs.aws.amazon.com/wellarchitected/latest/saas-lens/identity-and-access-management.html)).
- Azure: a codebase that serves both single-tenant and multi-tenant deployments "needs to be designed" for it, and teams should avoid "permanent product forks" ([Azure tenancy models](https://learn.microsoft.com/en-us/azure/architecture/guide/multitenant/considerations/tenancy-models)).
- AWS on isolation: authentication and roles give "security, but not isolation", and a user can be authorised "and still access the resources of another tenant" ([AWS tenant isolation](https://docs.aws.amazon.com/whitepapers/latest/saas-architecture-fundamentals/tenant-isolation.html)).

### Decision drivers

1. Moving from one tenant per deployment to many is a deployment change, not a code change
2. Isolation is enforced below the application, so an agent's missing `WHERE` clause can't leak data
3. The tenant is a verified fact that comes from the token, never a value the client chooses
4. Floors and tenants are kept apart: tenant is isolation, floor is access scope
5. As little per-query friction as possible

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| A. No tenant id: one deployment equals one organisation | Simplest now | The costliest retrofit there is. A multi-tenant offer would mean forking the product |
| **B. Tenant id everywhere, silo deployment first** | One codebase serves silo now and pool later. Isolation is testable from day one | Every tenant-owned table, key and message carries a field that has only one value today |
| C. Pooled multi-tenant from day one | One deployment serves many tenants | Noisy neighbours, per-tenant limits, billing and onboarding. None of it is needed yet |

**Industry standard:** B. AWS and Azure both describe silo, bridge and pool as deployment choices over one tenant-aware design.

## Decision

### Decision: B

#### What a tenant is

- **Tenant = a Keycloak Organization** (ADR 0006). The edge maps the verified `organization` claim to a `tenant` claim in the internal token. A user in two organisations picks one per session. The token never carries two tenants.
- **Tenant id:** an opaque, immutable string, generated when the tenant is created. Never a name or slug.
- **Floors sit inside a tenant.** A floor is an access scope, handled by `can()` (ADR 8). It is never an isolation boundary. The tenant is the isolation boundary.

#### Where the tenant id goes

| Place | Rule |
|---|---|
| Request context | `req.caller.tenant` comes from the verified token and nowhere else. No header or query parameter can set or override it |
| Tables | Every tenant-owned table has `tenant_id text not null`. It leads the primary key and every unique key, for example `(tenant_id, id)`. Platform-global tables are marked `-- augur:global` and are listed |
| Database enforcement | **Row-level security on every tenant-owned table**, with the policy `tenant_id = current_setting('augur.tenant_id')`. The chassis's `db.tx(ctx, fn)` runs `SET LOCAL augur.tenant_id` at the start of each transaction |
| Database roles | Services connect as a role that is **not the table owner** and has no `BYPASSRLS`, because owners and `BYPASSRLS` roles skip RLS ([AWS RLS](https://aws.amazon.com/blogs/database/multi-tenant-data-isolation-with-postgresql-row-level-security/)). Migrations run as the owner role. This joins ADR 10's role split |
| Cache keys | Prefixed `t:<tenant>:` through the chassis cache helper |
| Object keys | Prefixed `<tenant>/` through the resources service |
| Events | The CloudEvents extension attribute `tenantid`, set by the outbox from the transaction's tenant (ADR 12). This is the authoritative carrier on async paths |
| Logs, traces, metrics | The attribute `augur.tenant.id` on every span and log line, set by the chassis from the context. Metric labels only where cardinality allows |
| Outbound calls | Carried inside the minted internal token (ADR 6), never as a separate header |

#### The open gap from the research brief: tenant on async paths

The brief left this open, so this ADR decides it. **The tenant travels in the event envelope (`tenantid`), not in OpenTelemetry baggage.**

- Baggage is ambient, unsigned and propagates to any downstream service, third parties included. W3C trace context must never carry PII ([W3C](https://www.w3.org/TR/trace-context/)).
- The envelope is written inside the producer's transaction, from the verified context. Consumers set their own transaction's tenant from it.

#### Why RLS from day one, not later

- **Agents write the queries.** RLS turns a forgotten `WHERE tenant_id = …` from a data leak into an empty result. It is defence in depth under the application check.
- `SET LOCAL` is scoped to one transaction, which avoids the session-variable clash with transaction-pooling pgBouncer that AWS warns about.
- **Cost:** every query must run inside `db.tx`. The chassis makes that the only API it exposes.

## Consequences

- **Positive:**
  - Silo to pool becomes a deployment change.
  - Isolation is enforced by Postgres.
  - The tenant is always a signed fact.
  - The async-context gap is closed.
- **Negative:**
  - Every table and key carries a single-valued field for now.
  - RLS adds a small cost to each query, and some debugging friction, such as querying as the owner in psql.
  - Global tables need an explicit marker and review.

### Conformance checks (for ADR 18)

- Every table has `tenant_id` leading its keys and an enabled RLS policy, or is marked global.
- The service role isn't the owner and has no `BYPASSRLS`.
- A test with two tenants shows that a query without a `WHERE` clause returns only the current tenant's rows.
- An event's `tenantid` equals its producing transaction's tenant.

### Revisit when

- A second tenant needs to share a deployment. Decide pool or bridge per service.
- Regulatory needs call for a schema or database per tenant. Silo at the database level, with the same code.
