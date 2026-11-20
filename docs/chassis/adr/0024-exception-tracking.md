# ADR 0024 · Exception tracking

## Status

- **Status:** Proposed, 19 Nov 2026. Accepted in drafting on 19 Nov 2026: Harry ruled the pattern, 24.1 and 24.2, then accepted 24.3 to 24.6 as drafted. Not final, because the whole chassis design is work in progress.
- **Amended:** 19 Nov 2026, by Harry's rulings on the second design review: R9, an exhausted deadline is reported once, where the budget was set; R4, the context kinds use ADR 0021's names; R8, a message is reported on its first failure and when its retries run out.
- **Amended:** 19 Nov 2026, by Harry's rulings on the independent review: I20, three corrections: a report does not depend on the Collector; load shedding is counted, not reported; the caller id follows ADR 0015's rule. I16, a refusal in a message handler is not reported.
- **Batch:** 5 (cross-cutting, from the 18 Nov review)
- **Chassis package:** `@outer-pale/chassis-core`
- **Reversal cost:**
  - Low for the transport. The chassis is the only code that reports.
  - Medium for what counts as an exception and how reports are grouped, because alerts and triage habits build on them.

## Context

ADR 0015 gives every service logs, traces and metrics. Those answer "what happened in this request". They do not answer "is this the same failure as yesterday's, when did it first appear, and did the fix hold". No record covers that.

Harry's direction (19 Nov 2026) is the [Exception tracking](https://microservices.io/patterns/observability/exception-tracking.html) pattern: "Report all exceptions to a centralized exception tracking service that aggregates and tracks exceptions and notifies developers."

Two things shape the details:

- **Most errors a service returns are not failures.** A refused request (invalid input, no permission, a version conflict) is the service working as designed. Reporting those would bury the real failures and teach people to ignore notifications.
- **The chassis already catches every error.** It owns the HTTP handler wrapper (ADR 0005), the problem responses (ADR 0009), the message handler (ADR 0012), saga and job steps (ADR 0013) and the process lifecycle (ADR 0016). Services need write no reporting code.

Three questions are **not** decided here, because they are a level above the chassis: which tracking service the platform runs, who is notified, and whether reports ever leave an organisation's own deployment.

### Decision drivers

1. Every unexpected failure is reported once, with enough context to find its trace
2. Services write no reporting code and import no tracker
3. No personal data or secret leaves the service in a report
4. A tracker that is down never fails a request
5. The tracker can be changed without touching services

## Decision

### 24.1 What is reported

**Decided (Harry, 19 Nov 2026): only unexpected failures.**

| Rule | Detail |
|---|---|
| E-1 | **Reported:** an error that becomes a 5xx response; a message handler, saga step or job step that fails; an uncaught error or unhandled promise rejection in the process A 503 from load shedding (ADR 0016, 16.3) is counted, not reported one by one: overload is seen in the metrics |
| E-2 | **Not reported:** an error the chassis maps to a 4xx problem response (ADR 0009 9.2), such as invalid input, 401, 403, 404, 409, 412 and 422. These are counted in the HTTP metrics (ADR 0015) A message dropped because a permission check refused it is not reported either (ADR 0008, W-9) |
| E-3 | A dependency being unavailable (a 503 from the chassis, ADR 0008 Z-5) is reported, because someone has to act on it. An exhausted deadline (a 504, ADR 0009 9.6) is reported once, by the service that set the budget, and not by the services it passed through |
| E-4 | A service may mark one of its own error classes as expected or unexpected. The default follows the response status |

