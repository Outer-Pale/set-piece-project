# E08 · spec review r2

Reviewer: fresh-context agent, given the spec (r2), the r1 review, the sources and the stage 2 rubric. 26 Nov 2026.

**Verdict: BLOCK** (2 blocking, 4 minor). r1 findings 1–7 and 9 confirmed fixed. All six accepted and fixed in r3 of the spec; none rejected.

1. **Blocking · R24, Q-4.** The r2 settlement misread M0021: it puts the floor above the *chassis*, and Setpiece's base module is already above the chassis. C0008 M-1 lists `floor` in the base module and its Superseded-by block doesn't withdraw M-1. Fix: follow C0008 M-1.
2. **Blocking · matrix, §5 row 21.** "Deadline travels with the request; 504 when it runs out", element "`chassis-http`, outbound client"; step 3 says "the outbound client follows in step 8". C0016 16.4: connect timeout 2 s; headers and body timeout = remaining deadline minus 50 ms. Fix: add a requirement and map row 21.
3. Minor · matrix row M0020. M0020 is in step 9's "Implements", not step 8's. Fix: relabel the row as §6 "What": outbound client; cite M0020 only as a source.
4. Minor · R21. C0008 W-9 is `chassis-authz` behaviour in every message handler, not only `permissions`'. Fix: a separate requirement.
5. Minor · R7a. Missing "Never when the response says `retryable: false`" (C0016 16.4). Fix: add it.
6. Minor · Q-2. §4.5b is the more specific text and plainly requires OUT-5's acceptance. Fix: state it as a blocker and ask Harry only whether to waive it.
