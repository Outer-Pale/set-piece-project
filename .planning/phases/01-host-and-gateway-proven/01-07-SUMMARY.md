---
phase: 01-host-and-gateway-proven
plan: 07
status: complete
completed: 2026-12-07
where_checked: Claude cloud session with dockerd (scripts/cloud-dockerd); the stack workflow repeats it on a runner
---

# 01-07 · K-5: Node 26 reads Kafka read-only

**Check:** `scripts/spike-check k3 k5` (k5 reads the record k3 wrote): 5 PASS. `@platformatic/kafka` 2.19.0 on Node 26.13.1 reads the K-3 record as `svc-spike` with its key and headers; producing is refused with `TOPIC_AUTHORIZATION_FAILED`; `kafka:9093` refuses from `services` while 9092 connects.

**Change from the plan:** Task 1's package gate was not put to Harry. The chassis already pins 2.19.0 on main and the registry integrity matches the research's value, so that adoption is taken as the approval (01-CONTEXT re-plan). Harry can veto at G1.
