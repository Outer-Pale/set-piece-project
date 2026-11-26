# E07 · Plan review · round 2

Reviewer: fresh-context agent, 26 Nov 2026, given only the plan, the spec, round 1's record and the stage 4 rubric.

VERDICT: BLOCK
ROUND 1 FIXES:
1. Fixed. The basic park is now C10, before C11 and C12. `consumer-step-order` moved to C16, after every step exists.
2. Fixed. C4 is a chassis issue before the release and C11 names it in Needs. S4 has only the generator part.
3. Fixed. Template v4 is C20b in chassis, before the release. S6 needs the release, S4 and S5.
4. Fixed. C3 exports the `declarations.json` event fields with a snapshot test. S1 and S4 name C3 and C4.
5. Fixed. C-13 and `inbox-rows-not-deleted` are in C9. C5 adds `chassis-tables-match-design` if C1 is skipped.
6. Fixed. The old issues 6, 8 and 18 are now C8/C9/C13, C14/C15/C16 and S7/S8/S9. S7 is still borderline (see minor 6).
7. Fixed. The split is now C5 and C6.
8. Fixed. S6 adds the undeclared-type path and the handler that exits the process.
9. Fixed. S6's tests now include `sample`'s outbox-helper tests for E7-W-1 and W-12.
10. Fixed. C20a has the export-and-diff step, and S13 comes after S6 and the release.
11. Fixed. S8's Meets line now lists G-5.
12. Not fixed. C17 commits the discard audit schema "through the export (C3's audit-schema path)". But C3 exports only `declarations.json`, and the schema-revision export "including chassis audit schemas" is C19, which comes after C17. See finding 1.
FINDINGS:
1. [blocking] C17 (order) — C17 needs only C15, yet its test "export diff shows the audit schema" needs the revision export that C19 delivers later. C3 has no audit-schema path. — Move C19 to straight after C3 (it needs only C3), or add C19 to C17's Needs. Either way, change "C3's audit-schema path" to C19.
2. [blocking] S6 (size) — S6 is two pieces of work: `copier update` of `sample` to v4 (event, subscription, failing handler, two test-only paths, helper tests, regenerated files), and a whole new fixture service (accepts commands, declared sender, `outsideTransaction` subscriber, its own generated files). Together they are plausibly well over 400 lines. Its fallback, "If over the size, split", is the same conditional split that round 1 finding 6 rejected. — Split now. S6a: `sample` on v4 with its test paths and helper tests. S6b: the fixture service, needing S6a. S7 needs S6b, because `three-kinds-delivered` sends a command to the fixture target. S9, S10, S11 and S12 then follow through S7.
3. [minor] C6 and C12 (hidden dependency) — `trx.command` validates against "the receiver's contract package", and C12 validates events against "the highest installed revision of their major". Both read a contract package's schema-revision files, whose layout (`schemas/<ce_type>/<rev>.json`) C19 defines later. — Moving C19 before C5, as in finding 1, fixes this too. Otherwise, state that C3 fixes the layout.
4. [minor] C4 and S6 (E7-G-9 test) — The spec's `refuses-start-without-index` is "for the command-subscriber fixture (E7-C-6)". C4 tests it only on a fixture inside chassis, and no Setpiece issue checks that the real fixture service refuses to start without the file. — Add that check to S6 (or S6b).
5. [minor] C5 (E7-W-5) — The spec's test includes "a type test that `trx.publish` has no topic parameter". C5 lists only the unit test `topic-is-set-by-chassis`. — Add the type test to C5.
6. [minor] S7 (size) — S7 has the whole chain harness (bring-up, admin producer, direct owner inserts, consumer probe) plus six chain tests, including a connector restart. It is likely near or over 400 lines. — Move the harness into its own issue, or move `three-kinds-delivered` and `second-writer-on-compose` to a later chain issue.
7. [minor] C20 — "Two PRs if the template change exceeds the size" leaves the issue count open, yet the body already describes C20a and C20b separately. — List C20a and C20b as two issues for certain, and give C20b the Needs "C20a, C3".
8. [minor] S5 and the coverage table (E7-G-7) — S5 ships "the connector scripts". These scripts do G-7's work: put the config, wait for `RUNNING`, restart a failed task, give up after 120 s. Yet S5's Meets line lists only G-8, and the table maps G-7 to S3, S8 and S11. — Add G-7 (script behaviour) to S5's Meets line and to the table.

Nothing out of step 7 was found. The coverage table names every E7 id, and apart from finding 8 it matches the issue bodies.
