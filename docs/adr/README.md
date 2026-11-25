# Master architecture · decision records

These records are the architecture decisions for the whole platform. They sit above the chassis records in `docs/chassis/adr/`, which decide the shared library every service is built on.

- **Format:** Status, Context, Decision, Consequences, as in the chassis records.
- **Numbering:** this folder has its own numbers, starting at 0001. A chassis record is always written as "chassis ADR 0001" here, so the two series are not confused.
- **When the two disagree, this folder wins,** and the chassis record is reworked. Each record here lists the chassis records it affects.
- The check scripts in `scripts/` read the chassis records only. They do not read this folder.

## Not yet decided

Kept open on purpose by Harry, or still waiting for a decision. Updated 20 Nov 2026.

| Topic | State |
|---|---|
| Personal data: what is stored about a person, for how long, and how it is erased | Open, by Harry's choice |
| Backup and recovery for Postgres, Kafka, MongoDB and Keycloak | Open, by Harry's choice |
| How the browser signs in and holds its session | Open; see ADR 0024 |
| The permissions write path | Under review in Linear issue OUT-5; see ADR 0022 |
| Whether the host can carry every container chosen so far | Not measured |
| Whether Debezium can write every envelope attribute as a Kafka header | To confirm; see ADR 0025 |
| Whether the open-source edition of Kong health-checks its upstream instances | To confirm; see ADR 0028 |
| How a release reaches the host, and how a migration is ordered against a deploy | Open; see ADR 0027 |
| Which outside check reports that the host is down, and where notifications go | Open; see ADR 0029 |
