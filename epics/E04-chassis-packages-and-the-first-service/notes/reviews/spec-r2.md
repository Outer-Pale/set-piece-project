# E04 · Spec review · round 2

Reviewer: a fresh-context agent, given only the spec, the sources, round 1's review and the stage 2 rubric. 26 Nov 2026.

VERDICT: BLOCK

ROUND 1 FINDINGS: all 12 resolved (REQ-3.14 moved to REQ-4.14 leaves a numbering gap).

NEW FINDINGS:
1. [blocking] REQ-2.10, step 2's exit check — the test proves only the install half. One install of `chassis-core@0.1.0` proves access for that package, not the other seven. — §6 step 2 "Done when"; C0019 19.1. — Fix: install all eight with only `GITHUB_TOKEN`.
2. [minor] REQ-2.7 — does not say which image step 2 builds, signs and pushes; Setpiece has no service until step 3. — §4.10 "CI". — Fix: name the image.
3. [minor] REQ-3.3 / REQ-3.2 — the runtime stage is not said to be `FROM` the chassis base image (REQ-2.8). — §3.4. — Fix: state it; check the digest in REQ-3.2's test.
4. [minor] REQ-3.13, REQ-3.15 — how the test-only fixture reaches the running container, and how completion is observed, are not said. — Fix: name the mechanism; assert a completion log line.
5. [minor] REQ-3.15 — the tenant is missing (C0024 C-1), and "a failed unit of work" is not a C0024 E-1 category. — Fix: add the tenant; drop the phrase.
6. [minor] REQ-4.1 — `keepAliveTimeout` (C0005 5.1) dropped without a reason; `@fastify/otel` registration untested. — Fix: add it or say why; assert the registration.
7. [minor] REQ-4.14 — "a config error" above 18 s is behaviour R-7 does not state (it could be clamped). — Fix: cite C0004 4.3 or make it an open question.
8. [minor] REQ-4.3 — `oasdiff breaking` "against the last release" has no baseline in step 4. — Fix: name the baseline.
9. [minor] Untested parts: REQ-3.2 (one port, Node 26), REQ-3.3 (`inject-workspace-packages`, no `.ts` in contracts), REQ-3.8 (header removal: move to step 4), REQ-3.10 (`--import`, what makes a span in step 3), REQ-3.12 (interval, retries, start period), REQ-3.13 (last telemetry), REQ-3.18 (`platform/services.txt` contents).

Also checked and correct: exit criteria word for word; every §6 Implements item in the matrix; P-3, P-12, R-1, R-6, R-7 mapped; quotes match; no master-ADR conflict; Q-1 to Q-7 real.
