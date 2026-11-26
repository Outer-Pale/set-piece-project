# E04 · Plan review · round 2

Reviewer: a fresh-context agent, given only the plan, round 1's review, the spec, the sources and the stage 4 rubric. 26 Nov 2026.

VERDICT: BLOCK

ROUND 1 FINDINGS: all 14 resolved.

NEW FINDINGS:
1. [blocking] Issue 19 / REQ-4.3 — no issue adds a Setpiece workflow that calls `release.yml` at a tag, so nothing runs the OpenAPI gates on `contracts/sample/openapi.yaml`; issue 19's "setpiece CI runs the OpenAPI gates green" has nothing to run. — Fix: add the Setpiece root workflow calling `release.yml@v0.1.2` for `sample`, add REQ-4.3 (in `sample`) to "Meets" and the coverage table, and prove it with a red run on a stale `openapi.yaml`.
2. [minor] Issue 11 — no bad-config start of `sample` and no `config describe` in `sample` (REQ-3.5, REQ-3.7).
3. [minor] Issue 11 — the `pino(` grep over `services/` (REQ-3.8) is named nowhere.
4. [minor] Issues 5, 6, 11 — "with the Collector stopped, the report is still on stdout" (REQ-3.15) and "the value appears in no log line" (REQ-3.6) are missing.
5. [minor] Issue 2 — the unlisted-export failure and the no-`export *` check (REQ-2.2) are not named.
6. [minor] Issue 4 — the `@setpiece/permissions-contract` grep runs only in Setpiece (REQ-2.11 says both repositories).
7. [minor] Issues 14, 18 — "whatever environment variables are set" (REQ-4.4) and "no verification switch" grep (REQ-4.11) are missing.
8. [minor] Issue 11 — nothing raises the catalog from 0.1.0 to 0.1.1.
9. [minor] Issue 14 — at the 400-line limit; split the minter from the verifier if it grows.
10. [minor] Gates — Q-3 also reaches issues 16 and 17; Q-5 also reaches issue 10.

Order and step scope otherwise check out; nothing from step 1 or steps 5 to 9.
