# E07 · Spec review · round 1

Reviewer: fresh-context agent, 26 Nov 2026, given only the spec, the sources and the stage 2 rubric. Spec at commit fd5e305.

VERDICT: BLOCK
FINDINGS:
1. [blocking] §3.1 (missing requirement); §5 rows M0025 and "CP §5 row 16". The spec has no requirement that every aggregate change is published with no version gaps. M0025 says "Every change to a thing is published, numbered by its version, with no gaps" and gives the aggregate version as set "from the row". C0012 O-3 still stands (12.2 stands): "`trx.publish` accepts only the value `trx.change` returns, and every change to an aggregate publishes an event". C0023's block keeps "every change published" standing; A-3 and A-6 say "The chassis fails a commit in which `trx.change` ran and no event was published for it". The matrix claims "versions without gaps" for M0025 but maps it only to E7-W-9 (the unique index), which does not prove it. — docs/adr/0025 "Version numbers and the kind of event"; docs/chassis/adr/0012 12.2 O-3; docs/chassis/adr/0023 block and A-3, A-6; CP §1.2 "Aggregates and views" row; CP §5 row 16. — Fix: add E7-W-12. `trx.publish` takes `trx.change`'s return value. `ce_aggregateversion` equals the row's new version. Several events for one change take consecutive versions. A commit in which `trx.change` ran with no publish fails. Tests: unit `publish-requires-change-result`, integration `change-without-event-fails-commit`. Map the new requirement to M0025, C0012 O-3 and row 16.

