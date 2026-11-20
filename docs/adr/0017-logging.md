# ADR 0017 · Logging, exception reports and audit records

## Status

- **Status:** Accepted, 20 Nov 2026. R-17.8 is the owner's ruling of 20 Nov 2026: the audit trail is built from audit records.
- **Level:** Convention. The mechanisms belong to the chassis; this record fixes what they must guarantee.
- **Serves:** S-2, S-13, S-15 · **Within:** C-1
- **Reversal cost:** Low for the logging library. Medium for the field names and event codes, because alerts and searches are built on them.
- **Chassis records affected:** 0015, 0024, 0025 (no change in design; transport details follow ADRs 0003, 0006, 0007 and 0010).

## Context

Three kinds of record answer different questions and are trusted to different degrees. Mixing them makes each worse: an audit trail built from logs loses records when a log line is dropped, and logs kept to audit standards are too expensive to write freely.

| Kind | Question it answers | May a record be lost? |
|---|---|---|
| Operational logs | What happened in this request? | Yes. They are for finding faults |
| Exception reports | Is this the same failure as before, and did the fix hold? | Rarely |
| Audit records | Who did what? | No |

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| One stream of logs for everything, audit included | One thing to build | A dropped log line is a lost audit record, and audit standards make every log line expensive |
| A separate product for each of the three | Each tuned for its job | Three pipelines to run on one host |
| **Logs and exception reports on one pipeline; audit built from audit records in the outbox** | Two mechanisms the platform already has. An audit record exists exactly when its change commits | Three ideas to keep apart in the chassis |
| For the audit trail: the chassis writes an audit record, envelope only, in the change's own transaction for each type a service declares accountable, and the audit store reads only those | The audit store no longer receives every service's state. No consumer reads every type, and event topics could be compacted. It starts with what S-15 measures, changes to access, and the audited reads of R-17.9 | A second outbox row for each accountable change, a declaration of what is accountable, and a change that nobody declared leaves no record. Chosen by the owner's ruling on 20 Nov 2026 |
| For the audit trail: one consumer that reads every event of every type | Nothing has to be declared accountable, and nothing is missed | The audit store receives every service's state, and no event topic could ever be compacted. Set aside by the owner's ruling |

## Decision

**The three are kept apart.** Logs and exception reports share one pipeline (ADR 0016). The audit trail is built from audit records, which leave by the outbox with the change, never from logs.

### Rules

| ID | Rule |
|---|---|
| R-17.1 | Every service writes structured JSON to standard output, through the logger the chassis provides. Nothing writes log files, and no service creates its own logger |
| R-17.2 | Every line carries `time`, `level`, `msg`, `service`, `tenant`, `trace_id`, `span_id`, `correlation_id`, and `event`: a stable code for anything an alert is built on. `tenant` is empty on a line written before a caller has been verified |
| R-17.3 | The correlation id names one business operation from start to finish, including a saga step days later. The gateway mints it for a request from outside and never trusts one a caller sends. A handler copies it from the message it is handling |
| R-17.4 | Secrets, personal data and the content of people's work are removed from log lines and from span attributes, not masked: the authorization and cookie headers, every declared secret, query text with values in it, the query string of a request in a service's own spans and logs as well as the gateway's, and any field a service marks as personal data or as content. The chassis never writes a request body, a response body or a message's payload to telemetry, so marking covers only what a service chooses to log. The products are set the same way: Postgres logs no row values with its errors, and the gateway logs no query string. A piece of work appears in telemetry by its id only, because the telemetry screens are not behind a permission check (S-2) |
| R-17.5 | An exception report is one log line at `error` level, for an unexpected failure only: a 5xx response, a failed message handler or saga step, an uncaught error. A refused request is counted, not reported. Neither is a 503 answered by an open breaker: the breaker is reported once, when it opens (ADR 0020, R-20.2) |
| R-17.6 | An exception report carries a fingerprint that groups the same failure, and no request body, message payload or secret. A person appears only as an opaque id. A failing message is reported on its first failure and when its retries run out |
| R-17.7 | Reporting never fails a request |
| R-17.8 | **The audit trail is built from audit records.** The chassis writes an audit record in the transaction of each change that a service declares accountable (ADR 0015, R-15.2), so a record exists exactly when the change committed (S-15). A grant or a revoke is always accountable, and its record names who made it (ADR 0022, R-22.13). A record holds who did it, what kind of change it was, which thing it concerned, the tenant, the time and the correlation id, all set by the chassis, and nothing of the thing's state, so reading the trail shows nobody's work. A change that nobody declared accountable leaves no record. The audit store reads audit-record topics and no other. It is a consumer of history (ADR 0007, R-07.7): it starts from the earliest record, keeps every record it receives, and drops only a repeat of a message id (ADR 0010, R-10.5). A record that arrives from a topic that is not its writer's is kept apart as an anomaly, with an alert (ADR 0025, R-25.4), and one it has to discard leaves a record of the gap, and an alert |
| R-17.9 | Something that changes nothing but must be accountable is written as an audit record through the outbox: a refused permission check, and a read on a route the service declares as audited (ADR 0015). Refused checks are limited as ADR 0022, R-22.13 states |
| R-17.10 | A request with a bad or missing token is logged, not audited: it has no verified tenant or person |

