# E04 · Spec review · round 3

Reviewer: a fresh-context agent, given only the spec, the sources, rounds 1 and 2, and the stage 2 rubric. 26 Nov 2026.

VERDICT: PASS

ROUND 2 FINDINGS: all 9 resolved.

NEW FINDINGS (all minor, applied after the review):
1. REQ-2.7 — proving the workflow on the base image through a chassis-repo caller is not in a source. — Fix: mark it a spec choice for step 2's test mechanics.
2. REQ-3.3 / REQ-3.12 — §3.4 gives the template `Dockerfile` an exec-form `HEALTHCHECK`; no requirement covers it. — Fix: add it to REQ-3.3.
3. REQ-3.11 — `/livez` has no test. — Fix: `/livez` stays 200 while `/readyz` is 503 during the drain.
4. REQ-4.10 — `camelCase` and RFC 3339 UTC have no test. — Fix: a Spectral rule.
5. §4 "Left out on purpose" — step 8 for the setter's report cites no source. — Fix: cite §5 row 21 (outbound client) and §6 step 8.

Also checked and correct: exit criteria word for word; every §6 Implements item and §5 rows 2, 3, 4, 21, 25, 26, 28, 29, 30, 31, 35, 38, R-1, R-6, R-7, P-3, P-12 in the matrix; no unmapped row; nothing out of step; quotes match; no master-ADR conflict; Q-1 to Q-8 real and not guessed.
