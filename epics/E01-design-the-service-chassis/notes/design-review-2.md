# E01 · Design review, second run

19 Nov 2026. A recheck of the 24 chassis records after two days of rulings, rewrites and six new records. Nothing in any record was changed by this review.

## How it was done

1. **Every earlier finding rechecked** against the records as they stand: X1 to X16 and M1 to M10 (first review), S1 to S22 (collaboration standard review).
2. **My own consistency pass** over the records I wrote or amended on 18 and 19 Nov (0008, 0012, 0015, 0020 to 0025). Findings R1 to R10.
3. **An independent reviewer** with no knowledge of the conversation read all 24 records for contradictions. Its findings are in section 4.

**Limit:** I wrote records 0020 to 0025 and the amendments, so steps 1 and 2 are a check by the author. Step 3 is the only independent one.

## 1. Where the design stands

| | Count |
|---|---|
| Records | 24, all Proposed while the design is work in progress |
| Accepted in drafting | 21 |
| With no ruling, or only part ruled | 3: 0020 (registry), 0021 (work with no request), 0022 (onward tokens) |
| Requirements traced to records | 284 |
| Requirements with no named check | 137 |

## 2. New findings from my own pass

| # | Records | What is wrong | Weight |
|---|---|---|---|
| R1 | 0008 W-2, against 0012 12.3 and 0010 | A revoke is "a direct call to the permissions service inside the request, before the domain change commits". If the service has already opened its transaction, that holds a database transaction open across a network call. ADR 0012 forbids exactly that for the relay ("Never hold a transaction across the network"), and connections come from a transaction-mode pooler. W-2 must say the call happens before the transaction opens, or after it commits | High |
| R2 | 0008 W-2 and 0012 O-5, against 0011 Security (X3) | A grant is now a command to the permissions service. Finding X3 is still open: a service may publish only on `ev.<own-svc>.>`, and commands go on `cmd.<target>` subjects. As written, no service can send a grant. X3 was parked for a later batch; it now blocks permissions | High |
| R3 | 0025 N-1, N-2 and N-4, against 0011 Subjects and 0012 12.1 | Audit events for refusals and sensitive reads are not about a change to an aggregate. The subject is `ev.<svc>.<aggregate>.<verb>.<aggregateId>`, the envelope's attributes are "all required" including `aggregateversion`, and the partition key is the aggregate id. No rule says what an audit event uses for any of these | High |
| R4 | 0025 U-3 and 0024 C-1, against 0021 21.2 | Two accepted rules rely on the context a handler, saga step or job runs with ("the actor of the context that started it", "where it was caught"). That context is defined in ADR 0021 21.2, which is still proposed | Medium |
| R5 | 0023 R-1, against 0020 and 0022 | The snapshot route may be called "only by services registered as subscribers". That needs the registry's contents (0020, 20.1, proposed) and a way for one service to prove itself to another (0022, proposed) | Medium |
| R6 | Rulings not yet written into records | Four rulings exist only in the register: the envelope reserves an optional `scope` (0012 still says `scope` carries the floor, and nothing sets it); a consumer parks an event with a missing required field (0012 N-7 still only warns); the floor leaves the chassis (0006 still puts `floor` in the internal token); the collaboration standard's Group A wording | Medium |
| R7 | 0025 N-1 and 0008 Z-9 | Every refused check writes an audit event in its own transaction. A caller who is refused can repeat the request, so someone with no access can cause unlimited writes to the outbox and the broker. A bound is needed, for example one audit event per caller, action and object in a time window | Medium |
| R8 | 0023 23.2, against 0011 Consumers | Publishing every change raises traffic on consumers that process one message at a time per partition, and it makes the open partition-blocking finding (S2) hurt more. The audit service must also read every stream within 30 days | Medium |
| R9 | 0024 E-3, against 0009 9.6 | A 503 from an unavailable dependency is reported as an exception. An exhausted deadline also returns 503. Nothing says whether that is a failure to report or a normal refusal | Low |
| R10 | 0015 (correlation id), against 0006 I-3 | The correlation id travels between services in a header. I-3 strips inbound platform headers before routing. Same class as finding X5 | Low |

## 3. Earlier findings, rechecked

### First review: contradictions

