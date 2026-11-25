# ADR 0016 · Resilience and health

> **Superseded by** master ADRs 0003, 0010, 0020 and 0028, in part. Recorded 25 Nov 2026, in E01 build step 0.
>
> - **No longer stands:** liveness, readiness and start-up probes; releasing a relay lease on drain; and the circuit breaker off by default in 16.4.
> - **Replaced by:** master ADR 0003 and master ADR 0028: a Compose health check on `/readyz`, and draining on SIGTERM. Master ADR 0010: there is no relay. Master ADR 0020: the breaker is on by default for every target. Ruling R-6: what `/readyz` fails on. Ruling R-7: request timeout 15 s (18 s at most), drain 20 s, grace period 30 s.
> - **Still stands:** timeouts, the deadline, a 504 on an exhausted budget, two retries with a budget, and the bulkhead.
> - **Read with:** the E01 design checkpoint, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, sections 1.2, 1.3 (R-6, R-7) and 4.7. Where this record and the checkpoint differ, the checkpoint wins.

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet.
- **Flagged for rework:** 19 Nov 2026. Master ADR 0003 (`docs/adr/`) chose Docker Compose over Kubernetes. It relies on liveness, readiness and start-up probes. Compose has a health check only; draining on SIGTERM still works. Not yet reworked: the text below still describes Kubernetes. Also, master ADR 0010 chose Debezium: there is no relay lease to release on drain. Also, master ADR 0020 (20 Nov) turns the circuit breaker in 16.4 on by default for every target; this record has it off by default.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Amended:** 19 Nov 2026, by Harry's rulings on the second design review: R9, an exhausted deadline is a 504 and is never retried, which answers finding X14.
- **Batch:** 4 (operations and assurance)
- **Chassis packages:** `core` (lifecycle, health, outbound client), `http` (inbound limits)
- **Reversal cost:** Low per setting, high in aggregate. Every service inherits these defaults, and getting them wrong causes outages. The research brief puts them on the day-one list because they are "cheap at birth and tedious to add to N services".

## Context

Each service needs health endpoints, graceful shutdown, protection from overload, and safe outbound calls. ADR 9 already sets the deadline header and the idempotency rules. This ADR sets the mechanics and the numbers.

The reference code had:

| Kept | Gaps |
|---|---|
| `serve()` drain | No real liveness probe |
| Readiness with per-check timeouts | Retried POSTs |
| A deadline on every call | |

### Sources

