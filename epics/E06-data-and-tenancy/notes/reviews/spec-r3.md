# E06 spec review · round 3 (final)

- Reviewer: fresh-context agent, given the spec, rounds 1 and 2, the sources and the stage 2 rubric.
- Verdict: **BLOCK** (1 blocking, 5 minor). All 7 round 2 fixes confirmed present and correct. "With ID-8 fixed, the spec would pass."
- Two revision rounds are used, so the spec is **parked for Harry** (run decision log D-005). Not fixed in this round.

## Blocking
1. (a, c, out of step) ID-8, widened in round 2 to POST, PUT, PATCH and DELETE per M0023, would refuse routes the checkpoint leaves without chassis idempotency on purpose: `permissions` (§4.5b "`permissions`' own routes do not use chassis idempotency (4.5)"; S2 "no chassis idempotency on permissions routes") and stateless `edge-auth` (`POST /v1/authorize`, `POST /v1/service-tokens`, §4.6; "stateless: no database", §6 step 5). Once `edge-auth` takes step 6's `chassis-http` it could not start. Proposed fix: a declared exemption, e.g. `idempotent: 'none'`, accepted only on `none-internal` routes and in `permissions`, justified against M0023. **Open: needs Harry (a choice about a master ADR's reach).**

## Minor (for the next revision)
2. Header and OQ-6 cite run-log D-001 and D-002, which are not in the repo yet. Commit the logs at close, or quote the rulings.
3. MG-4 cites C0010 D-4 (expand, then contract) with no test; drop it or point to step 9's rollback test.
4. DB-4: "the generator fails otherwise" for the pool sum is the spec's own choice; mark it. "No pooler" departs from M0004's Consequences, not its Decision (recorded in §4.3, §4.16); note it on M0004 at close.
5. DB-1 and TN-1: `current_setting('chassis.tenant_id')` errors on a connection that never set it and returns `''` after a transaction-local set; the test should accept `''` or use `current_setting(…, true)`, and state that a policy query outside `db.tx` errors rather than leaks.
6. K6-1: `--entrypoint node` assumes `node` on `PATH` in the distroless image (as §4.7 already does); use the absolute path if not.
