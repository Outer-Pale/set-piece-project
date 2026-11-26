# E07 · Spec review · round 2

Reviewer: fresh-context agent, 26 Nov 2026, given only the spec, the sources, round 1's record and the stage 2 rubric. Spec at commit d6842b5.

VERDICT: BLOCK

ROUND 1 FIXES:
1. fixed. E7-W-12 has been added, with the unit and integration tests, and it is mapped to M0025, C0012 O-3, C0023 A-3/A-6 and CP §5 row 16.
2. fixed. W-13 covers O-5, C-13 covers N-2 and C-14 covers N-5. The matrix marks N-1 (inbox-first), N-4 and N-6 as replaced or out of scope, with the CP section for each. W-13's test is only partial (see minor finding 4).
3. fixed. OQ-4 is gone, and E7-G-8 cites the §4.17 preamble and HANDOFF "Next steps" 3.
4. fixed. The exact pin (issuer, `Outer-Pale/setpiece`, the workflow path, `refs/heads/main`) is now in step 7, and the test uses `--certificate-identity <exact>` plus a check that a wrong path fails. The workflow path is still not named, but no source names it, so that is acceptable.
5. fixed. There is a command-subscriber fixture with tests `undeclared-command-sender-dropped` and `command-target-mismatch-dropped`. C-7 now asks for a logged code and an exception report, and leaves the alert to step 9.
6. fixed. C-2 now asserts a report at the first park and a second report when the retries run out.
7. fixed. The declaration shape is now `{ type, major, rev, kind, schema }`, with a note that M0025 governs.
8. fixed. G-9's owned-types field stays empty until step 8 (P-9), and the P-13 test runs on the command-subscriber fixture only.
9. fixed. K-5 has moved to DEP-3.
10. fixed. OQ-1 now says the owned domain is the ruled choice and gives the `/<repo>/` segment. The point about public repositories has moved to E7-S-4.
11. fixed. OQ-2 cites C0011's block, C0011's 30-day default and R-10, and proposes 30 days.
12. fixed. OQ-3 states the conflict between §3.3 and §4.14 and that §4.14 governs.
13. partly fixed. The "Proven in" column exists and C-5 now has a chain test. But clause 9 is marked "Chain" and C-9 names no chain test, and the sentence "every clause except the CI one has a chain test" is false, because clause 15 is also CI only (see minor finding 1).
14. fixed. C-10 is an integration test on real Kafka with headers built by the envelope code. Fake-transport tests are extras only.
15. fixed. G-4 now has the `svc-*` users and the `connect`/`kafka-init` secret extensions. G-7 now has the §4.12b hardening and snapshot tests.
16. fixed. AsyncAPI is E7-S-5, and the outbox helper with the Kafka Testcontainer is E7-C-16.
17. fixed. E7-C-15 adds the test `trace-continues-across-kafka`.
18. fixed. C-12 now cites M0007 Status and C0012 O-1. G-5 cites CP §4.10. The 30 s window and the heartbeat interval are labelled as test parameters. D-001's location is explained; it is still not checkable, but no requirement rests on it.

FINDINGS:
1. [blocking] E7-G-4 (first paragraph): the spec says the generated `kafka/init.sh` grants `connect-producer` write on `ev.`, `audit.` and `cmd.`, and puts the worker's `connector.client.config.override.policy=None` in step 7.
   - The source gives the generated `kafka/init.sh` only "Topics, partitions and retention; `svc-<name>` users; read ACLs". The `connect`/`connect-producer` ACLs belong to step 1's hand-written `kafka-init` ("the full ACL set from 4.10"). The override policy is a Connect worker setting in `compose.base.yaml`, which step 1 writes.
   - This fails rubric item 1 (the spec adds detail the source does not give) and item 4 (it pulls in a step 1 item). A generator snapshot test written from G-4 would expect the base write ACL in the generated file.
   - Sources: CP §4.10, the generator table row for `kafka/init.sh`, plus the "Kafka" and "Kafka Connect" bullets; CP §6 step 1 "What"; CP §4.10, first bullet (`compose.base.yaml` is hand-written in step 1).
   - Fix: limit G-4's generated content to the `svc-*` users, their read ACLs on declared topics, and their group prefix. Move the `connect-producer` prefix ACLs and `override.policy=None` to DEP-3 (step 1). Keep `service-principal-cannot-produce` as a chain re-check, and optionally add a chain check that `connect-producer` cannot write outside the three prefixes.
