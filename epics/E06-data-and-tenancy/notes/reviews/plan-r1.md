# E06 plan review · round 1

- Reviewer: fresh-context agent, given the plan, the spec, the sources and the stage 4 rubric.
- Verdict: **BLOCK** (2 blocking, 9 minor). All 34 spec ids traced to issues; nothing out of step.

## Blocking
1. (b) Issue 3 needed issue 4: MG-3's `/readyz` check and MG-7's test live in `readiness.test.ts`. **Fixed:** moved to issue 4.
2. (c, e) Issue 11 too large. **Fixed:** split into 11a (template files, routes, Kysely types) and 11b (CI gates).

## Minor
3. Issue 12 at the cap. **Fixed:** split into 12a (SCRAM verifiers) and 12b.
4. Pool-sum check had no input. **Fixed:** issue 1 exports pool max; issue 13 needs 1.
5. No shared Postgres fixture with the roles. **Fixed:** added to issue 1.
6. PG-2's chassis side untested. **Fixed:** `sample-peer` cases in issues 1 and 3.
7. Empty chassis track in issue 3; ID-1 test name. **Fixed.**
8. Issue 9 needs E05; how `permissions` is detected. **Fixed.**
9. Issue 10 needs 7; TN-3 404 and AG-2 412 tests unplaced. **Fixed:** placed in 11a.
10. Issue 1's deadline source. **Fixed:** "E04 (`ctx` deadline)".
11. Header ruling id should be D-005. **Rejected:** Harry's "keep going" message was recorded as the answer to both D-004 (plan ahead) and D-005 (ID-8); D-004 is the right id for the plan. Logged in the decision log.