| # | About | Now |
|---|---|---|
| X1 | Permission writes through the outbox lag and can fail open | **Answered** by the permissions service (0008 rewritten). Under interrogation in OUT-5. New problems R1 and R2 come from the rewrite |
| X2, X7, X8 | Config source, schema or database, package names | Solved on 18 Nov |
| X3 | Commands have no subject they may be published on | **Open, and now worse** (R2) |
| X4 | Idempotency record inside the handler's transaction | Open |
| X5 | Header stripping against the deadline header | Open. R10 is the same problem |
| X6 | Contract package scope | Open; waits for the naming work |
| X9 | Readiness fails when the broker is down | Open |
| X10 | 30 s requests against a 20 s drain | Open |
| X11 | Additive-only migrations against destructive changes | Open |
| X12 | The relay's Kubernetes Lease against the runtime contract | Open |
| X13 | Chassis tables under row-level security | Proposed in 0021 21.4, not ruled. The outbox gained more columns since, so it matters more |
| X14 | Deadline 503 against retry on 503 | Open. R9 is related |
| X15 | Two names for the tenant log field | Open; waits for the naming work |
| X16 | Fail-closed startup against dropping telemetry | Open |

### First review: missing decisions

| # | About | Now |
|---|---|---|
| M1 | Where declarations live | Part ruled in 0020. Contents (20.1) and timing (20.4) proposed |
| M2 | Identity with no request | Part ruled in 0021: the actor. The rest proposed |
| M3 | Tokens for onward hops | Proposed in 0022, no ruling |
| M4 | How the edge verifies a floor | Open; the floor is now business logic, so this moves a level up |
| M5 | Lists with pagination and permission filtering | Open |
| M6 | Product names in permanent identifiers | With the naming agent |
| M7 | A cache | Open |
| M8 | Routing at the edge | Open; 0020 would supply the data |
| M9 | Object storage and backups beyond Postgres | Open |
| M10 | App manifest, egress by hostname | Known and deferred |

### Collaboration standard review

The standard is a Draft and not binding (ruled 18 Nov), so these are differences and proposals, not breaches.

| # | About | Now |
|---|---|---|
| S1 | One owner for the authorization store | **Answered** by the permissions service |
| S2 | A retrying message holds its partition | **Open**, and heavier under 23.2 (R8) |
| S3 | Schema or database in the standard's text | Open; wording drafted, not applied |
| S4 | The envelope | Mostly ruled: `tenantid`, `actor`, optional `scope`. `scope` not yet in 0012 (R6) |
| S5 | The second schema check | Ruled: chassis before commit, consumer on receipt. Not yet in 0012 (R6) |
| S6 | Names and references | With the naming agent |
| S7 | Draft standard cited as binding | Ruled: not binding |
| S8 to S11, S17 | Version numbers, aggregates, catching up, views, payload kinds | **Accepted in drafting** in 0023 |
| S12 | Saga isolation, semantic locks | Open |
| S13 | Telling the caller a saga's outcome | Open |
| S14 | Correlation id | Ruled for logs. The carrying header is proposed |
| S15 | What operators see | Part done: view age added. Consumer lag, blocked aggregates, saga states and relay liveness still absent |
| S16 | Producer-side set-aside | Open |
| S18 | `source` not checked by the broker | Open |
| S19 | Event sourcing | Optional by ruling; no mechanism needed yet |
| S20 | The standard's 41 criteria not traced | Open, and moot while the standard is not binding |
| S21 | Template tamper check | Open |
| S22 | Lifecycle of personal data | Open. Opaque ids in audit and exception records help, but events, views and parked messages still hold payloads |

## 4. Independent review

A reviewer with no knowledge of the conversation read all 24 records in full and reported 20 findings (I1 to I20). It was told not to re-report the known open issues unless a recent change made them worse.

**How far to trust it:** I checked nine of its quotes against the records and all nine are there. I have not tested its reasoning beyond reading it. Where it found the same thing as my pass, that is noted; three of my High findings were confirmed independently, and it found more than I did.

