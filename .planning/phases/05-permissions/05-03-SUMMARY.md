---
phase: 05-permissions
plan: 03
subsystem: testing
tags: [openfga, testcontainers, chassis-testing, fake]
requires: []
provides:
  - "startTestOpenFga(): OpenFGA v1.23.0 by digest, memory datastore, preshared key, createStore and writeModel helpers"
  - "startFakeOpenFga(): node:http fake with recorded requests and injected failures"
affects: [05-10, 05-11, 05-12, 05-13, 05-14, 05-23, 05-28]
status: complete
actuals:
  tokens: 9000
  tasks: 3
  commits: 4
requirements-completed: [AUTHZ-01]
key-files:
  created:
    - chassis:packages/chassis-testing/src/openfga.ts
    - chassis:packages/chassis-testing/src/fake-openfga.ts
    - chassis:packages/chassis-testing/test/openfga.test.ts
    - chassis:packages/chassis-testing/test/fake-openfga.test.ts
    - chassis:.changeset/05-03-testing-openfga.md
  modified:
    - chassis:packages/chassis-testing/src/index.ts
    - chassis:packages/chassis-testing/etc/chassis-testing.api.md
key-decisions:
  - "The fake decides by direct tuple membership only and checks the Bearer key, so it cannot be more permissive than the real server on rewrites (T-05-07); the real server runs in CI."
---

# Phase 5 Plan 03: OpenFGA test container and fake Summary

`chassis-testing` now exports `startTestOpenFga()` (real OpenFGA v1.23.0 in a `GenericContainer`, pinned `openfga/openfga@sha256:2a1b4ef9...cf02`) and `startFakeOpenFga()` (a Docker-free `node:http` fake), merged to chassis main.

## Result

- Chassis PR: Outer-Pale/chassis#54 (Linear OUT-293), squash-merged as `8be434ef71f4f156811d3c4c6abe0d05cc8b13c5` on green CI.
- Green CI run: 46654356947 (head bdc9f6d). The log shows `✓ test/openfga.test.ts (1 test)` and `✓ test/fake-openfga.test.ts (7 tests)`.
- Real-server test: creates a store, writes a `user`/`doc` model, writes one tuple, `/check` answers `allowed: true` for the tuple's user and `false` for another; a call without the key answers 401.
- Fake: seven named tests (fake-check, fake-batch-check, fake-list-objects, fake-write, fake-records, fake-failures, fake-auth), passing locally and in CI.
- Digest grep acceptance: `grep -c "openfga/openfga@sha256:2a1b4ef95f2f27e6d420f11cf14390b4f537e699de8d18b6a07d8b355e11cf02" src/openfga.ts` prints 1.
- `pnpm --filter @outer-pale/chassis-testing check` passes (API report refreshed). Patch changeset added.

## Interfaces for later plans

- `startTestOpenFga({ presharedKey? })` returns `{ url, presharedKey, createStore(name) -> id, writeModel(storeId, modelJson) -> modelId, stop }`. Tuple writes and checks are made by the caller over `fetch` with `Authorization: Bearer <presharedKey>`.
- `startFakeOpenFga({ storeId, modelId, presharedKey, tuples? })` returns `{ url, allow, revoke, requests, failNext(n, "503" | "hang" | "malformed"), stop }`. Paths served are `/stores/{storeId}/check|batch-check|list-objects|write`; a failure injected with `failNext` applies before the key check and to every path.

## Deviations from Plan

**1. [Rule 1 - Bug] Test sent an empty body to prove the 401**
- **Found during:** CI run 46654134801 (failed): the real server answers 400 for an invalid body before it checks the key.
- **Fix:** the no-key call in the tracer test now sends a valid check body, and gets 401. Test-only change; the helper was right.
- **Commit:** bdc9f6d (chassis, folded into the squash).

**2. Process notes (not deviations in scope).** CI runs only on pull requests, so the tracer's CI proof came after the PR opened, not from the branch push. Run state and logs were read through `gh api` REST. JiT skipped: the executor has no subagent tool; phase-level JiT runs in the ship plan (D-37).

## Checkpoints auto-resolved (D-14)

None.

## Pending

Nothing for this plan. No host evidence is involved.

## Known Stubs

None.

## Threat Flags

None. T-05-06 mitigated (digest pin, grep above); T-05-07 mitigated (direct tuples only, key required).

## Self-Check: PASSED

Chassis main contains 8be434e; the digest grep printed 1 before the worktree was removed; the chassis worktree and branch were removed after the merge.
