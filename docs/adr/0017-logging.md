# ADR 0017 · Logging, exceptions and audit

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry, who asked for the logging design in the chassis records to be carried through as it stands.
- **Reversal cost:** Low for the logging library. Medium for the field names and the stable event codes, because alerts and searches are built on them.

## Context

Harry ruled on logging over 19 Nov in three chassis records: operational logs and the correlation id (chassis ADR 0015), exception tracking (chassis ADR 0024) and audit logging (chassis ADR 0025). This record brings those rulings up to the platform level in one place. It decides nothing new. Where it and a chassis record differ, that is a mistake in this record.

The three are kept apart on purpose, because they answer different questions and are trusted to different degrees:

| Kind | Question it answers | May a line be lost? |
|---|---|---|
| Operational logs | What happened in this request? | Yes. They are for finding faults |
| Exception reports | Is this the same failure as before, and did the fix hold? | Rarely |
| Audit records | Who did what? | No |

## Decision

### Operational logs (chassis ADR 0015)

- **Every service writes structured JSON to standard output,** in every environment. Nothing writes log files.
- **The Collector reads each container's output** and forwards it (ADR 0016). A service that crashes still leaves its last lines.
- **Every line carries the same fields:** `time`, `level`, `msg`, `service`, `tenant`, `trace_id`, `span_id`, `correlation_id`, and `event`, a stable code for anything an alert is built on.
- **The correlation id** names one business operation from start to finish, including a saga step days later. The gateway mints it for every request from outside and never trusts one a caller sends. Work that starts inside the platform mints its own. A handler copies it from the message it is handling.
- **Secrets and personal data are removed, not masked:** the authorization and cookie headers, every declared secret, and any field a service marks as personal data.
- **Services do not create their own logger.** The chassis provides one, so every service logs in one shape.

### Exception reports (chassis ADR 0024)

- **Only unexpected failures are reported:** an error that becomes a 5xx response, a failed message handler or saga step, and an uncaught error. A refused request, such as invalid input or no permission, is the service working and is counted, not reported.
- **A report is one log line at `error` level,** with the standard exception fields, the stable event code, the trace and correlation ids, and a fingerprint that groups the same failure. It travels the same way as every other log line.
- **Reports carry no request body, message payload or secret.** A person appears only as an opaque id.
- **Retries do not multiply reports.** A failing message is reported on its first failure and when its retries run out.
- **Reporting never fails a request.**

### Audit records (chassis ADR 0025)

- **The audit trail is not built from logs.** It is built from the events every service already publishes, because a record must exist exactly when the change committed.
- **Every event says who caused it,** as an opaque id, set by the chassis and never by the service.
- **Things that change nothing,** such as a refused permission check or a read of sensitive data, are written as audit records of their own, through the outbox.
- **A request with a bad or missing token is logged, not audited,** because it has no verified tenant or person to record.

## Consequences

- **Positive:**
  - One shape of log line across the platform, searchable by tenant, trace or business operation.
  - Failures are grouped and followed without a second pipeline.
  - Accountability does not depend on logs, which can be dropped.
- **Negative:**
  - Three mechanisms to understand, even though two share a pipeline.
  - The field names and event codes become a contract once alerts are built on them.
- **Against the chassis records:** no deviation, by design. Later decisions in this folder change how four details are carried, not what they are:

| Detail | Chassis record says | Now |
|---|---|---|
| Where audit records travel | Their own streams on NATS | Their own topics on Kafka (ADR 0007), published by Debezium (ADR 0010) |
| How the Collector runs | A Kubernetes operator | One container on Docker Compose (ADR 0003) |
| Who strips untrusted headers and mints the correlation id | "The edge" | Kong, with the platform's `edge-auth` service (ADRs 0006 and 0012) |
| Where a refusal's audit bound is declared | The registry | The generated declarations files (ADR 0015) |

### Fastify: the logger is already built in

Fastify ships with a logger, pino, and every request gets its own child logger. The chassis does not add a logging plugin. It configures the one Fastify already has: the fields above, the redaction rules, and the link to the trace. That is why no service creates a logger of its own. No extra plugin is needed, and adding one would give two loggers.

### Still open

Carried over from the chassis records, not decided here:

- **Which exception tracker and which audit store** the platform runs, and who is notified.
- **What may be logged about a person, and how long logs are kept.**
- **Two names for the tenant field** (`tenant` in logs, another on spans), waiting for the naming work.
- **The name of the header** that carries the correlation id between services.

### Revisit when

- Any of the three chassis records changes. This record follows them.