- **Kubernetes probes.** Liveness "determine[s] when to restart a container". Readiness determines "when a container is ready to accept traffic". "Incorrect implementation of liveness probes can lead to cascading failures." Liveness passes "when the app itself is healthy, but the readiness probe additionally checks that each required back-end service is available" ([probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).
- **Kubernetes termination.** "The Pod's termination grace period countdown begins before the PreStop hook is executed." The native `sleep` preStop handler is stable in 1.34 ([hooks](https://kubernetes.io/docs/concepts/containers/container-lifecycle-hooks/); [KEP-3960](https://www.kubernetes.dev/resources/keps/3960/)).
- **AWS.** "Our best practice is to retry at a single point in the stack." Five layers of three retries multiply load 243 times. A token bucket "allows all calls to retry as long as there are tokens". AWS prefers this to circuit breakers, which "add modal behavior" ([AWS Builders' Library](https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter)).
- **Google SRE.** Propagate one deadline. Shed load early ([SRE book](https://sre.google/sre-book/addressing-cascading-failures/)).

## Decision

### 16.1 Health endpoints

| Endpoint | Checks | Probe | On failure |
|---|---|---|---|
| `/livez` | The process only: the event loop responds within 1 s. **No dependencies** | Liveness: period 10 s, failure threshold 3 | Restart |
| `/readyz` | The process, plus each declared dependency (database, NATS, OpenFGA, JWKS), each with a 1 s timeout. Results are cached for 2 s so probes can't stampede dependencies. Fails while draining | Readiness: period 5 s | Taken out of the Service's endpoints |
| `/startupz` | Passes once config is valid, the migrated schema version matches the code's, and the first dependency checks pass | Startup: up to 60 s | Liveness and readiness wait for it |

The chassis serves these on the service port, outside auth and tenancy. They are never exposed through the edge. Dependencies are declared through `uses: [...]` in `defineService` (ADR 4), so readiness checks exactly what the service uses.

### 16.2 Graceful shutdown

1. The pod spec has `preStop: sleep 5s` and `terminationGracePeriodSeconds: 30`, generated by the chart (ADR 19). The sleep lets the EndpointSlice mark the pod `terminating` and proxies stop routing to it ([EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/)).
2. On SIGTERM:
   - `/readyz` fails.
   - The server stops accepting new connections. In-flight requests get up to 20 s.
   - Consumers stop fetching and nak unfinished messages.
   - The relay releases its lease.
   - Pools close.
   - OTel flushes.
   - The process exits 0.
3. Past the budget, the process exits non-zero and Kubernetes kills it. A second SIGTERM forces exit.

### 16.3 Inbound overload

| Layer | Mechanism |
|---|---|
| Edge | Envoy Gateway `BackendTrafficPolicy` **local** rate limits per route. Global rate limits need Redis ([Envoy Gateway](https://gateway.envoyproxy.io/docs/tasks/traffic/global-rate-limit/)) and wait for a real need. **Envoy retries are off**, because retries happen at one layer only: the chassis client |
| Service: process pressure | `@fastify/under-pressure` returns 503 with `Retry-After` when event-loop delay passes 200 ms or event-loop utilisation passes 0.98 ([under-pressure](https://github.com/fastify/under-pressure)). Thresholds can be tuned per service |
| Service: concurrency | A max-in-flight limit (64 by default) in a chassis `onRequest` hook. Past it, 503 straight away (shed early and cheap). Probes don't count |
| Deadlines | `x-augur-timeout-ms` (ADR 9) becomes the handler's `AbortSignal` and its database `statement_timeout` (ADR 10). No budget left: 504 before any work (ADR 9) |

### 16.4 Outbound calls

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. undici 8 `Agent` (Node 26's fetch engine) plus `cockatiel` 4** | undici is Node's own HTTP client: Node 26 ships undici 8 ([Node 26](https://nodejs.org/en/blog/release/v26.0.0)), already instrumented by OTel. cockatiel 4.0 composes retry (exponential backoff with decorrelated jitter), timeout, bulkhead and an optional breaker ([cockatiel](https://github.com/connor4312/cockatiel)) | cockatiel releases rarely (3.2 to 4.0 took two years). Retry budgets aren't built in, so the chassis adds a token bucket of about 20 lines |
| B. undici's own `RetryHandler` | No extra dependency | Its defaults retry `PUT` and `DELETE` without checking idempotency keys, up to 5 times over 30 s ([RetryHandler](https://github.com/nodejs/undici/blob/main/docs/docs/api/RetryHandler.md)). Too aggressive to use as is |
| C. `p-retry` plus `opossum` | Popular, single-purpose | Two libraries and no bulkhead |

**Decided: A**, as the chassis client `ctx.http(target)`:

| Setting | Default | Why |
|---|---|---|
| Connect timeout | 2 s | undici's default is 10 s |
| Headers and body timeout | The remaining deadline minus 50 ms | undici's default is 300 s |
| Retries | At most 2. Only GET, HEAD and PUT, or anything carrying an `Idempotency-Key` (ADR 9, R-4). Only on network errors, 502, 503 and 504, or 429 with `Retry-After`. Never when the response says `retryable: false`, and never once the caller's own budget is spent. Full jitter | One layer, bounded |
| Retry budget | A token bucket per target: retries may add at most 10% to the call rate | AWS's token-bucket guidance |
| Bulkhead | 32 concurrent calls per target | One slow dependency can't use up the event loop's sockets |
| Circuit breaker | **Off by default.** Opt in per target for external providers, such as model APIs | AWS: breakers "add modal behavior" |
| Egress | Refuses any host not in the service's declared egress list. Enforcing egress by hostname at the network is open (see ADR 1) | Fails fast in development |

### 16.5 Consumers

Partition concurrency is 1, with `MaxAckPending` 1 per partition (ADR 11). Handler time is bounded by a per-subscription timeout (30 s by default). A timeout counts as a failed attempt, leading to retry and then parking.

## Consequences

- **Positive:**
  - Probes have the correct meaning.
  - Rolling deploys drop no requests.
  - Overload sheds early.
  - Retries can't multiply.
  - Every outbound call is bounded.
- **Negative:**
  - The defaults need tuning per service under real load.
  - cockatiel releases slowly.
  - With no breaker by default, a hard-down dependency is detected by timeouts and the retry budget, not by a fast trip.

### Confirm in the walking skeleton

- Cutting the database fails `/readyz` while `/livez` stays green.
- A rolling deploy under load gives no 5xx.
- A deadline of 100 ms stops a slow downstream within about 150 ms.
- Retries stay under 10% at a 50% downstream error rate.
- An undeclared host is refused.

### Revisit when

- Load tests show the defaults are wrong.
- A dependency's failure mode is long hangs. Turn on its breaker.
