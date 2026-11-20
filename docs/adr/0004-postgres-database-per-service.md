# ADR 0004 · Postgres, with a database per service

## Status

- **Status:** Accepted, 19 Nov 2026
- **Level:** Architecture
- **Serves:** S-2, S-5, S-9, S-12 · **Within:** C-3
- **Reversal cost:** High for a database per service: merging or splitting data ownership later means migrating data and rewriting queries. Medium for Postgres as the product, because only the chassis's data package talks to it.
- **Chassis records affected:** 0010 (the decision stands; running Postgres through a Kubernetes operator is replaced by one container and scripts).

## Context

Each service keeps its data private (ADR 0001). The choices are which store, and how strongly services are separated inside it ([database per service](https://microservices.io/patterns/data/database-per-service.html)).

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| Private tables in one schema | Simplest | Nothing but convention stops one service reading another's tables |
| A schema per service in one database | Cheap, with role-level separation | Shared extensions, locks and notification channels. One replication stream for all services |
| **A database per service on one server** | Postgres enforces the boundary: a role cannot connect to another service's database. One server to run and back up | No join or transaction across services. One server is a shared resource and a single point of failure |
| A server per service | Full isolation of load and failure | Multiplies memory, backups and upgrades on a 16 GB host |

## Decision

- **The store is PostgreSQL.**
- **Each service has its own database, with its own roles.**
- **The databases share one Postgres server.**

### Rules

| ID | Rule |
|---|---|
| R-04.1 | A service's runtime role can connect to its own database only. `CONNECT` is revoked from `PUBLIC` on every database on the server, the products' own included, so no role reaches a database that is not its own |
| R-04.2 | Each service database has an owner role and a runtime role. The owner role is used only by apply's migration container, which runs before the service starts: for migrations, and for making the publication the connector reads (ADRs 0010 and 0028). The runtime role owns nothing and cannot bypass row-level security (ADR 0021) |
| R-04.3 | Databases and roles are created by the release from the declarations (ADR 0028), never by hand and never by the service at start-up |
| R-04.4 | A service reaches Postgres only through the chassis's data package |
| R-04.5 | Each service states its connection pool size, and every third-party product's pool is set explicitly. All of them, with one ordinary connection per connector (ADR 0010) and one for the single short-lived container that can run at a time (ADR 0003, R-03.2), add up to less than the server's connection limit. A connector's replication connection counts against the server's separate limit on senders. The template's default pool is small, because the limit is shared: the spike's arithmetic leaves about seven connections a service (`evidence/capacity-spike/results.md`) |
| R-04.6 | Keycloak and OpenFGA each have their own database and role on the same server, and no platform service connects to them |
| R-04.7 | The Postgres major version is one that Debezium lists as tested (ADR 0010) |
| R-04.8 | The server admits its superuser and the replication role from the admin network only (ADR 0029, R-29.2) |

## Consequences

- **Positive:**
  - A service cannot read another's data, even by mistake.
  - Channels, locks and extensions are separate by construction.
  - One server is one thing to run, back up and upgrade.
- **Negative:**
  - No join and no transaction across services. Read models (ADR 0011) and sagas (ADR 0009) are the answer.
  - One service's heavy query slows the others, and the server's loss stops everything.
  - Each database needs its own pool, its own Debezium connector and its own replication slot.
  - R-04.7 holds the server back: PostgreSQL 19 was released on 19 Nov 2026, and Debezium 3.7 lists 14 to 18 as tested ([Debezium releases](https://debezium.io/releases/)).

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-04.1 | R-04.1, R-04.6: a connection as one service's runtime role to another service's database is refused, and so is one as the replication role to Keycloak's or OpenFGA's database | Integration test on the walking skeleton, on every pull request that changes roles or the release step. The second half is `evidence/capacity-spike/run-tests.sh` section 4 now | Block |
| FF-04.2 | R-04.2: the runtime role owns no table and has neither `BYPASSRLS` nor `CREATE` | Query on the database roles, per service | Block |
| FF-04.3 | R-04.4: no import of `pg` or another database client outside the chassis | Lint rule shipped by the chassis | Block |
| FF-04.4 | R-04.5, R-04.6: the declared pool sizes, the third-party pool settings and the connectors' connections add up to less than `max_connections` | Script over the generated declarations and the Compose files. What a connector really opens is counted by role on the walking skeleton before a release, and the script uses that figure | Block |
| FF-04.5 | R-04.3: regenerating databases and roles from the declarations gives the committed scripts | Generator with `--check` (FF-28.1) | Block |
| FF-04.6 | R-04.7: the pinned Postgres image's major is in the tested list recorded beside the Debezium version | Script over the Compose files | Block |
| FF-04.7 | R-04.8: from the platform network, a sign-in as the superuser or the replication role is refused, and a service's own role is accepted | `evidence/recovery-spike/run-tests.sh` section 1 now; the same on the walking skeleton, on every release | Block the release |

### Revisit when

- One service's load needs a server of its own.
- The platform must survive the loss of its database server.
