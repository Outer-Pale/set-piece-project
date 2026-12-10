---
phase: 06-failure-behaviour-and-alerts
plan: 13
status: complete
completed: 2026-12-08
linear: OUT-341
---

# 06-13 summary

`platform/e2e/resilience/alerts.test.ts` causes each Phase 6 condition on the stack and polls Grafana's rules API until the rule is `firing`, then until it clears (SC-5, OPS-02). Both tests passed in run 48173422258 (head 2175227):

- **Breaker open and Consumer lag** (181 s): stop `permissions` and make 120 creates, each 201. Each create's direct grant call fails, so sample's breaker to `permissions` opens. Each create's grant command waits unread on `cmd.permissions`, so the lag rises above 100. Both alerts fire. Once `permissions` is back and one create succeeds, both clear.
- **Replication slot lag** (409 s): recreate Postgres with the test-only 64 MB slot override, stop Connect, and write about 30 MB to sample's database. The alert fires. Dropping the table and starting Connect again clears it, once Debezium has flushed its offsets.

Each test first waits for its rules to be quiet, so a rule left firing by an earlier step cannot pass it (agent review). Permissions is restarted in a `finally`, and `afterAll` drops `drill_wal`.

Deviations:

- Consumer lag is caused by stopping `permissions`, whose `cmd.permissions` subscriber stops reading, instead of `sample-sink`. One stop causes both conditions.
- It reads `/api/prometheus/grafana/api/v1/rules` for each rule's state, as spike-check O-3 does, rather than `.../alerts`.
- The slot test has a 600 s limit. Firing is allowed `for` (1 m) + 2 evaluations (40 s) + one export (15 s) + 30 s. Clearing is allowed 300 s, for Connect to start and Debezium's 60 s offset flush.