## Consequences

- **Positive:**
  - One shape of log line across the platform, searchable by tenant, trace or business operation.
  - Failures are grouped and followed without a second pipeline.
  - Accountability does not depend on logs.
- **Negative:**
  - Three mechanisms to understand.
  - The actor on an event is written by the service that publishes it. The audit trail is as trustworthy as that service (ADR 0029, R-29.11).
  - The field names and event codes become a contract once alerts are built on them.
- **Implementation note.** Fastify ships with the pino logger and gives every request a child logger. The chassis configures that logger; it adds no logging plugin.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-17.1 | R-17.1, R-17.2: every line a service writes during its smoke test is JSON and has the required fields | Conformance test, per service | Block |
| FF-17.2 | R-17.4, R-17.5, R-17.6, R-17.7: a request carrying a known secret, an authorization header, a marked personal field, a marked content field, and a body with an unmarked known string leaves none of them in log output, in a span or in an exception report; a write that the database refuses leaves no row value in the log store, and a request with a query string leaves none in the gateway's log; a refused request raises no report; and a failing reporter does not fail the request | Conformance test, per service; a test on the walking skeleton for the database's own log | Block |
| FF-17.3 | R-17.1: no `console.*` and no logger import outside the chassis | Lint rule, on every pull request | Block |
| FF-17.4 | S-15, R-17.8, R-17.9, R-17.10: a committed change that is declared accountable has exactly one audit record naming the actor, and a rolled-back one has none; a grant or a revoke leaves one, naming the person, or the service where no person asked; the record holds no field of the thing's state; a refused permission check leaves an audit record; a request with a bad token leaves a log line and no audit record | Conformance test on the outbox, per service | Block |
| FF-17.5 | R-17.3: a correlation id sent by an outside caller is replaced at the gateway | Gateway test | Block |

### Open questions

- Which exception tracker and which audit store the platform runs, and who is told.
- When the audit consumer first runs. It starts from the earliest record a topic still holds (R-17.8), and topics are kept fourteen days, so anything older than that at its first run is not in the trail. A table on the shared Postgres would do for a first version.
- Who may read the audit trail. Its envelopes name who did what to which thing, which S-2 hides for a project's work, so reading a record will need the viewing relation on its subject or an audit relation on the tenant. It is settled with the store.
- What may be logged about a person, and how long logs are kept. This is part of the personal-data question in the README.

### Revisit when

- Any of chassis ADRs 0015, 0024 or 0025 changes one of these guarantees.
