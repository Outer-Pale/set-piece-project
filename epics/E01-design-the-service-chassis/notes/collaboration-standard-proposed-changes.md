# E01 · Collaboration standard: changes drafted for acceptance

18 Nov 2026. A draft only. `docs/chassis/standards/service-collaboration-standard.md` has not been edited. Finding numbers (S1 to S22) are from `collaboration-standard-review.md`.

The changes are in two groups:

- **Group A** follows decisions you have already made in accepted records. Each is wording, and I can apply them as dated amendments on your word.
- **Group B** needs a choice from you first. Each gives the options and my recommendation.

Findings S9 to S22 need no change to the standard. They are things the standard asks for that the records do not yet provide, so they belong in records.

## Group A · Follows accepted records

### A1 · Database per service is the default (S3, from ADR 0010 10.3)

| Place | Now | Proposed |
|---|---|---|
| §1, first paragraph | "This is already AUGUR's rule [ADR-0005]" | "This is AUGUR's rule [E01-ADR-0010]" |
| §3.1 rule 2, new bullet | | "the login cannot connect to any other service's database" |
| §3.1 rule 3, the [AUGUR] bullet | "The default is a schema and a login per service on one shared Postgres [ADR-0005]. A database per service is the next step (P1, PER-456)." | "The default is a database per service on one Postgres cluster, with an owner role for migrations and an app role for the running service [E01-ADR-0010]." |
| §3.1 rule 4, after the first sentence | | "With a database per service, none of the objects below can be created across services, and channels and locks are separate by construction. The list remains the test for any services that share a database." |
| §3.1 rule 4, last bullet | "…so each service MUST prefix its own with its name, even for internal use." | "…so services that share a database MUST each prefix their own with the service's name, even for internal use." |
| §9, DB-1 and DB-2 tests | "another service's schema or tables" | "another service's database, schema or tables", and add "Connecting to another service's database is refused." |
| §10.2, first row | "Own credentials, own schema, migration runner, refuses another's schema" | "Own credentials, own database, migration runner, refuses another's database" |
| §11 step 1 | "Give it its own schema and credentials, revoke PUBLIC's defaults, and prefix its NOTIFY channels and advisory-lock keys" | "Give it its own database and roles, and revoke PUBLIC's defaults" |

### A2 · The tenant is in the envelope (S4, from ADR 0007 and ADR 0012 12.1)

| Place | Now | Proposed |
|---|---|---|
| §4.2, new row | | "`tenantid`: Extension. The tenant the event belongs to, which is the isolation boundary. Set by the outbox from the transaction's tenant, never by the caller. [E01-ADR-0007], [E01-ADR-0012]" |
| §4.2, `scope` row | "The tenant or floor it belongs to, for access control." | "The floor it belongs to, for access control. The tenant is `tenantid`." |

Who sets `scope` is in Group B (B3).

### A3 · Names of the chassis and template (S6, from ADR 0004 and ADR 0019)

| Place | Now | Proposed |
|---|---|---|
| §10.1, last paragraph | "The chassis is `@augur/service-kit`. The service template is `augur-app-template`." | "The chassis is the `@outer-pale/chassis-*` packages [E01-ADR-0004], [E01-ADR-0019]. The service template is a Copier template with two modes, `platform` and `app` [E01-ADR-0004]." |
| §10.2, outbox row | "It may reuse DBOS transactional enqueue or pg-boss for retries and dead letters" | "It is a polling relay inside the chassis [E01-ADR-0012]" |
| §10.2, consumer row | "pull follower and push receiver" | "durable pull consumers on NATS JetStream [E01-ADR-0011]" |

### A4 · References (S6)

- Rename the keys ADR-0005, ADR-0079, ADR-0104 and PDR-025 to AUGUR-ADR-0005 and so on, and say in Sources that they are in AUGUR's handbook, not in this repo. ADR 0005 here is the HTTP framework.
- Add keys E01-ADR-0004, 0007, 0010, 0011, 0012, 0013 and 0019, pointing at `docs/chassis/adr/`.
- The opening paragraph gives the gap register as a bare path. It needs the name of the repo that holds it. I do not know it.

