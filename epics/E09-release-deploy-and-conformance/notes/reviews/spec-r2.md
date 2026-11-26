# E09 · Spec review · round 2

Reviewer: a fresh-context agent, given only the spec, the round 1 review, the sources and the stage 2 rubric. 26 Nov 2026.

## Verdict: PASS

All three round 1 findings and all eight minor notes are fixed. The exit criterion matches CP §6 row 9 "Done when" word for word (compared by script). Every cited section was opened and says what the spec claims. No conflict with a master ADR. Every requirement has a command or test. Step 9's Implements list, R-8, R-11, R-15, P-10, P-14, S-1 and §5 rows 34, 36, 37, 38 and 43 are mapped; no K-item belongs to step 9. Q-1 to Q-6 are genuine.

## Minor notes (not blocking)

1. REQ-10's test is the evidence for "Deploy refuses … a changed generated file"; say so. "Naming the file" is the spec's own addition.
2. No question on producing test releases N−1 and N, or a release signed from a second repository, without throwaway code on `main`; keyless signatures go to the public Sigstore log.
3. M0027 "semantic versions" is neither mapped nor excluded; the support-window exclusion reason is weak (better: untestable before a second major, C0004 V-5).
4. REQ-08's signing may already arrive with step 2 or 3; if so step 9 only verifies it.
5. §4 step 1 row should list REQ-06 (otel-lgtm's Prometheus).
6. REQ-18 should assert the next `keycloak-init` doesn't re-import the realm.

## Disposition

Applied after the PASS, as wording only: notes 1 (dropped "naming the file", stated the evidence), 2 (new Q-7), 3, 5 and 6. Note 4 left for the plan, which will see what steps 2 and 3 actually built.