2. [blocking] §5, row "C0012 (12.2, 12.4)". The row claims "Outbox rules O-1 to O-5; inbox rules N-1 to N-7" but maps only W-5, W-7, W-8, C-1, C-4 and C-7.
   - Rules with no requirement: O-3 (see finding 1), O-5 (one outbox, three kinds, sharing retry, park and alert behaviour), N-2 (inbox rows kept for the stream's retention plus 30 days) and N-5 (handlers emit through `trx.publish` in the same transaction as the inbox row).
   - Rules shown as mapped although they do not apply here: N-1's "inserts the inbox row first" and N-6's "admin endpoint" are replaced by CP §4.2 (inbox row only on success; redrive is a CLI only), and N-4 (gap holding) applies only to views, which come after the skeleton.
   - docs/chassis/adr/0012 12.2 and 12.4 tables; CP §4.2 "Inbox and parking" and "Retrying and redrive".
   - Fix: add requirements for O-5, N-2 (rows are kept, never pruned, in step 7) and N-5 (a handler that publishes does so in the inbox transaction; a fixture test). List N-1 (inbox-first), N-4 and N-6 explicitly as superseded or out of scope, with the CP section that says so.

3. [blocking] OQ-4. This is not a real open question. CP §4.17's preamble says the punch-list majors are "not yet worked into the sections above" and that "Each one is settled, and checked, in the step named". So P-2 (step 7) deliberately replaces §4.10's earlier "built and signed the same way as service images". HANDOFF ("Apply each item only inside the build step it names") says the same. — CP §4.17 preamble and P-2; HANDOFF "Next steps" 3. — Fix: remove OQ-4. Cite the §4.17 preamble in E7-G-8 as the reason P-2 governs.

4. [blocking] E7-G-8. P-2 says the init image "is signed by Setpiece's own workflow and gets its own exact identity pin", and P-2 is settled in step 7. The spec moves the identity pin to step 9 ("The deploy-time identity pin is step 9"; Out of scope: "the release signing pins"). Its test, "`cosign verify` against Setpiece's workflow identity", does not require an exact match. — CP §4.17 P-2; CP §4.10 "How `release.json` is signed" (images use a regexp; P-2 asks the init image for an exact pin); HANDOFF "Open fault" (the org is `Outer-Pale`, capitalised, and the pin is matched as exact text). — Fix: in step 7, state the exact identity: the workflow path, the ref, issuer `https://token.actions.githubusercontent.com` and repository `Outer-Pale/setpiece`, with the correct casing. Test it with `cosign verify --certificate-identity <exact>`, not a regexp. Leave only the wiring into `scripts/deploy` and `release.json` to step 9.

5. [blocking] E7-C-6 and E7-C-7 cannot be tested as written.
   - E7-C-6 says "On `cmd.<me>`, `ce_source` must be a declared sender from `platform/index.json`", but its only test, `forged-record-dropped-with-event-code`, covers `ev.` alone.
   - E7-C-7 says an unknown command "is parked and alerts", but alert rules are step 9 (the spec's own Out of scope), so nothing in step 7 can show the alert.
   - Sources: CP §4.2 step 1a ("Commands: `ce_source` must be a declared sender, and the target in `ce_type` must be the receiving service") and step 1b; CP §6 step 9.
   - Fix: add a fixture command subscriber with a generated `platform/index.json`, plus tests `undeclared-command-sender-dropped` and `command-target-mismatch-dropped`. Restate "alerts" as something step 7 can observe: the stable event code logged and one exception report (C0024 R-1). Leave the alert itself to step 9.

6. [minor] E7-C-2. S5 says a failing message is "Reported on the first failure and when retries run out". The spec requires a report only after the attempts run out. — checkpoint-scenarios.md S5, row "A message keeps failing"; C0011 N-3. — Fix: assert one report at the first park as well as at exhaustion.

7. [minor] E7-T-2 and E7-S-1 disagree. E7-S-1 copies CP §4.14's declaration shape `{ type, major, rev, schema }`, which has no `kind`. E7-T-2 requires a declaration without `kind` to fail to compile (M0025; CP §3.4 "kind state"). — CP §4.14 "Where `<rev>` comes from"; docs/adr/0025 "Each event type declares its kind". — Fix: make the shape `{ type, major, rev, kind, schema }`, and note that M0025 governs over CP's omission.

8. [minor] E7-G-9. "The types each service owns" (W-3) has no source data in step 7. P-9 (step 8) says W-3 type ownership comes from the model module named in `declarations.json`. — CP §4.17 P-9; CP §4.10 "Every service's platform context". — Fix: say the owned-types list is empty, or has only the field's shape, until step 8. Keep the P-13 start-up refusal test on the command-subscriber fixture only.

9. [minor] §5, row K-5. K-5 is a step 1 item (CP §6 step 1). §5 does not tie it to any row step 7 implements. K-3, by contrast, is named on CP §5 row 12, so its row is justified. — CP §5 rows 11 and 12; CP §6 step 1. — Fix: move K-5 to the Dependencies table (DEP-3), and keep E7-C-12 sourced from CP §4.13.

10. [minor] OQ-1. The open question is real, since no domain is named anywhere, but three things in it should change:
   - **The ruling is misread.** The 1.3 header says R-1 was accepted "with ... a schema URL on an owned domain". The `outer-pale.github.io` form was offered only "If no domain is wanted", so the spec's "with a fallback" is wrong.
   - **The repo segment is missing.** R-1's path includes `/<repo>/`, so the base URL includes the repository segment.
   - **Repositories need not be public.** HANDOFF records that the org is on Team, not a free plan. E7-S-4 should not assume the schema-publishing repositories must be public.
   - Sources: CP §1.3 ruling header and R-1; HANDOFF "Open fault" item 2.
   - Fix: reword OQ-1 along these lines.

11. [minor] OQ-2. The question is real, but the reasoning is incomplete. C0011's "Superseded by" block keeps "the command channel" standing; it does not withdraw it. R-10's "Then they return to 30 days for `ev.*`" implies a 30-day baseline. — docs/chassis/adr/0011 block and "Retention" row; CP §1.3 R-10. — Fix: cite both, and propose 30 days as the default for Harry to confirm.

12. [minor] OQ-3. The question is real, but the spec misses a contradiction in the sources. CP §3.3 lists "the outbox table" under `chassis-events`, while §4.14 says `chassis-events` "ships none". §4.14, the later settlement, decides which package ships the DDL. The only thing left open is which epic adds it. — CP §3.3 `chassis-events` row; CP §4.14 "Who ships the chassis tables' DDL"; CP §6 step 6 "Done when". — Fix: note the contradiction and that §4.14 governs.

13. [minor] §1 exit criterion, and E7-W-6, W-9, C-5, C-9. The exit criterion is headed "S2's event half on Compose", but the spec never says where each clause is proven. C-5 is proven only by an off-Compose integration test, although the chain can carry it: insert the row directly as the owner, as E7-G-3 does. — CP §6 step 7 "Done when" and preamble. — Fix: add a per-clause column (Compose chain, integration or CI). Make C-5 a chain test as well.

14. [minor] E7-C-10. "Unit tests per step with a fake transport" goes against CP §4.11's "Consumer tests feed real Kafka, using headers built by the same envelope code". — CP §4.11; docs/adr/0026 Integration ("Never fakes for anything the chassis guarantees"). — Fix: prove the step order in an integration test on real Kafka. Keep fake-transport unit tests as extras only.

15. [minor] §3.3, missing generator outputs that are step 7's because they exist only for events:
   - `compose.services.yaml` extending `connect` and `kafka-init` with each service's secrets (`<db>_cdc`, `svc-<name>` SCRAM);
   - `kafka-init` creating the `svc-*` users;
   - §4.12b hardening (`cap_drop: [ALL]`, non-root, `read_only`, limits) on the generated `<svc>-connector`.
   - Sources: CP §4.10 `scripts/up` step 3 and Kafka "Users: `svc-*`"; CP §4.12b.
   - Fix: add these to E7-G-4 and E7-G-7, with snapshot tests.

16. [minor] Deliverables missing from scope:
   - AsyncAPI generation: CP §3.3 lists "AsyncAPI" in `chassis-events`, and CP §3.4 has `contracts/<name>/asyncapi.yaml` as generated and committed (C0012 12.5 S-2).
   - The `chassis-testing` outbox assertion helper and its Kafka Testcontainer (CP §3.3; §4.11 "A service's own tests assert outbox rows through a `chassis-testing` helper").
   - Fix: add requirements for both, or state why they belong to another step.

17. [minor] CP §5 row 30 ("Traces across HTTP and Kafka") maps to E7-W-2 and W-8, which cover only the producer writing `ce_traceparent`. Nothing requires the consumer's span to continue from it. — CP §5 row 30; M0016. — Fix: add a consumer-side assertion that the handler's span has the producer's trace id.

18. [minor] Citations and invented detail:
   - E7-C-12 cites M0007 "To confirm" for "Only `chassis-events` imports a Kafka client". That sentence is in M0007's Status ("Only the chassis's events package talks to the broker") and in C0012 O-1's lint rule.
   - E7-G-5's "A second run changes nothing" should cite CP §4.10 ("`scripts/up` ... is safe to run any number of times").
   - "Within 30 s" (E7-W-1) and "two heartbeat intervals" (E7-R-1) are not in any source; label them as test parameters.
   - "Decision log D-001" cannot be checked: there is no `epics/E07-events-and-the-outbox/notes/decisions.md` in the repository.

Checked and found correct:
- The exit criterion matches CP §6 step 7 "Done when" character for character (compared by script).
- All 15 of its clauses have a requirement: W-1, W-2, C-1, C-2, C-4, W-6, C-5, S-2, C-9, C-8, W-9, G-3, C-6, R-2 and G-2.
- R-1, R-10, R-14, P-2, P-8, P-11 and P-13 are all mapped.
- No step 8 or step 9 item is pulled into the spec, apart from K-5 (finding 9).
- No conflict with M0007, M0010, M0021, M0025, M0026 or M0027, other than the gaps in findings 1 and 14.