### A5 · The "not yet written" list (§13)

Mark seven rows as now covered, with the record: commands and the API contract (ADR 0009), resilience (ADR 0016), multi-tenancy (ADR 0007), testing (ADR 0018, in part), observability (ADR 0015 and 0016, in part), service security (ADR 0006, 0011, 0014), chassis and template releases (ADR 0004 and 0019). Four rows stay: external systems as saga participants, data lifecycle, operations components, request-scoped snapshots.

## Group B · Needs your choice

### B1 · Who owns the authorisation store (S1)

§7.1 says each external system has exactly one owning service. ADR 0008 lets every service write its own tuples to OpenFGA.

| Option | Effect |
|---|---|
| **A. Keep the standard. Change ADR 0008 so one service owns writes to OpenFGA** | This is option C of Q1. One intent record and one reconciler. It brings back a service on the write path |
| B. Relax the standard: "one owner per external system, or one owner per type within it where the system cannot scope writers, each with its own reconciler" | Matches ADR 0008 as written. Leaves the unscoped OpenFGA credential in every service (X1) |

**Recommended: A**, decided together with Q1.

### B2 · The second schema check (S5)

§4.4 rules 1 and 5 want the broker or relay to check each event, and the broker to check again on receipt. ADR 0012 checks before commit and has no registry.

| Option | Effect |
|---|---|
| **A. Change the standard: "checked by the chassis before the transaction commits; the consumer validates on receipt"** | Matches ADR 0012. No new component. A producer that bypasses the chassis is not caught, but ADR 0012 O-1 already forbids any other publish path |
| B. Keep the standard. Add a runtime schema registry or a checking relay | A new component. ADR 0012 S-4 defers it until outside producers appear |

**Recommended: A.** In EV-4, "Publishing an invalid payload is refused" becomes "An invalid payload fails the transaction".

### B3 · Who sets `scope` (S4)

| Option | Effect |
|---|---|
| **A. The chassis, from the verified context, as it does for `tenantid`** | The caller cannot claim a floor. Needs the context to carry a floor for work without a request (proposed ADR 0021) |
| B. The handler, per event | Flexible. A handler can set it wrongly, and access control depends on it |

**Recommended: A**, with a stated way for a handler to publish an event for a different floor of the same tenant when the aggregate lives there.

### B4 · How `aggregateversion` stays contiguous (S8)

§4.5 rule 3 offers three ways and no record picks one.

| Option | Effect |
|---|---|
| A. An event for every version | Simple. Forces every change to be published, including ones no other service needs |
| B. Number the aggregate's published events | `aggregateversion` stops being the row version, so it no longer equals the `ETag` (ADR 0009 C-1) or works as a read-your-write token |
| **C. Add `previousversion` to the envelope** | `aggregateversion` stays the row version. A consumer checks that `previousversion` equals the last version it applied. One more permanent attribute |

**Recommended: C**, plus one sentence: "A consumer that tracks an aggregate's versions MUST subscribe to every event type of that aggregate, and ignore the types it does not handle." Without that sentence no option works, because a consumer that receives only some types sees gaps under all three.

### B5 · Kafka wording now that the broker is NATS

§4.7 speaks of compacted topics, `delete.retention.ms` and offset resets. They are sound as sources. If you want the rules in the chosen broker's terms, I would add the NATS equivalents beside them, after confirming them against the NATS documentation. I have not done that.

### B6 · Which copy is the master

Two identical copies exist. **Recommended:** this repo's, because the records that cite it are here, with the `setpiece-design` copy replaced by a pointer.

## Not a change to the standard

- **S2** (a retrying message holds its partition) is fixed in ADR 0011, not here. The standard's rule is right.
- **S7:** once Groups A and B are settled, the status line can change from Draft to Accepted with the date.
