# E07 · Plan review · round 3

Reviewer: fresh-context agent, 26 Nov 2026, given only the plan, the spec, the earlier review records and the stage 4 rubric. Its four minor findings were applied after the PASS, in the commit that adds this record.

VERDICT: PASS
ROUND 2 FIXES:
1. Fixed. C3b (schema revisions, including the chassis audit schemas) now comes straight after C3. C17 needs C3b and points to C3b's export.
2. Fixed. S6 is now S6a (`sample` on v4) and S6b (the fixture service, which needs S6a). S7b and S9 need S6b, and S10 and S11 reach it through S9.
3. Fixed. C3b comes before C5 and fixes the `schemas/<ce_type>/<rev>.json` layout that C6 and C12 read.
4. Fixed. S6b has the start-up test `fixture-refuses-start-without-index` and lists E7-G-9.
5. Fixed. C5's tests include a type test that `trx.publish` has no topic parameter.
6. Fixed. S7 is now S7a (the harness and 3 tests) and S7b (3 tests). S8, S9 and S12 need S7a.
7. Fixed. C20a and C20b are two separate issues, and C20b's Needs line is "C20a, C3".
8. Fixed. S5's Meets line lists E7-G-7 (the script behaviour), and the table maps G-7 to S3, S5, S8 and S11.
FINDINGS:
1. [minor] S6b (hidden work, E7-W-13 and W-7) — `three-kinds-delivered` (S7b) needs `sample` to declare the fixture as a command target, to have a path that calls `trx.command`, and to depend on the fixture's contract package for receiver-side validation. Adding the target also regenerates `sample`'s connector with the `cmd` alternative. No issue body gives this work to anyone: S6a predates the fixture, and S6b covers only the fixture side. — Add "`sample` declares the fixture as a command target, adds a test-only send path and takes the fixture's contract package; regenerate `sample`'s files" to S6b.
2. [minor] S6a and C5 (the table does not match the bodies) — The table maps W-1 and W-12 to S6a, but S6a's Meets line names neither; they appear only in its body and Test line. The table maps W-4 to "C1 (or C5)", but C5's Meets line says "W-3 if C1 was skipped" and leaves out W-4. — Add W-1 and W-12 (the helper-test part) to S6a's Meets line, and add W-4 to C5's conditional clause.
3. [minor] Chassis release (order) — The release is described as holding `chassis-events`, the testing helper, the workflow and template v4. It does not name the `chassis-core` and declarations-export changes from C3, C3b and C4. Setpiece needs those for `platform/index.json` start-up, the event fields in `declarations.json` and the revision export, from S6a on. — List every package that C1 to C20b changes (chassis-core, chassis-db if C1 runs, chassis-events, chassis-testing, the template, the workflow) in the release line.
4. [minor] C5 (size) — C5 holds the topic setting, the write-time type check, the schema check, version numbering, the commit hook for a change with no event, and eight tests. It is near the ~400-line limit but not clearly far over. — If it grows, move `change-without-event-fails-commit` and the consecutive-versions work into a C5b before C6.

Nothing out of step 7 was found. Every E7 id in the spec appears in the coverage table. Apart from findings 1 to 3, the Needs order holds, including the chassis release before any Setpiece use.