| # | Records | What is wrong | Weight | My pass |
|---|---|---|---|---|
| I1 | 0008 W-2, W-5; 0012 O-5, N-3, N-6 | **A late grant can undo a revoke.** Revokes are direct calls and grants ride the outbox, so the two have no common order. Share then unshare within the relay window (a second normally, minutes on retry, days if the grant parks): the revoke removes nothing, the grant lands afterwards, and the person keeps access | High | Missed |
| I2 | 0025 N-1, N-2, N-4; 0012 12.1, O-3; 0023 A-3; 0011 | **Audit events cannot be written as events.** `trx.publish` accepts only what `trx.change` returns; the envelope requires `aggregateversion`; the subject needs an aggregate id. A service with no database, such as the edge, cannot audit a refusal at all | High | R3, and it adds the no-database case |
| I3 | 0008 W-1, W-2; 0012 12.3; 0023 A-3; 0010 | **A revoke holds a transaction open across a network call.** A slow permissions service pins pooled connections, holds the aggregate's row lock, and holds back the relay's fence, so that service stops publishing every tenant's events | High | R1, and it adds the fence consequence |
| I4 | 0012 12.1; 0021 21.1, 21.2; 0025 U-1, U-3 | **`actor` is defined two ways.** For an event produced by a handler, 0012 and 0021 give the producing service; 0025 U-3 gives the original person. `actor` must hold two or three values, but an envelope attribute is one simple value, and no record gives the encoding | High | R4 saw the dependency, not the conflict |
| I5 | 0008 W-2; 0011; 0020 20.1 | **Grants depend on a command path that cannot publish.** Beyond the known permission problem: no stream captures `cmd.>` subjects, the command subject has no key for ordering and parking, and the declarations document has nowhere to declare commands | High | R2, and it adds three more gaps |
| I6 | 0008 W-2, Z-9; 0012; 0025 N-1 | A just-created resource is unreadable until its grant arrives, about a second. The creator's next request is refused, and the refusal is written into the audit trail as if it were real | Medium | Missed |
| I7 | 0008 W-2, W-3; 0022; 0003 T-6 | A revoke made inside a request has no service token to present, and a service on the second hop has no onward token at all | Medium | Missed |
| I8 | 0008 Z-2, W-1; 0023 23.4 | **A view cannot check permission on the data it copies.** The view's owner holds another service's objects but may neither check relations on that service's types nor own tuples for them | Medium | Missed |
| I9 | 0023 R-1, R-2; 0008 W-5; 0021 21.4; 0022 | Work across tenants has no entry point. A view rebuild or a reconciliation must loop over tenants that no service can list, and 0021 forbids reading tenant tables from a system context. Also, a view is chosen when "the caller may not call the owner", yet its rebuild must call the owner | Medium | R5 saw part |
| I10 | 0020; 0023 23.2; 0012 12.2; 0021 21.2 | Platform-wide data has no tenant, but every change must be published with one. The registry's own records, and identity's users, change with no tenant in context, and the outbox requires one | Medium | Missed |
| I11 | 0020 20.4, G-4; 0022; 0011; 0019 | A start-up cycle around the registry. A new service's first job needs a token for the registry, which is issued only if the registry is already in that service's registered calls. Nothing decided turns registry declarations into broker users, edge routes and network policy | Medium | Missed |
| I12 | 0023 Q-2, Q-3, R-4 | **Deleting a view row throws away the version that protects it.** A late or repeated earlier event then re-creates the deleted row. The record's own skeleton check cannot pass | Medium | Missed |
| I13 | 0006 I-2; 0022 22.2, P-5 | Tokens without `sub` fail the accepted verification rule, which requires `sub`. 0022 lists records to change and omits this one | Medium | Missed |
| I14 | 0025 25.1; 0008 W-2 | **Grants and revokes are outside the audit trail.** Neither is an event on a stream. "Who gave whom access" is recorded only if a service happens to model sharing as an aggregate change | Medium | Missed |
| I15 | 0020 20.1; 0021 21.3; 0022 P-5; 0023 | The declarations document omits things other records say are declared: `actsFor`, route callers, views and their staleness limit, aggregate types, commands, sagas, sensitive-read markers | Medium | Missed |
| I16 | 0021 21.3; 0012 N-3; 0024 | A queued message from a person whose access was since revoked parks its key for good. Every later event for that aggregate queues behind a message that can never succeed, and the refusal is reported as a failure | Medium | Missed |
| I17 | 0012 N-4, O-3; 0023 A-2, V-1; 0010 | Gaps the no-gap rule does not cover: ordinary consumers store no version, so they cannot detect a gap; nothing fails a commit that changed a row and published nothing; a data migration changes rows with no event, so views go stale silently | Medium | Missed |
| I18 | 0006 I-3; 0009 9.6; 0015; 0022 | Header stripping now collides with three chassis headers. 0015 also says both "the first service mints" and "the edge mints" the correlation id | Low to medium | R10 |
| I19 | 0020 G-1, G-5, G-6, G-7 | Registry start-up rules undo each other. After an outage, the hash check runs on a pod that is already serving and crashes it. A pod restarted during the outage is ready with an empty address cache | Low to medium | Missed |
| I20 | Several | Stale text and small mismatches: 0003 and 0008's status still say there is no permissions service; 0021 cites a rule number that moved; 0024 F-1 speaks of the Collector being unreachable, but the report goes to stdout; context kinds have two sets of names; 0018 has no checks for 0020 to 0023 or 0025; parked rows hold full payloads with no retention | Low | R6 saw part |