2. [minor] §1 "Where each clause is proven": two problems.
   - Row 9 says "Chain (and integration)", but E7-C-9 names only the integration test `outside-transaction-commit`.
   - The preamble says "every clause except the CI one has a chain test", but row 15 (E7-G-2) is also CI only.
   - Source: CP §6 preamble and step 7 "Done when" ("on Compose").
   - Fix: add a chain test for C-9 (the fixture subscriber in `outsideTransaction` mode on Compose), or mark row 9 "Integration" and correct the sentence to say rows 8 and 15 run in CI.
3. [minor] E7-C-13, the citation: CP §4.2 "Rows are kept" and its pruning sentence are about `chassis_outbox` (the bullet under the outbox table), not the inbox. The requirement itself is supported by C0012 N-2 together with CP §4.16 ("jobs and pruning" are left out of the first build).
   - Source: CP §4.2 bullets after the outbox table; CP §4.16.
   - Fix: replace the CP §4.2 citation with CP §4.16.
4. [minor] E7-W-13 requires that the three kinds share "the same retry, park and redrive behaviour", but `three-kinds-delivered` checks only delivery and headers.
   - The claim also overstates the source: under CP §4.2 step 1b, an unknown event or audit record is skipped while an unknown command is parked.
   - Source: C0012 O-5; CP §4.2 step 1b.
   - Fix: narrow the requirement to one outbox, one connector and a topic per kind, and point the parking behaviour to C-2 and C-7. Otherwise add a test that parks a command.
5. [minor] E7-W-7, E7-W-8 and E7-C-7 (the skip and park cases) are proven by unit tests only. Their claims ("nothing is written"; envelope fields in a message context; skipped or parked with the delivery row deleted) are chassis guarantees that need the real database or Kafka. This is the same issue as round 1 finding 14.
   - Source: M0026, Integration layer ("Never fakes for anything the chassis guarantees"); CP §4.11.
   - Fix: add integration tests against real Postgres and Kafka, or say the chain test covers these paths.
6. [minor] E7-C-4 and E7-W-7 leave out command schemas. Step 7 now sends a real command (W-13 and the C-6 fixture), and the sources say a command is validated against the receiver's own schema, both before commit and on receipt, and that the receiving service owns that schema.
   - Source: CP §4.2 step 1c ("A command is validated against the receiver's own schema"); CP §4.14 "Who owns which schema".
   - Fix: say that the fixture target's contract package owns the command schema, that `trx.command` validates against it before commit, and that the receiver validates against its own schema. Add a test for a command with a missing field.
7. [minor] C0012 12.1, the envelope, still stands under C0012's block ("and the envelope") but has no requirement and no matrix row. 12.1 decides a TypeBox envelope schema tested against the official CloudEvents JSON Schema. The matrix also leaves 12.5 S-1, S-3 and S-4 unmentioned.
   - Source: docs/chassis/adr/0012, block and 12.1 "Decided"; CP §6 step 7 "Implements" (C0012).
   - Fix: add a requirement and test for the envelope schema (CP §4.11 already depends on "the same envelope code"), or list 12.1 and 12.5 S-1, S-3 and S-4 in the matrix with their disposition.
8. [minor] Smaller points:
   - E7-C-2 cites S5 and C0024 R-1 for "counts in the parked metric". The source is CP §4.2 "Retrying and redrive" ("the parked count per subscriber becomes a metric the alert reads").
   - E7-G-8's "`scripts/build-local` pulls the pinned digest into `.env.dev`" has no test. Add one: run `build-local`, then check that `.env.dev` holds the `IMAGE_INIT` line naming the digest.
   - Sources: CP §4.2; CP §4.17 P-2.

Checked and found correct:
- The exit criterion matches CP §6 step 7 "Done when" character for character (compared by script, 1130 characters each).
- All 15 clauses map to a requirement.
- R-1, R-10, R-14, P-2, P-8, P-11 and P-13 are all mapped, and K-3 is justified by CP §5 row 12.
- No step 8 or step 9 item is included, and P-5, P-9, P-14, `trx.grant` and the alert rules are correctly excluded. The only out-of-step item is the step 1 material in finding 1.
- Nothing conflicts with M0007, M0010, M0016, M0021, M0025 or M0027.
- OQ-1, OQ-2 and OQ-3 are real open questions.
- The new requirements W-12, W-13, S-5, C-13 to C-16 and G-8's pin match their sources, apart from the points above.
