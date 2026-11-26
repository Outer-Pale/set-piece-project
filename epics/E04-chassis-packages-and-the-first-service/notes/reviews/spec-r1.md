# E04 · Spec review · round 1

Reviewer: a fresh-context agent, given only the spec, the sources and the stage 2 rubric. 26 Nov 2026.

VERDICT: BLOCK

FINDINGS:
1. [blocking] REQ-3.13 and REQ-3.15 — Both tests need things that do not exist until step 4. Template v1 has no routes (`src/routes/` arrives with template v2 in step 4), so in step 3 there is no route to run a "10 s request" against, and no handler to throw from. REQ-3.15's "a 422 and a 403 produce none" needs the Problem mapping, which `chassis-http` brings in step 4. — design-checkpoint.md §6 step 3 ("template v1 (core only)") and step 4; §3.3. — Fix: for step 3, test drain and the report with a test-only fixture in `chassis-core` (a slow unit of work, plus an uncaught error per C0024 F-2). Move the 4xx no-report check to step 4. Depends on Q-5.
2. [blocking] REQ-4.9 — "an exhausted deadline is reported once, by the service that set the budget" has no test in step 4: `sample` never sets a budget (the edge does in step 5; the outbound client arrives in step 8). — C0024 E-3; §6 steps 5 and 8; C0009 9.6. — Fix: in step 4, test that `x-chassis-budget-ms: 0` gives 504 and zero reports. Move the other half to step 8.
3. [blocking] REQ-2.7 — `actionlint`, `zizmor` and a SHA grep do not show the workflow installs with a frozen lockfile, runs `pnpm check` and tests, or builds, signs and pushes an image. — C0019 19.2. — Fix: name a run of the workflow whose log shows each job; add `cosign verify` against the `release.yml` identity regex in §4.10.
4. [blocking] §4 matrix — REQ-3.4, REQ-3.18 and REQ-4.13 appear in no matrix row (§4.10 "Building images on the host"; §6 step 3's `compose.dev.yaml` entry and `platform/services.txt`; §6 step 4's "template v2"). — Fix: add a row for each.
5. [minor] Q-8 — The sources answer it: the checkpoint wins over C0019, and §4.10 names one reusable workflow and pins it to `.github/workflows/release.yml`. — Fix: drop Q-8 and state `release.yml` in REQ-2.7.
6. [minor] REQ-4.4 against REQ-3.11 — `/livez` and `/readyz` need no token (§4.7). — Fix: exempt the health routes.
7. [minor] REQ-2.11 — the `contracts/permissions/package.json` stub is step 8 material. — Fix: record the name in this spec; test with the grep alone.
8. [minor] Tests add detail their source lacks: REQ-4.6 `retryable: true`; REQ-4.10 400 for a tampered `pageToken`; REQ-3.13 exit code 0; REQ-3.8 a lint rule refusing `pino()`. — Fix: cite a source or mark each as a spec choice.
9. [minor] REQ-4.13 — `GET /v1/examples/{id}` comes from §4.6 and S1, not §3.4. — Fix: cite §4.6 and S1.
10. [minor] REQ-2.6 — the globs `services/*` and `contracts/*` are inferred. — Fix: cite them as derived from C0004 4.4 and §3.4.
11. [minor] REQ-3.14 — the request timeout is a `chassis-http` setting (step 4). — Fix: move it to step 4, or tie it to Q-5.
12. [minor] Partly untested: REQ-2.3 (ESLint 10, typescript-eslint 8), REQ-2.4 (`engine-strict`), REQ-3.1 ("no environment variable switches off verification" is REQ-4.4's job). — Fix: add a check or point to the requirement that tests it.

Checked and correct: exit criteria match §6 character for character; quotes match their sources; no master-ADR conflict; every §6 Implements item is present; P-3 and P-12 are the only punch-list items for these steps; Q-1 to Q-7 are real.
