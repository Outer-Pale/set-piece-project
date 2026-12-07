---
phase: 01-host-and-gateway-proven
plan: 11
status: partial
completed:
where_checked: Claude cloud session with dockerd (scripts/cloud-dockerd); host step (PLAT-02) waits on Harry
---

# 01-11 · The whole exit check from a clean checkout

**Check:** `scripts/spike-check all` in a cloud session, about 11 minutes, saved as `exit-evidence.md`: 147 PASS, 1 FAIL, 2 NOT-RUN. The FAIL was K-2-passive-out (3 errors against a bound of 2); its cause is Kong's async worker events, recorded in 01-03-SUMMARY.md, and the corrected `k2` group passes 5/5 in the rerun at the end of the evidence. The `up-twice` group (A-clean, A-1, A-2, A-3, A-5) passes 10/10: a second `scripts/up` recreates no container and duplicates no database, role, topic, user, ACL, connector, realm object or cluster id.

**NOT-RUN, by design:** B-4-mounts/B-5/B-6 in the `static` group (no containers yet; they pass in the `secrets` group), and K-1b-offhost (needs a device off the host; optional, HARRY-ACTIONS.md step 2).

**Memory (A-6, cloud session, 16 GiB VM):** 15 project containers including the 3 test-overlay ones, 2866 MiB in all. Largest: Connect 751 MiB, Keycloak 724 MiB, otel-lgtm 450 MiB, Kafka 437 MiB, Kong 182 MiB, Postgres 124 MiB. Heaps: Kafka and Connect `-Xmx512m`, Keycloak `-Xmx768m`, Kong 2 workers.

**Open:** roadmap criterion 6, the same `scripts/up` and `stats` group on `harry-msi-server` (HARRY-ACTIONS.md step 1). Status becomes `complete` when `host-stats.txt` is in. Then gate G1.
