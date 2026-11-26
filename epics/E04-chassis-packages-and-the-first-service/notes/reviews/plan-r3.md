# E04 · Plan review · round 3

Reviewer: a fresh-context agent, given only the plan, rounds 1 and 2, the spec, the sources and the stage 4 rubric. 26 Nov 2026.

VERDICT: PASS

ROUND 2 FINDINGS: all 10 resolved.

NEW FINDINGS (all minor, applied after the review):
1. Issue 3 — no tag is named for the caller run that must match `refs/tags/vX.Y.Z`.
2. Issues 10, 16, 17 — their gates are only in the table, not in their bodies, which Linear copies.
3. Issues 3, 16, 19 — no issue makes `release.yml` take a service build's inputs (repo-root context, `services/<svc>/Dockerfile`, the npm BuildKit secret) before issue 19 uses them.
4. Coverage — REQ-2.11 should list issues 1 and 4.
5. Issue 14 — no test that `public: true` is refused, or that `x-chassis-correlation-id` is ignored without a valid token.
6. Issues 2, 4 — the `fixed` group check, `pnpm -r ls --depth -1` and the Setpiece-side `allowBuilds` failure are not named.
7. REQ-3.13 — the spec's "Step 4 repeats this with a real route" is in no step 4 issue.

The order works; every issue is one repository with a named test; nothing from step 1 or steps 5 to 9.
