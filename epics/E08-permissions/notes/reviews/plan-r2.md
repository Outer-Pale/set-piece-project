# E08 · plan review r2

Reviewer: fresh-context agent, given the plan (r2), review r1, the spec, the sources and the stage 4 rubric. 26 Nov 2026.

**Verdict: PASS.** All eight r1 findings confirmed fixed; coverage holds in both directions; nothing out of step. Four minor findings, all accepted and applied after the pass:

1. Issue 9 (`trx.grant`) wrote a `cmd.permissions` command before `permissions` was a declared command target (DC §4.2 "`trx.command` accepts only targets the service declares"). Fix applied: swapped, so `authz()` declarations and P-5 are issue 9 and `trx.grant` is issue 10.
2. Issue 11's E08-16 compares the outbox-path envelope, which needs P-5. Fix applied: issue 11 needs 9.
3. Issue 16 was too big. Fix applied: split into 16 (the 4.5b write path, event and handler) and 17 (the gate). The Compose issue is now 18.
4. R17's outbox clause can only be tested with the handler. Fix applied: R17 (outbox path) listed in issue 16.
