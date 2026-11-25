# E01 · Collaboration standard, reviewed against the records

18 Nov 2026. The question: do we have an appropriate data consistency design for database per service (domain events, event sourcing, saga, aggregate)?

**Answer:** the rules are appropriate and thorough. The mechanisms are complete for domain events, partial for sagas, and missing for aggregates, views and event sourcing. Two accepted records also break a rule of the standard. Nothing has been changed in the standard or in any record.

## What was done

- The standard is now in this repo at `docs/chassis/standards/service-collaboration-standard.md`. It is a byte-for-byte copy (same SHA-256) of `dev/setpiece-design/service designs/patterns/service-collaboration-standard.md`. The original is still there, so there are two copies until you say which one is the master.
- I read all 676 lines, then ADRs 0011, 0012 and 0013 in full, and searched the other 18 records for each mechanism the standard asks for.
- Findings are numbered S1 to S22. X and M numbers refer to `adr-review-findings.md`.

**Limits.** I did not check the standard's own sources. Two findings rest on how a tool behaves, which I have not tested: S10 (what JetStream does when a consumer's position has been pruned) and S12 (whether a DBOS step and an outbox insert commit together). Both are marked.

## Verdict by pattern

| Pattern | Rules in the standard | Mechanism in the records | Verdict |
|---|---|---|---|
| Database per service | §3.1, DB-1 to DB-5 | ADR 0010: a database, an owner role and an app role per service | Covered. The standard's text is behind the decision (S3) |
| Aggregate | §3.2: one per transaction, reference by id, one root version, check and increment in one statement | None. ADR 0009 C-2 and ADR 0012 O-3 assume a version exists | **Missing** (S9) |
| Domain events | §4, EV-1 to EV-7 | ADR 0011 and ADR 0012 | Covered, with four gaps (S4, S8, S10, S16) and one breach (S2) |
| Idempotent consumer | §6, IC-1 and IC-2 | ADR 0012 inbox, parking and redrive | Covered, except the retry window (S2) |
| Saga | §7, SG-1 to SG-7 | ADR 0013: DBOS behind `defineSaga` | Partial (S1, S12, S13) |
| Queries across services | §8, QV-1 to QV-6 | None | **Missing** (S11) |
| Event sourcing | §5, ES-1 to ES-5. Opt-in, outbox is the default | None. The standard names Emmett; no record assesses it | Missing, and acceptable until a service passes the two tests (S19) |

## Where accepted records break the standard

| # | Standard | Record | What disagrees | Weight |
|---|---|---|---|---|
| S1 | §7.1: an external system that keeps state, "an authorisation store" by name, MUST have exactly one owning service, which holds its intent records and its reconciler | ADR 0008 W-1 to W-4 | Every service writes its own tuples to OpenFGA and runs its own reconcile job. OpenFGA has as many owners as there are services. This is the same weakness as X1 (Q1), seen from the standard's side, and it favours Q1's option C, a single write path | High |
| S2 | §6 rule 5: a failing message MUST NOT block other aggregates; "parked per key, not by pausing a partition" | ADR 0011 Consumers and Redelivery | `MaxAckPending` 1 per partition with five deliveries and backoff of 1 s, 5 s, 30 s and 2 min. While one message retries, about 2.5 minutes, every other aggregate on that partition waits. Parking per key only starts after that. Already in the findings under 0011; listed here because it is a breach, not only a tuning question | High |
| S3 | §3.1 rule 3: the default is a schema and a login per service on one shared Postgres. Rule 2, DB-1, DB-3 and §11 step 1 are written for schemas (`search_path`, cross-schema objects, prefixed NOTIFY channels) | ADR 0010 10.3 | ADR 0010 decided a database per service and says it "updates the collaboration standard". The standard has not been updated. Most of rule 4's channel and lock rules become true by construction | Low to fix |
| S4 | §4.2: the envelope table has `scope`, "the tenant or floor". ADR 0012's driver 3 says the envelope is "exactly as the standard's §4.2 table defines it" | ADR 0007, ADR 0012 12.1 | The records add `tenantid` and say `scope` carries the floor. The standard has no `tenantid`. O-4 lists the attributes the chassis fills from context, and `scope` is not among them, so nothing says who sets it. Proposed ADR 0021 would add `actor` as well. The envelope is permanent | High |
| S5 | §4.4 rules 1 and 5: the broker or relay checks each event against its schema when publishing, and "the broker checks again on receipt" | ADR 0012 O-2, N-7 and S-4 | The payload is checked before commit (good). There is no runtime registry, and NATS checks nothing. On receipt the consumer only warns. The second check the standard requires does not exist, and the record does not say it is dropping it | Medium |
| S6 | §10.1: the chassis is `@augur/service-kit` and the template is `augur-app-template`. "ADR-0005" means AUGUR's old record on schemas | ADR 0004, ADR 0019 | The records name `@outer-pale/chassis-*` packages and a Copier template. ADR 0005 in this repo is the HTTP framework. ADR-0079, ADR-0104, PDR-025 and the gap register path point at AUGUR's handbook, which is not in this repo | Low |
| S7 | Status line: "Draft… awaiting Harry's acceptance (SD · PER-526)" | ADRs 0003, 0008 to 0013 | Seven accepted records cite the standard as binding ("The collaboration standard already fixes the rules"). Accepted decisions rest on a draft | **Ruled 18 Nov: not yet binding.** The standard stays a Draft, so S1 to S6 are differences to settle, not breaches, and the gaps (S8 to S22) are things the standard proposes, not things the records owe |

