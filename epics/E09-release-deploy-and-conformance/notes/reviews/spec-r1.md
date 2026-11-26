# E09 · Spec review · round 1

Reviewer: a fresh-context agent, given only the spec, the sources and the stage 2 rubric. 26 Nov 2026.

## Verdict: BLOCK

The exit criterion matches CP §6 row 9 "Done when" word for word.

## Findings

1. **Rubric 1 and 2. REQ-08 and REQ-09, the init image.** CP §4.17 P-2 (step 7): "The init image is signed by Setpiece's own workflow and gets its own exact identity pin." The older §4.10 line ("built and signed the same way as service images") is superseded by P-2. As written, step 9 would refuse the init image step 7 signs. Fix: drop "or init" from REQ-08; verify `IMAGE_INIT` with its own exact identity; cite P-2; add P-2 to §3.
2. **Rubric 1 and 3. REQ-09 is missing pins.** CP §4.10 Deploy pin list: "The caller, exactly: `--certificate-github-workflow-repository Outer-Pale/<platform repo>`, and the trigger", and "A release signed from an app repository or a stranger's repository is refused." The caller pin was applied only to `release.json`, and the trigger pin was missing. Fix: apply both to every image as well; extend the check with an image built by the chassis workflow but called from another repository.
3. **Rubric 5. REQ-15 bootstrap is guessed.** No source says how the first clone, `scripts/deploy` itself and the cached trusted root reach a fresh host (CP §4.10 Deploy step 3 assumes a clone; REQ-13 assumes a cached root). Fix: an open question, or state the precondition as an assumption.

## Minor notes

1. REQ-02's "unexpectedly passing" clause is unsourced; mark it as the spec's own addition.
2. Q-4 cites C0004 V-4 for "by a script in the same PR"; only SC S6 step 3 says that.
3. REQ-10: the refusal sits in the `scripts/up` that deploy runs; say so.
4. §3 exclusions say CP §5 row 26 is consumed through REQ-15, but REQ-19 cites it. Pick one.
5. M0027 "Change notes are generated from the changes merged" is neither mapped nor excluded.
6. REQ-19: say which parking wording the S5 test asserts (SC S5 "first failure" for a failing handler; P-8 "at the third delivery" for a record that kills the process).
7. REQ-06: name service-level targets in Q-3 too, since four weeks of measured performance can't exist at step 9.
8. Q-1: cite `docs/process/epic-kickoff-prompt.md`.
9. Confirmed: no K-item is assigned to step 9; Q-2, Q-3 and Q-5 are real.

## Disposition

All three findings and all eight minor notes accepted and fixed in spec v2. None rejected.
