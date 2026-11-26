# E07 · Spec review · round 3

Reviewer: fresh-context agent, 26 Nov 2026, given only the spec, the sources, the earlier review records and the stage 2 rubric. Spec at commit 7153eef. The seven minor findings were applied after the PASS, in the commit that adds this record.

VERDICT: PASS

ROUND 2 FIXES:
1. fixed. E7-G-4 now limits the generated `kafka/init.sh` to the `svc-<name>` users and their read ACLs on declared topics and their group prefix. The `connect` and `connect-producer` ACLs and `override.policy=None` are in DEP-3 (step 1) and only re-checked here.
2. fixed. Row 9 now has the chain test `outside-transaction-on-compose` (command-subscriber fixture in `outsideTransaction` mode). The preamble now says clauses 8 and 15 run in CI.
3. fixed. E7-C-13 cites C0012 N-2 and CP §4.16. The CP §4.2 outbox citation is gone.
4. fixed. E7-W-13 is narrowed to one outbox, one connector and a topic per kind. Parking points to CP §4.2 step 1b (C-2, C-7), and the "no aggregate version" rule cites M0025.
5. fixed. W-7, W-8 and C-7 are now integration tests against real Postgres and Kafka. Unit tests are extras.
6. fixed. W-7 says the command is validated against the receiver's schema from the fixture's contract package (CP §4.14). C-4 adds a command case with a missing field.
7. fixed. E7-W-14 adds the TypeBox envelope, tested against the CloudEvents JSON Schema. The matrix now lists 12.1, S-1, S-2, S-3 and S-4, each with its disposition.
8. fixed. C-2's metric now cites CP §4.2 "Retrying and redrive". G-8 has a test that `build-local` writes `IMAGE_INIT=…@sha256:<digest>` to `.env.dev`.

FINDINGS:
1. [minor] E7-C-7: the spec says an unknown command "logs its stable event code". The source gives the stable event code only for drops under step 1a. For an unknown command, step 1b says only "is parked and alerts". The exception report is supported by C0024 R-1 and S5. — CP §4.2 steps 1a and 1b. — Fix: drop "logs its stable event code", or label it a build choice.
2. [minor] §4 failure-mode table: the row "`connect-producer`'s prefix ACLs" still points to E7-G-4 alone. After the round 2 fix, those ACLs are step 1's base set (DEP-3) and only re-checked here. — CP §6 step 1 "What"; CP §4.10 Kafka bullet. — Fix: write "DEP-3 (re-checked by E7-G-4's `connect-producer-only-on-three-prefixes`)".
3. [minor] E7-G-7 leaves out the source's "waits for Connect to be healthy" before it puts the config. — CP §4.2 "Ordering at bring-up" step 2. — Fix: add it, and have `connector-container-ready` cover it.
4. [minor] E7-R-2: "The runbook is a script the test calls, documented in `docs/`" is added detail. No source says the runbook is a script or where it is documented. — CP §4.2 "Recovery when the slot is invalidated"; S5 "Debezium down". — Fix: label it a build choice.
5. [minor] §5 maps C0012 S-1 to E7-S-1, but no requirement states S-1's "JSON Schema 2020-12" or "each schema declares an open content model". C-4's `unknown-field-ignored` covers only the consumer side. — docs/chassis/adr/0012 12.5 S-1. — Fix: add both to E7-S-1 and check them in the export test, or mark them out of step 7 in the matrix.
6. [minor] E7-C-5: the sentence "Handlers are chosen by (topic, type)" has no named test. — CP §4.2 step 1a. — Fix: add a consumer integration case where the same type arrives on two topics and is routed only by (topic, type).
7. [minor] E7-W-9 wording: "when both commit, then exactly one commits" contradicts itself. — CP §6 clause 11. — Fix: change it to "when both try to commit".

Checked and found correct:
- The exit criterion matches CP §6 step 7 "Done when" exactly: compared by script, 1130 characters each, identical. Each of the 15 clauses maps to a requirement, and each requirement has a named chain, CI or integration test.
- Every item the sources give step 7 is mapped:
  - R-1, R-10 and R-14.
  - P-2, P-8, P-11 and P-13.
  - K-3, as a repeat. K-5 is in DEP-3.
  - M0007, M0010 and M0025.
  - C0011 parking, and C0012 O-1 to O-5, N-1 to N-7, 12.1 and S-1 to S-4.
  - CP §5 rows 9 to 18, 30, 33 and 35, and C0023 A-3 and A-6.
- Nothing from another step is included: P-5, P-9, P-14, `trx.grant`, alert rules, pruning, the deploy and `release.json` wiring, and the step 1 ACLs are all excluded or in the DEP table.
- Nothing conflicts with M0007, M0010, M0016, M0021, M0025, M0026 or M0027. Not in the spec: M0010 asks for a slot alert "from day one", but CP §6 puts alert rules in step 9.
- E7-G-8's `Outer-Pale/setpiece` matches README.md (Harry named the repositories on 25 Nov). It is a different repository from the `Outer-Pale/set-piece-project` that HANDOFF names, which is the project repository.
- The three open questions are real:
  - OQ-1: no source names the domain.
  - OQ-2: R-10 and CP §4.10 leave `cmd.*` retention unstated. C0011's 30-day default is a fair proposal.
  - OQ-3: CP §4.14 settles that `chassis-db` ships the tables, but step 6's "Done when" does not name them, so which epic adds them is still open.