**What it checked and found consistent:** the retention and timing numbers across records; the removal of the permission-write kind; the single version behind `ETag`, `If-Match` and events; the view's opt-out from the inbox; the view age metric and the exception record's fields; the opaque person id; and that start-up, readiness and registration do not deadlock at run time.

## 5. What this adds up to

**The records I wrote in the last two days hold the serious problems.** All five High findings sit in the permissions rewrite (I1, I3, I5), audit from events (I2) and the actor (I4). The older records came through this run with no new High finding.

**The permissions write path does not work as written.** Three independent faults: a grant can undo a revoke (I1), a revoke holds a transaction open (I3), and a grant has no way to be sent (I5). Add that grants and revokes are not audited (I14) and a new resource is briefly unreadable (I6). These all come from splitting writes into two paths, a direct call and the outbox. They belong in OUT-5.

**Audit from events needs its own event shape.** Changes are covered. Refusals and sensitive reads are not expressible (I2), and permission changes are missing from the trail (I14).

**Views have two real defects.** A deleted row can come back (I12), and a view cannot check permission on what it copies (I8).

## 6. What I would take next

1. **Permission writes, as one decision** (I1, I3, I5, I6, I7, I14, R7). Put both grants and revokes on one ordered path, and decide it in OUT-5.
2. **The actor's meaning and encoding** (I4), together with ADR 0021 21.2 (R4), because the envelope is permanent.
3. **An audit event shape that is not an aggregate change** (I2).
4. **The two view defects** (I12, I8), which are small to state and change ADR 0023.
5. **Tenant-less and cross-tenant work** (I9, I10), which decides ADR 0021 21.4.
6. **The registry's open parts and its start-up cycle** (I11, I15, I19), with ADR 0022 (I13).
7. **Write the register-only rulings into their records and clear the stale text** (R6, I20).
8. **ADR 0011's consumer settings and command subjects** (S2, X3), which several of the above depend on.

## 7. Rulings on R1 to R10

Harry, 19 Nov: the suggested option for all ten. Each is written into its record with a dated amendment line.

