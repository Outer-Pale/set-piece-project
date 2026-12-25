# ADR 0029 · Alerting

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry, on my recommendation: Grafana alerting, plus one check from outside the host.
- **Reversal cost:** Low. Alert rules are files, and where they are evaluated can change without touching a service.

## Context

Metrics, logs and exception reports are only useful if a problem reaches a person. Until now neither set of records said how: chassis ADR 0015 left the alerting path undecided, and so did ADR 0018.

One fact shapes the choice. Everything runs on one host (ADR 0003). Anything on that host that sends alerts stops working when the host does, which is the failure most worth hearing about.

### Options considered

| Option | What it means | Trade-off |
|---|---|---|
| **A. Grafana alerting** | Alert rules are defined in Grafana, which already runs for dashboards (ADR 0018) | Nothing extra to run. Dies with the host |
| B. Prometheus Alertmanager | A separate service for grouping, silencing and routing alerts | One more container. More control than is needed yet. Dies with the host |
| C. A hosted alerting service | An outside service receives alerts and notifies you | Works when the host is down. An outside dependency, usually paid |

## Decision

- **Alerts are defined and sent by Grafana.**
- **One check runs from outside the host** and reports when the platform cannot be reached. It is the only alert that survives the host failing.
- **Alert rules are files in the repository,** reviewed like code.
- **Every alert names what is wrong and what to do.** An alert nobody can act on is removed.

The alerts that exist from the first day, because other records already depend on them:

| Alert | Why | From |
|---|---|---|
| The platform cannot be reached from outside | The host or the gateway is down | This record |
| A Debezium connector has stopped, or its replication slot is growing | Postgres keeps its change log and the disk fills | ADR 0010 |
| Messages are parked | Work has failed and is waiting for a person | Chassis ADR 0012 |
| A read model is staler than its stated limit | Screens are showing old data | Chassis ADR 0023 |
| A circuit breaker is open | A service cannot reach another | ADR 0020 |
| A service's error rate or response time is past its target | The service-level targets | ADR 0018 |
| Disk space is low | Postgres, Kafka and MongoDB all store data on one host | This record |

## Consequences

- **Positive:**
  - Nothing new to run for alerting.
  - The failure that takes everything down is still reported.
  - The first alerts are the ones the design already knows it needs.
- **Negative:**
  - If Grafana or the metric store is down while the host is up, only the outside check still works.
  - Grafana's alerting is less capable at grouping and silencing than a dedicated service.
  - With one person to notify, there is no on-call rota. An alert at night waits until it is seen.
- **Against the chassis records:** it fills a gap. Chassis ADR 0015 left alerting undecided. Nothing is reversed.
- **Fastify:** no plugin applies. Alerting reads metrics and logs after they have left the services.

### Still open

- Which outside check to use, and where notifications are sent: email, a chat channel or a phone.
- Thresholds for each alert, which need real measurements.

### Revisit when

- Alerts are noisy or arrive in floods. Move to a dedicated alerting service.
- More than one person needs to be notified.

### Note, 25 December 2026

The build plan Harry approved on this date answers the first item under "Still open". Grafana sends its alerts to Harry by email. The outside check is a hosted uptime checker that requests the sign-in address. The product and the thresholds are still to be chosen. This note does not change the decision.
