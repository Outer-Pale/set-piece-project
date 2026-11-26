# E08 · plan review r1

Reviewer: fresh-context agent, given the plan, the spec, the sources and the stage 4 rubric. 26 Nov 2026.

**Verdict: BLOCK** (3 blocking, 5 minor). All eight accepted and fixed in r2 of the plan; none rejected. Coverage (both directions) and step scope had no findings.

1. **Blocking · issue 13.** It built parts of 4.5b (R20's "only when the upsert changed a row", R21's order, `relationship_version` tenant and RLS) before OUT-5 accepts it. Fix: move them to the 4.5b issue; keep a plain versioned write (R18).
2. **Blocking · issue 13.** No chassis issue for `onBehalfOf` (DC §4.6 "The chassis accepts an `onBehalfOf` field…"), and issue 13 too big. Fix: split into a chassis issue, routes and ownership, and the event and handler.
3. **Blocking · issue 6.** E08-5's after-write case needs `trx.grant`/`ctx.revoke` from later issues. Fix: move those cases to the grant and revoke issues, or test against an internal flag.
4. Minor · issue 5. E08-7's 503 mapping was in issue 7. Fix: move the mapping into issue 5.
5. Minor · issues 3, 7, 8. Test cases needing `sample` or `relationship_version`. Fix: fakes or a test service; move those assertions to the Compose issue.
6. Minor · issues 10, 13. The Q-5 write entry point had no builder; issue 13's Needs column was incomplete. Fix both.
7. Minor · issue 9. Likely over 400 lines. Fix: split R13 and R15 out.
8. Minor · issue 2. Q-3 has no decider. Fix: ship documented provisional values (D-005).
