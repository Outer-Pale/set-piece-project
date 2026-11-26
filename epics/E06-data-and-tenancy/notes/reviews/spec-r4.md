# E06 spec review · round 4

- Reviewer: fresh-context agent, given the spec, rounds 1 to 3, the sources and the stage 2 rubric.
- Round 4 runs past the two-round limit by Harry's instruction "dont ask me keep going" (D-005, D-006).
- Verdict: **PASS** (0 blocking, 5 minor). ID-8's `'none'` exemption checked against checkpoint §4.6 (`none-internal` only in `edge-auth`), §6 step 5, §4.5b and S2.

## Minor (all applied after the verdict)
1. (a) "quoted above" should be "below"; D-002 cited but not quoted. **Applied.**
2. (b) ID-8 should say openly that it narrows M0023 by ruling D-005, and that the `permissions` ground is §4.5b, proposed for OUT-5. **Applied.**
3. (a, c) DB-1: outside `db.tx` a reused connection returns no rows rather than erroring; DB-2 should refuse `''`. **Applied.**
4. (c) K6-1 node path hedged; read it from the image's entrypoint. **Applied.**
5. (c) K6-1 offered `docker run --network container:<id>`, which can't join an exited one-shot. **Removed.**
