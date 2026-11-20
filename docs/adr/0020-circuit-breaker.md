# ADR 0020 · Circuit breaker on calls to other services

## Status

- **Status:** Accepted, 20 Nov 2026
- **Level:** Convention. The breaker lives in the chassis's outbound client; this record sets its default.
- **Serves:** none. S-4 is met by ADR 0022, R-22.4 without it · **Within:** C-3, C-4
- **Reversal cost:** Low. Turning it on, off or retuning it is a setting.
- **Chassis records affected:** 0016, part 16.4 (the breaker was off by default; it is now on by default).

## Context

When one service calls another that is slow or failing, the caller's requests pile up waiting and the failure spreads backwards. The [circuit breaker](https://microservices.io/patterns/reliability/circuit-breaker.html) stops that: after a threshold of failures the breaker opens, and calls fail at once until a pause has passed and a few trial calls succeed.

The outbound client already has four other guards: short timeouts, a deadline passed along with each request, at most two retries within a retry budget, and a limit on concurrent calls per target.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| Off by default, on per target | One fewer mode of behaviour to test. The other four guards already bound the damage | A failing internal service keeps receiving calls up to the concurrency limit |
| **On by default for every target** | A failing service is cut off quickly and given room to recover. An open breaker is a clear signal | A second mode of behaviour on every call path. On one host a short blip can open a breaker and lengthen an outage |

## Decision

**Calls from one service to another go through a circuit breaker in the chassis's outbound client, on by default.** There is one breaker per target service.

### Rules

| ID | Rule |
|---|---|
| R-20.1 | The breaker counts what the retry rule counts as failure: network errors, timeouts and 502, 503 and 504 responses. A refused request (4xx) is not a failure of the target |
| R-20.2 | An open breaker answers 503 with a retry hint, and is reported once when it opens, not once per call |
| R-20.3 | Every caller states what it does when the breaker is open: fail the request, use a default, or serve older data from a read model (ADR 0011) |
| R-20.4 | A call that every request depends on, such as the permission check (ADR 0022), has its breaker settings stated explicitly. Open means the request fails, never that it is allowed: the caller gets 503 with a retry hint (ADR 0022, R-22.4) |
| R-20.5 | Breaker state is a metric, and an open breaker is an alert condition (ADR 0018) |
| R-20.6 | The breaker applies to outbound calls only. It is not a guard on incoming routes |
| R-20.7 | A service calls another service only through the chassis's outbound client |

## Consequences

- **Positive:**
  - Callers fail fast instead of queueing behind a failing service.
  - The failing service stops receiving work while it recovers.
- **Negative:**
  - The open state is a second path that must be tested for every call.
  - Thresholds are guesses until there is real traffic.
  - With one instance of each service on one host, most failures are the whole target being down, where a timeout and a breaker differ little.
- **Implementation note.** `cockatiel` provides retry, timeout, bulkhead and circuit breaker and composes them ([cockatiel](https://github.com/connor4312/cockatiel)); the chassis record already chose it for the outbound client. `@fastify/circuit-breaker` guards incoming routes and is not the tool for this pattern.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-20.1 | R-20.1, R-20.2, R-20.5, R-20.6: against a stub target that fails, the breaker opens at the threshold, answers 503 without calling, and closes after the pause; 4xx responses never open it; its state is a metric; and no incoming route is guarded by it | Chassis unit and integration tests, on every chassis pull request | Block |
| FF-20.2 | R-20.3: every declared outbound call (ADR 0015) names its behaviour when open | Script over the generated declarations | Block |
| FF-20.3 | R-20.4, S-4: with the permission engine stopped, a request that needs a check is refused, and none is allowed through | Conformance test, per service | Block |
| FF-20.4 | R-20.7: outbound HTTP goes only through the chassis's client | Lint rule: no `fetch`, `undici` or `http.request` outside the chassis | Block |

### Open questions

- Starting thresholds: the failure rate, the number of calls it is measured over, and the pause.

### Revisit when

- Breakers open on short blips more often than they prevent a pile-up. Return to off by default.
