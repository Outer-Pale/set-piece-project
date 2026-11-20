# ADR 0021 · Tenancy

## Status

- **Status:** Accepted, 20 Nov 2026
- **Level:** Architecture
- **Serves:** S-5 · **Within:** C-5
- **Reversal cost:** High. Adding a tenant id later means changing every table, every query and every event.
- **Chassis records affected:** none. It is chassis ADR 0007 with the rulings of 18 and 19 Nov 2026.

## Context

The platform serves organisations whose data must never mix. The first release runs one organisation per deployment (C-5), which would allow leaving tenancy out. Adding it afterwards touches every table, query and event, so the choice is between paying a small cost everywhere now or a rebuild later.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| No tenant id while there is one organisation per deployment | Nothing to carry | Several organisations in one deployment later means a rebuild of data and events |
| A tenant id on every row, enforced by application filters | Simple to add | One forgotten filter leaks another tenant's rows |
| **A tenant id on every row, enforced by the database** | A query that forgets the tenant returns nothing | A setting on every transaction, and a class of mistakes of its own, such as running as the wrong role |
| A database or schema per tenant | Strongest separation | Multiplies migrations, connections and connectors by the number of tenants |

## Decision

- **A tenant is one organisation.** Its id is an opaque string that never changes and is never a name.
- **The tenant is the isolation boundary.** Everything a tenant owns carries its tenant id, and the database enforces it.
- **One organisation per deployment for now.** The tenant id is on every row and event anyway.

### Rules

| ID | Rule |
|---|---|
| R-21.1 | On a request, the tenant comes from the verified token only (ADR 0012). No header, path or query parameter can set it |
| R-21.2 | Every tenant-owned table has a tenant id, leading its primary key and every unique key |
| R-21.3 | Row-level security is on for every tenant-owned table. A query with no tenant set returns no rows. The tenant is set for one transaction only, so a pooled connection never carries it into the next request |
| R-21.4 | A service connects as a role that does not own its tables and cannot bypass row-level security |
| R-21.5 | Every event carries the tenant, set by the chassis from the transaction (ADR 0025). Every log line and span carries it (ADR 0017) |
| R-21.6 | Between services the tenant travels inside the signed internal token, never as a separate header |
| R-21.7 | A reserved platform tenant holds data that belongs to the deployment and to no organisation. The tenant is never optional |
| R-21.8 | Work across tenants runs once per tenant through a chassis helper, never by reading tenant tables directly |
| R-21.9 | A floor is an access scope inside a tenant, decided by permissions (ADR 0022). It is not an isolation boundary and is not a tenant |
| R-21.10 | The chassis's own tables are platform tables only where they hold no tenant's data, as the heartbeat does. The inbox, saga state and parked messages hold it: they carry the tenant and are under row-level security like any other table. A message that names no tenant, or one the deployment does not have, is recorded and parked or refused under the platform tenant (R-21.7), so it cannot stop a partition. The outbox carries the tenant and refuses a row for a tenant other than the transaction's (ADR 0010, R-10.9) |

## Consequences

- **Positive:**
  - Isolation is enforced by the database, not by remembering to write a filter. What the database cannot enforce is who sets the tenant on a transaction: that is the chassis alone, and it rests on lint (ADR 0004, R-04.4).
  - Several tenants in one deployment later needs no change to data or events.
- **Negative:**
  - Every table, key and query carries a tenant id in a deployment that has one tenant.
  - Row-level security adds a setting to every transaction.
  - **In the product definition, one organisation per deployment is the eventual state as well as the first.** Everything in this record is then insurance against a change of mind, paid on every table and query. It is kept because adding it later is a rebuild.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-21.1 | R-21.2, R-21.3: every table not on the service's short list of platform tables has a leading tenant column and row-level security enabled and forced | Query on the migrated schema, per service, on every pull request | Block |
| FF-21.2 | S-5, R-21.3: a query with no tenant set returns no rows; a query as tenant A never returns tenant B's rows; and the same holds when one pooled connection serves tenant A and then tenant B | Conformance test against real Postgres, per service | Block |
| FF-21.3 | R-21.4, R-21.7: the service's runtime role is not the table owner and has no `BYPASSRLS`; and no row has an empty tenant | Query on the database roles, per service | Block |
| FF-21.4 | R-21.1, R-21.6: a request, or a call from another service, carrying a forged tenant header or parameter is answered for the token's tenant | Conformance test, per service | Block |
| FF-21.5 | R-21.5, R-21.8, R-21.10: every outbox row has a tenant, an outbox row for another tenant is refused, every log line written for a verified caller has a tenant; and a job run across tenants through the chassis's helper touches each tenant's rows under that tenant only; a message that names no tenant, or one the deployment does not have, is recorded and parked or refused under the platform tenant, and stops nothing | Conformance test, per service | Block |

### Rules with no check

- R-21.9 is a definition. The floor's rules are checked in ADR 0022.

### Open questions

- One name for the tenant field in logs and on spans.

### Revisit when

- A second organisation is to share a deployment. Review R-21.7 and R-21.8 against real use first.
