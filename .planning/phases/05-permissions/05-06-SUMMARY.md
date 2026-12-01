---
phase: 05-permissions
plan: 06
subsystem: chassis-core
tags: [outbound, breaker, undici, cockatiel, RES-04, S-1]
requires: ["05-02"]
provides:
  - "createOutbound({ targets, report }) in @outer-pale/chassis-core: one undici Pool and one S-1 breaker per target, breaker always on"
  - "OutboundUnavailable (retryable: true), OutboundDeadline, UpstreamError error classes (chassis-core imports nothing from chassis-http)"
affects: [05-08, 05-10, 05-13, 05-14]
key-files:
  created:
    - "chassis:packages/chassis-core/src/outbound/client.ts"
    - "chassis:packages/chassis-core/src/outbound/breaker.ts"
    - "chassis:packages/chassis-core/src/outbound/errors.ts"
    - "chassis:packages/chassis-core/test/outbound-client.test.ts"
    - "chassis:packages/chassis-core/test/outbound-breaker.test.ts"
    - "chassis:.changeset/05-06-outbound-breaker.md"
  modified:
    - "chassis:pnpm-workspace.yaml"
    - "chassis:pnpm-lock.yaml"
    - "chassis:packages/chassis-core/package.json"
    - "chassis:packages/chassis-core/src/index.ts"
    - "chassis:packages/chassis-core/etc/chassis-core.api.md"
decisions:
  - "Report hook shape: report({ target, event: 'chassis.outbound.breaker_open' }), called once per opening from cockatiel onBreak; the caller decides how to log it"
  - "Per-call headersTimeout and bodyTimeout are set to remainingMs minus 50 ms (min 1) so a hung target cannot outlive the budget; 05-08 still owns the settings and wider timeouts"
  - "The bulkhead named in the plan's key_links is 05-08's; the policy here is the breaker alone, and the Pool's 32 connections are the only concurrency cap for now"
status: complete
completed: 2026-12-01
actuals:
  tasks: 3
  commits: 1
---

# Phase 5 Plan 06: The outbound client, part 1 Summary

`createOutbound` in `chassis-core`: an undici Pool per target inside a cockatiel S-1 breaker that is always on, with no network call when the breaker is open or the budget is spent.

Breaker threshold: opens only above 50% (10 of 20 failing stays closed, 11 of 20 opens), at least 20 calls in 10 s, open 5 s, one half-open probe

## Result

- Chassis PR #55 (Outer-Pale/chassis), squash-merged as `11fb0cf216fc51f9b6dca55dc532a9374bb1056e` (branch commit fdd4adb, plus a clean merge of main at 8be434e). Linear sub-issue OUT-296. CI run 46655761318 (`ci`): success; the post-merge `ci` and `publish` runs on main are also success.
- Tests: `outbound-client` 1 case and `outbound-breaker` 8 cases (9 total), all pass; full `chassis-core` suite 97 passed (15 files). `pnpm check` (publint, attw, api-extractor) green after refreshing `etc/chassis-core.api.md`.
- Named breaker cases: `breaker-19-fail-closed`, `breaker-10-of-20-closed`, `breaker-11-of-20-open`, `breaker-half-open-one-probe`, `breaker-4xx-not-counted`, `breaker-report-once`, `breaker-per-target`, plus one that network errors, 502, 503 and 504 count. The clock is `vi.useFakeTimers({ toFake: ["Date"] })` (cockatiel reads `Date.now()`), the server is a local `node:http` one.
- Guard: `grep -rc "chassis-http" packages/chassis-core/src/outbound | grep -v ":0" | wc -l` prints 0. Catalog lines `  undici: 8.13.1` and `  cockatiel: 4.0.0` are exact pins; `pnpm install` printed no `ERR_PNPM_IGNORED_BUILDS` (only protobufjs, already allowed, was built).
- Interface for later plans: `outbound.request(target, { method, path, headers?, body?, remainingMs })` returns `{ status, headers, body: Buffer }`; throws `OutboundDeadline`, `OutboundUnavailable` or `UpstreamError`; any other status (4xx included) is returned. It sends `x-chassis-budget-ms`. `outbound.close()` closes the pools.

## Checkpoints auto-resolved (D-14)

Task 1, package legitimacy (`checkpoint:human-verify`): approved by the executor under the unattended-run rules, on this `npm view` evidence (run 1 Dec 2026 13:21 UTC). Every field matched the plan.

```
npm view undici@8.13.1 version time repository.url license scripts.postinstall scripts.install engines.node dist.attestations.provenance.predicateType
version = '8.13.1'
repository.url = 'git+https://github.com/nodejs/undici.git'
license = 'MIT'
engines.node = '>=22.19.0'
dist.attestations.provenance.predicateType = 'https://slsa.dev/provenance/v1'
time["8.13.1"] = 2026-11-20T21:04:15.832Z   (11 days old; minimumReleaseAge is 3 days)
(scripts.postinstall and scripts.install: empty; latest 8.14.0 is 2026-11-27 and is not used)

npm view cockatiel@4.0.0 version repository.url license scripts.postinstall scripts.install engines.node dependencies
version = '4.0.0'
repository.url = 'git+https://github.com/connor4312/cockatiel.git'
license = 'MIT'
engines.node = '>=22'
(scripts.postinstall, scripts.install and dependencies: empty)
time["4.0.0"] = 2026-05-26T17:42:49.723Z
```

Note: `npm view <pkg>@<ver> time.<ver>` returns nothing because of the dots in the version; the dates came from `npm view <pkg> time --json`. Nothing alarming, so the run continued.

## Deviations from Plan

- [Rule 3 - Plan wording] The plan's `key_links` says `wrap(breaker, bulkhead)`; the bulkhead is 05-08's, so the policy is the breaker alone. No behaviour required by 05-06's truths is missing.
- [Rule 2 - Missing safety] Added a per-call header and body timeout of `remainingMs - 50 ms` (min 1 ms) so a hung target cannot hold a call past its budget. Wider timeout settings remain 05-08's.
- Merge: main moved (05-03 merged as 8be434e) before my PR; I merged origin/main into the branch (no conflicts, `pnpm install` left the lockfile unchanged), re-pushed, and CI was green.
- CI and the merge were read and done through `gh api` (REST), as the brief directs. JiT: I did not run the `jit.js skip` command (the PR creation through `gh api` was not refused); the PR body states that JiT is skipped because the executor has no subagent tool and phase-level JiT runs in 05-33 (D-37).
- No hook bypass of any kind was used; every commit ran with hooks enabled.

## Pending

Nothing for this plan. Chassis worktree `/home/user/chassis-p5-06` removed after merge. 05-08 builds on `createOutbound` (settings with fixed target keys, retries with the 10% budget, bulkhead, service-token source). The plan's Task 1 reviewer should know `undici` 8.14.0 exists; Renovate may propose it after its own age rule.

## Known Stubs

None.

## Self-Check: PASSED

Chassis main contains 11fb0cf (PR #55 merged_at 2026-12-01T13:28:06Z); the files above exist on main.
