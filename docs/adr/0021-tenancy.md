# ADR 0021 · Tenancy

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry, who asked for the chassis design to be carried through as it stands.
- **Reversal cost:** **High.** Adding a tenant id later means changing every table, every query and every event.

## Context

The platform serves organisations whose data must never mix. Chassis ADR 0007 decided how. This record brings it up to the platform level and decides nothing new. Where the two differ, that is a mistake in this record.

## Decision

- **A tenant is one organisation.** Its id is an opaque string that never changes. It is never a name.
- **The tenant is the isolation boundary.** Everything a tenant owns carries its tenant id.
- **One organisation per deployment for now** (ruled 18 Nov). The tenant id is on every row and event anyway, so several tenants in one deployment stay possible later without a rebuild.

Where the tenant id goes:

| Place | Rule |
|---|---|
| A request | From the verified token only. No header or query parameter can set it |
| Tables | Every tenant-owned table has a tenant id, leading its primary key and every unique key |
| The database | Row-level security on every tenant-owned table. A query that forgets the tenant returns nothing, not another tenant's rows |
| Database roles | A service connects as a role that does not own its tables and cannot bypass row-level security |
| Events | A tenant attribute in the envelope, set by the chassis from the transaction's tenant |
| Logs and traces | A tenant field on every line and span |
| Calls between services | Inside the signed internal token, never as a separate header |

Three later rulings sit on top:

- **A reserved platform tenant** holds data that belongs to the deployment and to no organisation (19 Nov). The tenant is never optional.
- **The floor is business logic,** a level above the chassis (18 Nov). It is an access scope inside a tenant, not an isolation boundary.
- **Work across tenants** runs once per tenant through a chassis helper, never by reading tenant tables directly (19 Nov).

## Consequences

- **Positive:**
  - Isolation is enforced by the database, not by remembering to write a filter.
  - Moving to several tenants per deployment later needs no change to data or events.
- **Negative:**
  - Every table, key and query carries a tenant id, including in a deployment that has one tenant.
  - Row-level security adds a setting to every transaction and a class of mistakes of its own, such as running as the wrong role.
- **Against the chassis records:** no deviation, by design. It is chassis ADR 0007, with the three later rulings above.
- **Fastify:** no plugin applies. The chassis puts the tenant on the request from the verified token, and sets it on each database transaction.

### Still open

- How the chassis's own tables, such as the outbox, sit under row-level security (chassis ADR 0021, part 21.4, proposed).
- Two names for the tenant field in telemetry, waiting for the naming work.
