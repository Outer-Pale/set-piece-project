# E04 · Plan review · round 1

Reviewer: a fresh-context agent, given only the plan, the spec, the sources and the stage 4 rubric. 26 Nov 2026.

VERDICT: BLOCK

FINDINGS:
1. [blocking] Issue 16 is two PRs in two repositories. — Fix: split into a chassis issue (template v2) and a setpiece issue (`copier update`, catalog, `openapi.yaml`, step 4's exit check).
2. [blocking] REQ-4.15 has no chassis-side work: nothing wires the REQ-3.15 reporter into the Fastify error handler, and the "Collector stopped, still 500" test is named nowhere. — Fix: add it to a chassis issue with `inject` tests; repeat in `sample`.
3. [blocking] Issue 14 is too big (deadline, signed page token, OpenAPI export, three CI gates, a Spectral ruleset), and REQ-4.3's drift check and `oasdiff` have no test. — Fix: split into deadline and pagination, and export and gates (a drift job, an `oasdiff` job failing on a removed field, Spectral with the `camelCase` and `date-time` rules).
4. [blocking] Issues 15 and 16 release `0.2.0` in step 4 and move `sample` to it by hand, using up §6 step 9's "Chassis 0.2.0 … reaches `sample` through Renovate and `copier update`". — Fix: release step 4 as another version; keep 0.2.0 for step 9.
5. [blocking] REQ-2.9's `gh attestation verify` in the reusable workflow is not built; issue 3 depends only on issue 1, so no attested tarball exists for it. — Fix: add the verify step to issue 3, depending on issue 2; prove it fails on a tampered tarball.
6. [minor] Issue 10 needs issue 3's base image digest but does not depend on it.
7. [minor] Issue 13's "budget 0 with no valid token gives 401, not 504" means nothing before the budget exists. — Move it to the deadline issue.
8. [minor] Issue 6's span status and trace ids need issue 7. — Use the no-op OTel API in issue 6, real ids in issue 7, or swap.
9. [minor] Issue 11 leaves out spec tests: no shell and no `dist/` (REQ-3.2), no `.ts` in contracts (REQ-3.3), the start-up span (REQ-3.10), the contracts diff job (REQ-3.16), plain `scripts/up` not starting `sample` (REQ-3.18).
10. [minor] Issue 3 lacks the SHA-pin grep and the `imagetools inspect` check.
11. [minor] Issue 12 lacks `hasPlugin('@fastify/otel')` and the forged `x-request-id` test, and is at the size limit.
12. [minor] REQ-3.19 is covered "for these files" only. — Put the grep in chassis CI in issue 6.
13. [minor] Gates table: Q-5 also gates issues 7 and 9; Q-4 and Q-6 also reach issue 11.
14. [minor] Issue 4 does not repeat the Node 25 install failure check on the setpiece side.