## What the standard requires and no record provides

| # | Standard | What is missing | Why it matters for the spec | Weight |
|---|---|---|---|---|
| S8 | §4.5 rule 3: `aggregateversion` MUST be contiguous over the events a consumer receives. The owner must pick one of three ways | No record picks. O-3 takes the version from the row; N-4 holds a key and alerts on a gap | A service that publishes only some changes, or a consumer that subscribes to only some event types of an aggregate, sees gaps that are not gaps. N-4 would hold and alert on healthy streams. One of the three ways, `previousversion`, is a new envelope attribute, so this must be settled before the envelope is fixed | High **Accepted in drafting, 19 Nov: ADR 0023, 23.2.** |
| S9 | §3.2 rule 3 and §10.2: the chassis provides "the aggregate version column and optimistic update helper" | No package in ADR 0004's list has it. No record says how a service declares an aggregate | Three rules depend on it: `ETag` and `If-Match` (0009 C-1, C-2), `aggregateversion` (0012 O-3), and per-aggregate order. Order needs the outbox row to be written after the versioned update, under the row's lock. Without a helper each service writes that by hand | High **Accepted in drafting, 19 Nov: ADR 0023, 23.1.** |
| S10 | §4.7 rules 2 and 3: a consumer behind retention MUST be told, never skipped. Every owner whose events feed views MUST offer a snapshot query with a safe stream position | ADR 0011 repeats both as requirements and gives no mechanism. No record defines the snapshot route, its position or who may call it | As far as I know, a JetStream consumer whose next message was removed by the age limit carries on from the first message still held, with no error (**not tested**). The chassis would have to compare positions itself. The stream sequence is assigned when the relay publishes, so it is not known inside the owner's transaction. The standard's per-row-version route (§4.7 rule 3) fits; the position route does not | High **Accepted in drafting, 19 Nov: ADR 0023, 23.5.** |
| S11 | §8 and §10.2: API composition by default, a CQRS view on six triggers. The chassis provides a view helper (apply if newer, rebuild, gap handling) and read-your-write with a bounded wait | No record. No chassis package | This is the read half of database per service. Without it the first screen that needs two services' data has no sanctioned way to get it | High **Accepted in drafting, 19 Nov: ADR 0023, 23.4 and 23.6. Read-your-write is deferred there.** |
| S12 | §7.2 rules 4 to 7, §7.4, §10.2: a semantic-lock helper with expiry, a per-saga record in each participant so a late request is refused, named countermeasures, saga-start idempotency | ADR 0013's `defineSaga({ steps, compensations, timeouts })` has none of these. W-4 mentions semantic locks without defining them. Choreographed sagas have nowhere to be written down (SG-1), and the declarations in proposed ADR 0020 have no saga section | Sagas would be durable but not isolated. Also, SG-4 needs the orchestrator's state and its outgoing command to commit together. DBOS records a step in its own schema; whether that shares a transaction with the outbox insert is **not tested**, and ADR 0013's skeleton list does not include it | Medium |
| S13 | §7.5: the caller learns the outcome. Option 2 is `202` with `Location` and `Retry-After`, a status resource with terminal states, and a `303` to the result | ADR 0009 has no convention for a request that finishes later | Every orchestrated saga started from the API needs it | Medium **Corrected 20 Nov: partly wrong. Chassis ADR 0009 part 9.7 has a convention, `202 Accepted` with a resource to poll. Still missing: how a saga's outcome is reported through it.** |
| S14 | §8a.1, OB-1: the correlation id on every request, command, event and log line; recorded on spans as `messaging.message.conversation_id`; the semantic-conventions version pinned | The envelope carries it (O-4). ADR 0015's log fields are `trace_id` and `span_id` only. ADR 0009 names no header that carries it between services. No version is pinned | A saga step days later cannot be tied to the request that started it, which is what the correlation id is for | Medium **Ruled 19 Nov: the correlation id is on every log line (ADR 0015). Still open: the header that carries it between services, the span attribute and the pinned conventions version.** |
| S15 | §8a.2, OB-2: consumer lag, blocked aggregates, stuck and parked sagas and long transactions visible with alerts; relay and consumer liveness in the health check | ADR 0015 lists outbox depth, fence age, parked count and relay lag. The rest is absent. ADR 0016's `/readyz` checks dependencies, not the relay or consumers. The alerting path is still undecided | A dead relay is silent until the outbox depth alert, if one exists | Medium |
| S16 | §4.3 rule 6: an event the broker refuses is set aside visibly; later events of the same aggregate are held or sent with the gap visible; a temporary refusal is retried, not set aside | ADR 0012 12.3 says "set aside per key" in one line. The outbox table has no column or table for it, and nothing separates temporary from permanent refusals | The producer side of parking is unbuilt as specified | Medium |
| S17 | §4.6: each type is a notification or a state transfer, chosen on purpose. A view may hold only what events carry | No record makes a type declare its kind. Proposed ADR 0020's `events` section has no field for it | Decides whether views can be built at all (S11) | Low to medium **Accepted in drafting, 19 Nov: ADR 0023, 23.3.** |
| S18 | §4.1 rule 4: the broker takes `source` from the authenticated caller | NATS enforces the subject, not the `ce-source` header | A consumer should check that `source` matches the subject's service. Small | Low |
| S19 | §5 and §10.2: the event store is "Emmett, pinned, because it is pre-1.0" | No record assesses Emmett on Node 26, Kysely, the pooler or row-level security. A relay from an event store has the outbox relay's duties (§5), and ADR 0012's relay reads only the outbox | Fine to defer. It needs a record before the first service opts in | Low now |
| S20 | §9: 41 conformance criteria with stable ids | ADR 0018's suite is organised by ADR and gives examples. It does not adopt the ids. `docs/chassis/chassis-requirements.md` traces to the records only. Nothing in the suite covers QV, SG, ES, EV-5 under interleaving, or EV-7 | The spec has two requirement sources and only one is traced | Medium |
| S21 | §10.3, CH-4: CI fails when a template-owned file was edited | ADR 0004 has `copier update`, Renovate and "one major behind". No tamper check | Small | Low |
| S22 | §13: "Data lifecycle across services", erasure and retention of personal data in views and events | No record. Events are kept 30 days, inbox rows for retention plus 30 days, and parked messages hold full bodies with no stated limit | Erasure touches every store the chassis creates | Medium |

