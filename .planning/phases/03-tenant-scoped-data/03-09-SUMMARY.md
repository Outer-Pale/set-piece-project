---
phase: 03-tenant-scoped-data
plan: 09
subsystem: chassis-testing
tags: [migrations, squawk, ci-gates]
requires: [03-01]
provides: ["migrationGates() in @outer-pale/chassis-testing"]
affects: [03-19]
tech-stack:
  added: ["squawk-cli 2.73.0"]
key-files:
  created:
    - "chassis:packages/chassis-testing/src/migration-gates.ts"
    - "chassis:packages/chassis-testing/test/migration-gates.test.ts"
    - "chassis:packages/chassis-testing/test/fixtures/migration-gates/"
    - "chassis:.changeset/03-09-migration-gates.md"
  modified:
    - "chassis:packages/chassis-testing/src/index.ts"
    - "chassis:packages/chassis-testing/package.json"
    - "chassis:packages/chassis-testing/etc/chassis-testing.api.md"
    - "chassis:pnpm-lock.yaml"
decisions:
  - "A no-transaction file may hold `set` lines (its timeouts) plus exactly one other statement"
  - "Inside a git repository, a missing or unknown baseRef is a finding (gate base-ref), not a skip"
status: complete
chassis_pr: "https://github.com/Outer-Pale/chassis/pull/19"
chassis_merge_sha: 519a0ae83914a41b8796c03c82439e6f32cb4fae
chassis_ci_run: 46581841194
---

# Phase 3 Plan 09: Migration file gates Summary

`migrationGates({ dir, baseRef })` in chassis-testing runs squawk 2.73.0 filtered to the enforced rules, plus released-file immutability, additive-only, file-name and no-transaction one-statement gates, each proven red on its own fixture.

## Tasks

1. Legitimacy checkpoint: auto-resolved (below).
2. Tracer: `pass` gives `ok: true`; `fail-index` gives `require-concurrent-index-creation`.
3. Remaining gates, exports, API report, changeset; PR #19 squash-merged at 519a0ae (CI run 46581841194 green; `test/migration-gates.test.ts` 12 tests passed in CI). Single task commit before squash: 7c052bb.

## Checkpoints auto-resolved (D-14)

Task 1 (package legitimacy, squawk-cli 2.73.0): approved. `npm view squawk-cli@2.73.0 repository.url scripts.postinstall optionalDependencies` printed `repository.url = 'git+ssh://git@github.com/sbdchd/squawk.git'`, no `scripts.postinstall` (empty), and optionalDependencies `@squawk-cli/linux-x64`, `win32-x64`, `darwin-x64`, `linux-arm64`, `darwin-arm64`, `linux-x64-musl`, `linux-arm64-musl`, all 2.73.0. pnpm install passed chassis supply-chain policies with `strictDepBuilds` unchanged.

## Deviations from Plan

**1. [Rule 1 - Bug] squawk 2.73 names the not-null rule `adding-required-field`**
- Found during: Task 3 fixture run. RESEARCH named `adding-not-nullable-field`, which never fires.
- Fix: `ENFORCED_RULES` lists both names, so a fixture and a future rename both work.

**2. [Rule 1 - Bug] `fail-index/0001_init.sql` holds only the `create index`**
- squawk exempts an index on a table created in the same file (`--assume-in-transaction`), so the plan's fixture with a `create table` passed. The fixture assumes the table exists.

**3. [Rule 2] A no-transaction file's `set` lines are not counted**
- A no-transaction file needs plain `set` timeouts (RESEARCH Pitfall 2), so "one statement" means one besides `set`.

**4. Fixture layout:** `fail-released` holds `base/` and `head/` copies; the test commits `base` in a temporary repository and copies `head` over it. Additive findings apply to every file (released files are already immutable). squawk runs with cwd in the temp directory so a service's `.squawk.toml` cannot weaken the gate.

JiT: skipped (new additive module, a failing fixture per gate).

## Pending / Needs Harry

Nothing. No host evidence is needed for this plan. Plan 03-19 wires `migrationGates` into template v3 (the chassis release is plan 03-18).

## Self-Check: PASSED

Merge SHA 519a0ae is on chassis main; migration-gates.ts present in the merge. The chassis worktree /home/user/chassis-p3-09 is removed.