### 24.2 How a report leaves the service

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. Through OpenTelemetry: the chassis records the exception as a log record with the standard exception attributes, and it travels on the existing pipeline** | No vendor code in any service. One pipeline to run and secure. The platform can route to any tracker, or change it, in the Collector. The convention is stable ([exceptions in logs](https://opentelemetry.io/docs/specs/semconv/exceptions/exceptions-logs/)). Logs are not sampled, so no report is lost to sampling | Grouping and "first seen" depend on the backend the platform picks |
| B. A tracker's own SDK inside the chassis, such as Sentry's | Rich grouping, release tracking and notifications out of the box | Every service is tied to one vendor. A second outbound path from every pod. Support for Node 26 is not confirmed |
| C. Logs only, with the stable `event` code | Nothing to add | No grouping across requests, and no record of when a failure first appeared or returned. This is today's gap |

**Decided (Harry, 19 Nov 2026): A.**

| Rule | Detail |
|---|---|
| X-1 | The chassis writes one log record per exception, at `error` level, with `exception.type`, `exception.message` and `exception.stacktrace`, the stable `event` code, and the trace and span ids. The exact form follows the semantic-conventions version the chassis pins |
| X-2 | The record goes to stdout like every other log line (ADR 0015), and the Collector forwards it. A crash therefore still leaves its report |
| X-3 | The chassis also sets the active span's status to error, so the trace shows where it failed. It does **not** record the exception as a span event: OpenTelemetry has deprecated that form in favour of logs ([exceptions on spans](https://opentelemetry.io/docs/specs/semconv/exceptions/exceptions-spans/)) |
| X-4 | Only `@outer-pale/chassis-core` reports exceptions. Lint rule: no tracker SDK import in service code |

### 24.3 What a report carries, and how reports are grouped

| Rule | Detail |
|---|---|
| C-1 | Every report carries the service name and version, the tenant, the trace id, the stable `event` code, and the kind of context it was caught in: request, message, job or system (ADR 0021, 21.2) |
| C-2 | It carries the correlation id (ADR 0015) |
| C-3 | The chassis adds a fingerprint: the error class, the `event` code and the first stack frame inside the service's own code. Reports with the same fingerprint are one failure. The attribute's name waits for the naming work |
| C-4 | The caller is recorded as an opaque id only, never a name or an email address, and only where the service's declarations allow the user id in telemetry (ADR 0015) |

### 24.4 Scrubbing

| Rule | Detail |
|---|---|
| S-1 | A report never contains a request or response body, a message payload, or a header outside a short allow-list |
| S-2 | Secrets never appear, by the same mechanism that keeps them out of logs (ADR 0014) |
| S-3 | The exception message is truncated to a fixed length. Services are told, by a lint rule where possible, not to put user-entered text in error messages |

### 24.5 Retries

| Rule | Detail |
|---|---|
| R-1 | A message that fails is reported on its first failure and again when its retries run out and it stays parked. The retries between are counted, not reported (ADR 0011 allows five attempts) |
| R-2 | An outbound call that is retried is reported only if the last attempt fails (ADR 0016) |

### 24.6 When things fail

| Rule | Detail |
|---|---|
| F-1 | Reporting never blocks or fails a request. The report is a log line on stdout (X-2), so it does not depend on the Collector being reachable; a stopped Collector delays reports and does not lose them |
| F-2 | On an uncaught error the chassis records the exception, flushes for at most 2 seconds, then exits non-zero (ADR 0001, runtime contract) |

## Consequences

- **Positive:**
  - One place catches and reports. Services cannot forget to.
  - Refused requests do not drown real failures.
  - The tracker is a platform choice that can change without a chassis release.
  - A report always leads to its trace.
- **Negative:**
  - The quality of grouping and notification depends on a tracker that is not yet chosen.
  - Reports depend on the Collector reading container logs. If that is down, the report exists only in the pod's own log.
  - The fingerprint is the chassis's own design and will need tuning.
  - Deciding what is "unexpected" by response status will sometimes be wrong. E-4 is the escape.
- **Changes to other records, made on 19 Nov 2026:** ADR 0015 15.1 (the exception log record and its fields); ADR 0018 (a conformance check and the lint rule).
- **Parked for the level above:** which tracking service the platform runs; who is notified and how; whether reports ever leave an organisation's deployment, which is a consent and privacy decision.

### Confirm in the walking skeleton

- A handler that throws produces one report, and its trace id finds the trace.
- A request refused with 403 or 422 produces no report.
- A message that fails all five attempts and stays parked produces two reports, not five.
- A report contains no request body and no secret.
- With the Collector stopped, requests still succeed.
- An uncaught error is reported before the process exits.

### Revisit when

- The chosen tracker cannot group well from OpenTelemetry data. Reconsider option B, behind the chassis.
- OpenTelemetry changes how exceptions are recorded again. Follow the pinned version.
- Reports are to be sent outside a deployment. Decide consent first.