## The standard's own "not yet written" list (§13), against the records

| Missing standard | Now covered by |
|---|---|
| Commands and the API contract | ADR 0009 |
| Resilience for synchronous calls | ADR 0016 |
| Multi-tenancy and scoping | ADR 0007 (floors in events are still open, S4) |
| Testing collaboration | ADR 0018 in part. No consumer-driven contract tests |
| Observability | ADR 0015 and ADR 0016 in part (S14, S15) |
| Service security | ADR 0006, ADR 0011 Security, ADR 0014, proposed ADR 0022 |
| Chassis and template releases | ADR 0004 and ADR 0019 |
| External systems as saga participants | Not covered (S1) |
| Data lifecycle across services | Not covered (S22) |
| Operations components | Not covered (M9 touches backups) |
| Request-scoped snapshots | Not covered |

## What I would do, in order

Each needs your ruling. I have changed nothing.

1. **Rule on the standard's status (S7)** and on which copy is the master. Everything below depends on whether it is binding.
2. **Settle the envelope before anything is built on it (S4, S8).** Add `tenantid`, say what `scope` holds and who sets it, and pick one of the three ways to keep `aggregateversion` contiguous.
3. **Rule on Q1 with S1 in mind.** The standard already says one service owns the authorisation store.
4. **One new record for aggregates and views (S9, S10, S11, S17):** the aggregate helper, the snapshot query, the view helper and the payload kind. These four share one design.
5. **Amend ADR 0011's consumer settings (S2)** so a retrying message does not hold its partition.
6. **Smaller amendments:** ADR 0013 for S12, ADR 0009 for S13, ADR 0015 and ADR 0016 for S14 and S15, ADR 0012 for S5 and S16.
7. **Bring the standard up to date (S3, S6)** with dated amendments, as was done for the records.
8. **Trace the 41 criteria (S20)** in `docs/chassis/chassis-requirements.md`, so the spec has one list.
