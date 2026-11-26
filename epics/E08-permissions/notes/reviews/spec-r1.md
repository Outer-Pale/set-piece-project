# E08 · spec review r1

Reviewer: fresh-context agent, given only the spec, the sources and the stage 2 rubric. 25 Nov 2026.

**Verdict: BLOCK** (1 blocking, 8 minor). All nine accepted and fixed in r2 of the spec; none rejected.

1. **Blocking · R7, Q-3.** M0020: "A call to a platform service that every request needs, such as the permission check, has its breaker settings stated explicitly"; the breaker counts network errors and 502/503/504, not 4xx. C0016 16.4 (still stands): at most 2 retries, a 10% retry budget, a bulkhead of 32 per target. Fix: add the requirement, take the values from C0016, narrow Q-3 to the breaker thresholds, add M0020 to the matrix.
2. Minor · R14. The role-check ban applies to all service code (M0022), and the SDK-import ban applies outside the chassis (C0008 Z-4), not only outside `permissions`. Fix: split R14.
3. Minor · R22. C0022 22.3 P-7: calls to a platform service use the service-context token "in any context including a request", cached for 60 s. Fix: widen the Given, add the cache and a request-context test.
4. Minor · R17. The skeleton check is in C0008 "Confirm in the walking skeleton", not M0022. Fix the citation; cite M0022 Decision bullet 4 for the rule.
5. Minor · matrix C0008. Z-2 (declared relations; an undeclared relation fails startup) has no requirement. Fix: add one.
6. Minor · R10 / E08-10. A completed request is replayed and sends no revoke, so the test can't compare two bodies. Fix: fail the first attempt after the revoke, then retry; separately check a replay sends none.
7. Minor · R9 / E08-9. No 428 case. Fix: add it, asserting no call reaches `permissions`.
8. Minor · Q-4. M0021 defines the floor as business logic above the chassis. Fix: settle it with that citation.
9. Minor · Q-1. It is a sequencing fact, not an open question. Fix: move it into §2.

Checked and sound: the exit criterion is word for word; R-5, R-8, R-12, R-15, R-16, P-5 and P-9 are mapped; Q-2 is a real open question; nothing out of step is in the matrix.
