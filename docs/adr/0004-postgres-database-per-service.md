# ADR 0004 · Postgres, with a database per service

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry.
- **Reversal cost:**
  - **High for a database per service.** Merging or splitting data ownership later means migrating data and rewriting queries.
  - Medium for Postgres as the product, because only the chassis's data package talks to it.

## Context

In a microservice architecture (ADR 0001) each service keeps its data private. The choices are which store, and how strongly services are separated inside it: private tables in one schema, a schema per service, a database per service, or a database server per service ([database per service](https://microservices.io/patterns/data/database-per-service.html)).

## Decision

- **The store is PostgreSQL.**
- **Each service has its own database,** with its own roles. No service can connect to another service's database.
- **The databases share one Postgres server.** This is the assumption taken from chassis ADR 0010; a server per service is not planned.

## Consequences

- **Positive:**
  - Postgres itself enforces the boundary. A service cannot read another's data even by mistake.
  - Channels, locks and extensions are separate by construction, so no naming rules are needed to keep services apart.
  - One server is one thing to run, back up and upgrade, which suits one host (ADR 0003).
- **Negative:**
  - No join and no transaction across services. Views and sagas are the answer (chassis ADR 0023, chassis ADR 0013).
  - One server is a single point of failure and a shared resource: one service's heavy query slows the others.
  - Each database needs its own connection pool, and a single server has a connection limit.
- **Against the chassis records:** no deviation in the decision. It is chassis ADR 0010, parts 10.1 and 10.3.
  - The **running** of Postgres does change. Chassis ADR 0010 uses a Kubernetes operator for databases, roles, pooling and backups, and is already flagged for rework after ADR 0003. On Docker Compose that becomes one Postgres container, a pooler, and scripts for creating databases and roles and for backups.

### Revisit when

- One service's load needs a server of its own.
- The platform must survive the loss of its database server.
