# ADR 0020 · Circuit breaker on calls to other services

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry. One reading is assumed: see "Assumed" below.
- **Reversal cost:** Low. The breaker lives in the chassis's outbound client, so turning it on, off or retuning it is a setting.

## Context

When one service calls another that is slow or failing, the caller's requests pile up waiting, and the failure spreads backwards through the platform. The [circuit breaker](https://microservices.io/patterns/reliability/circuit-breaker.html) pattern stops that. The caller makes the call through a proxy, and in the pattern page's words, "When the number of consecutive failures crosses a threshold, the circuit breaker trips, and for the duration of a timeout period all attempts to invoke the remote service will fail immediately." After the pause the breaker lets a few calls through to see whether the service has recovered.

Chassis ADR 0016 already guards outbound calls in four other ways: short timeouts, a deadline passed along with each request, at most two retries within a retry budget, and a limit of 32 concurrent calls per target. It includes a circuit breaker and leaves it **off by default**, to be turned on per target for outside providers. Its reason is from AWS's guidance: a breaker adds a second mode of behaviour that is hard to test, and the other four guards already bound the damage.

## Decision

**Calls from one service to another go through a circuit breaker,** in the chassis's outbound client. There is one breaker per target service.

### Assumed

The pattern as you quoted it applies to every remote call, so this record takes it as **on by default** for every target. The other reading keeps the chassis record's position: available, and switched on per target. Say so if you meant that.

## Consequences

- **Positive:**
  - A failing service is cut off quickly, and its callers fail fast instead of queueing.
  - The failing service gets room to recover, because callers stop sending it work.
  - A breaker opening is a clear signal for a metric and an alert (ADR 0018).
- **Negative:**
  - **A second mode of behaviour.** With the breaker open, a caller behaves differently from normal, and that path must be tested for every call.
  - **Each caller must say what it does when the breaker is open:** fail the request, use a default, or serve older data from a read model (ADR 0011).
  - On one host with few replicas, a short blip can open a breaker and turn a brief slowdown into a longer outage for that path. The thresholds need care.
  - Thresholds are guesses until there is real traffic.
- **Against the chassis records:** a small deviation. Chassis ADR 0016 (part 16.4) has the breaker off by default; under the reading above it is on by default. Nothing else in that record changes: timeouts, deadlines, retries, the retry budget and the concurrency limit all stay, and the breaker sits with them in the same client.

### Fastify: the plugin with this name is not the right tool

| Package | What it does | Use here |
|---|---|---|
| `@fastify/circuit-breaker` (4.0.4, Oct 2026) | "A low overhead circuit breaker for your routes." It guards a route **on the server**: after a number of failures that route answers with an error at once | **No.** The pattern is about calls **going out** to another service. This plugin guards calls coming in |
| `cockatiel` (4.0.0, May 2026) | A resilience library with retry, timeout, concurrency limit and circuit breaker, composed together | **Yes.** Chassis ADR 0016 already chose it for the outbound client, so the breaker is switched on, not added |
| `opossum` (10.0.0, Jun 2026) | A circuit breaker by itself | Not needed. It would be a second library beside cockatiel |

So nothing new is installed. The breaker is already in the chassis's design, and this record changes its default.

### Rules that follow

- The breaker counts the same failures the retry rule does: network errors and 502, 503 and 504 responses. A refused request (a 4xx) is not a failure of the target.
- An open breaker answers with 503 and is reported once, not per call (chassis ADR 0024).
- A call to a platform service that every request needs, such as the permission check, has its breaker settings stated explicitly, because opening it stops everything.

### To confirm before building on it

- Starting thresholds: the failure rate, the number of calls it is measured over, and the pause before trying again.

### Revisit when

- Breakers open on short blips more often than they prevent a real pile-up. Return to off by default, as in the chassis record.