| # | Ruling | Written into | Older finding it also answers |
|---|---|---|---|
| R1 | The chassis never makes a network call while a database transaction is open. A revoke is called before the transaction opens | 0008 W-1, W-2 | Finding I3. **Not** I1 (a late grant can undo a revoke), which stays with OUT-5 |
| R2 | The receiver owns its command channel: a command stream per service, and senders publish only to declared targets | 0011, 0020 | X3, and the first part of I5 |
| R3 | Audit records are a kind of their own, with their own subjects, no aggregate version, keyed by the actor | 0012, 0025 N-4, 0011 | Most of I2. A service with no database logs instead |
| R4 | ADR 0021 part 21.2 is decided: every piece of work carries a context with a kind, a tenant and an actor. A saga stores the correlation id too. One set of kind names | 0021, 0024 C-1, 0012 | The first half of I4. The encoding of `actor` is still open |
| R5 | No new decision. The snapshot route stays "declared subscribers only", and waits for ADR 0022 and the registry's contents | none | |
| R6 | Three register-only rulings written in: `scope` is optional and reserved; a consumer parks an event with a missing required field; the floor leaves the internal token | 0012, 0006 | S4, S5 |
| R7 | At most one refusal audit record per actor, action and object per minute, with a count | 0008 Z-9, 0025 N-1 | |
| R8 | Every change is still published. A failing message parks its key at once and the chassis retries it on a schedule, so the partition keeps moving | 0011, 0012 N-3, 0024 R-1 | S2 |
| R9 | An exhausted deadline returns 504 and is never retried; 503 is kept for an unavailable dependency. Reported once, where the budget was set | 0009, 0016, 0024 E-3 | X14 |
| R10 | Untrusted headers are stripped once, at the edge. The chassis reads its own headers only on a request with a valid internal token. The edge mints the correlation id | 0006 I-3, 0015 | X5, and most of I18 |

**Left out of R6 on purpose:** the collaboration standard's wording changes. Harry declined to apply them twice before, and they are a draft awaiting approval, not a ruling. The standard is still unedited.

**Still open after these rulings:** I1, I6, I7 and I14 (permission writes, with OUT-5); the encoding of `actor` (I4); I8 to I13, I15 to I17, I19 and I20.

## 8. Rulings on I1 to I20

Harry, 19 Nov: the suggested option for all of them. Each is written into its record with a dated amendment line.

| # | Ruling | Written into |
|---|---|---|
| I1, I6, I14 | Permission writes as one design. Every write carries the version of the aggregate change that caused it, and the permissions service drops an older one. A grant is a direct call after the commit, with the outbox as fallback. The permissions service publishes an event for every grant and revoke | 0008 W-2, W-7, W-8; 0025 N-6 |
| I2, I3, I5, I18 | Already answered by R3, R1, R2 and R10 | |
| I4 | The actor is carried in the CloudEvents auth context attributes `authtype` and `authid`. I checked the names against the specification | 0012 12.1, O-4; 0021 21.1; 0025 U-1 |
| I7 | Calls to platform services use the service's own identity, cached, and do not count against the one-hop limit | 0022 P-7 |
| I8 | A view's owner may check, never write, relations on the owning service's types | 0008 Z-2; 0023 Q-6 |
| I9 | A chassis helper runs a job once per tenant. The tenant list comes from deployment configuration for now | 0021 21.4; 0023 R-2 |
| I10 | A reserved platform tenant for data that belongs to the deployment. The tenant is never optional | 0021 21.2, 21.4 |
| I11 | The registration job uses the deployer's identity. A platform controller turns declarations into infrastructure | 0020 G-4, 20.4 |
| I12 | A deleted view row leaves a tombstone with its version | 0023 Q-3 |
| I13 | A service token's `sub` is the service's own id, marked as a service (RFC 9068) | 0022 22.2, P-5 |
| I15 | The declarations gain a version and five sections | 0020 20.1 |
| I16 | A permission refusal in a message handler is final: dropped with an audit record, not parked, not reported | 0008 W-9; 0012 N-3; 0021 21.3; 0024 E-2 |
| I17 | Gap detection applies to views only. A commit that changed an aggregate and published nothing fails. Data migrations go through a helper | 0012 N-4; 0023 A-6, A-7 |
| I19 | A service's address comes from its name. The hash check runs only before first readiness | 0020 20.3, G-5, G-6 |
| I20 | Stale text fixed, load shedding counted not reported, conformance checks added for 0023 and 0025 | 0003, 0008, 0015, 0018, 0021, 0024 |

**Rulings that landed inside records still marked proposed:** the points above in 0020, 0021 (21.3, 21.4) and 0022 are ruled, but the options around them are not. 0020 parts 20.1 and 20.4, 0021 parts 21.3 and 21.4, and 0022 parts 22.1 and 22.2 still need a ruling as a whole.

**Not done under I20:** two field names for the tenant (waits for the naming work), and how long parked messages are kept (belongs with the lifecycle of personal data, S22).

**The permissions design has now changed twice in two days.** It should still be stressed in OUT-5 before anything is built on it. The Linear issue's text describes the earlier design.
