# E08 · spec review r3

Reviewer: fresh-context agent, given the spec (r3), reviews r1 and r2, the sources and the stage 2 rubric. 26 Nov 2026.

**Verdict: PASS.** All 15 earlier findings confirmed fixed. Exit criterion identical by string compare. Five minor findings, all accepted and applied to the spec after the pass, with no change to any requirement's meaning beyond what each finding names:

1. R19 and the matrix still said "Q-2". Now "Blocked: OUT-5 acceptance of 4.5b (§2)".
2. M0020 "An open breaker answers with 503 and is reported once, not per call". Added to R7a and E08-7a.
3. C0008 Z-7 (lists use `which()` or `BatchCheck`) and two "Confirm in the walking skeleton" items (p95 under 10 ms; revoke then check denied with `HIGHER_CONSISTENCY`) had no requirement. Added R6a and R5's end-to-end test, and R7e for p95. The floor contextual tuple is listed as excluded, by M0021.
4. R14 (a) and (c) leave how `permissions` writes undecided. Recorded as Q-5.
5. R12 omitted SC S2 E-5 "The response waits for the direct call, up to its own short timeout". Added, with a test.
