# API Coverage — Kafka Connect REST API (Debezium Connect 3.7) and the Kafka client

> Full coverage by default. Opt-outs are explicit, reasoned decisions.

Kafka Connect REST, as used by `platform/images/init/connector-up.sh` (04-04), `scripts/slot-recovery` (04-17) and the chain tests (04-26, 04-28):

| capability | decision | reason |
|---|---|---|
| GET / (worker health) | INTEGRATE | |
| PUT /connectors/{name}/config | INTEGRATE | |
| GET /connectors/{name}/status | INTEGRATE | |
| POST /connectors/{name}/restart?includeTasks=true&onlyFailed=true | INTEGRATE | |
| PUT /connectors/{name}/stop | INTEGRATE | |
| PUT /connectors/{name}/resume | INTEGRATE | |
| DELETE /connectors/{name}/offsets | INTEGRATE | |
| GET /connectors/{name}/offsets | INTEGRATE | |
| GET /connectors (list) | OPT-OUT | not needed: each container manages only its own connector by name |
| POST /connectors (create) | OPT-OUT | not needed: PUT /config creates or updates idempotently |
| DELETE /connectors/{name} | OPT-OUT | not needed yet: deleting connectors that are no longer generated is P-14, Phase 7 |
| PATCH /connectors/{name}/offsets | OPT-OUT | not needed: the runbook resets offsets with DELETE (design-checkpoint §4.2) |
| PUT /connectors/{name}/pause | OPT-OUT | not needed: KIP-875 offset reset requires STOPPED, so stop is used instead |
| POST /connectors/{name}/tasks/{id}/restart | OPT-OUT | not needed: the connector-level restart with onlyFailed covers failed tasks |
| GET /connectors/{name}/topics, PUT /connectors/{name}/topics/reset | OPT-OUT | not needed: topics come from the generated kafka/init.sh |
| GET/PUT /connector-plugins/{plugin}/config/validate | OPT-OUT | not needed: the generated config is checked by golden tests and on the chain |
| GET/PUT /admin/loggers | OPT-OUT | explicitly out of scope: operational tuning, not a platform guarantee |

`@platformatic/kafka` 2.19.0, as used by `chassis-events` (04-03, 04-13 to 04-20):

| capability | decision | reason |
|---|---|---|
| Consumer: group consume with manual commit | INTEGRATE | |
| Consumer: SASL SCRAM-SHA-512 | INTEGRATE | |
| Consumer: headers as Map<Buffer, Buffer> | INTEGRATE | |
| Producer | OPT-OUT | explicitly out of scope: services never produce; only Connect writes (M0007, design-checkpoint §4.2); tests produce in chassis-events' own test helpers only |
| Admin client | OPT-OUT | not needed: topics, users and ACLs come from the generated kafka/init.sh run by kafka-init |
| Seek / per-partition pause | OPT-OUT | not available in the client (RESEARCH Pitfall 1); the loop is serial instead |
