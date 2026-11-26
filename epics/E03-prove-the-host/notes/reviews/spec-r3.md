# Spec review · round 3

Reviewer: fresh-context agent, 26 Nov 2026.

VERDICT: PASS

Earlier findings r1-1, r1-2, r1-3, r2-1 and r2-2: all resolved.

Blocking findings: none.

## Non-blocking notes (summary; carried to the plan)

1. Exit criterion matches §6 byte for byte. 2. Traceability complete, nothing out of step.
3. "No trailing newline" applies to every secret file, B-2 checks passwords only.
4. K-3 (c): define the match for `ce_time` and `ce_aggregateversion`; record each rendering.
5. K-3d: one `aggregateid` for the re-snapshot rows (3 partitions).
6. K-6: also probe Connect's `data` IP, so DNS failure can't pass it.
7. K-1 (b): how `spike-check` drives `HarrySurface`; no off-host source at all is "not run", not a K-1 failure.
8. B-6: also grep `Config.Healthcheck`.
9. Risk: `openfga migrate` and Keycloak may need a flag or env var for the DB password; check early, park if B-6 can't be met.
10. A-8: prefer an exec-form check with the Collector binary over a sidecar.
11. I-3: 7-day log/trace retention untested. 12. K-2: passive 5xx path untested.
13. A-1: say whether `./secrets` and `pg/hba.d/*.conf` are removed.
14. Open questions real. 15. Order of A-7/A-8; `monitor` database or role; `connect` needs Create on its internal topics. 16. No master-ADR conflict.
