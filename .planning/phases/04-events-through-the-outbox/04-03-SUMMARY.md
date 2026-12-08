---
phase: 04-events-through-the-outbox
plan: 03
subsystem: chassis-events
tags: [kafka, supply-chain, eslint, chassis]
requires: []
provides:
  - "@platformatic/kafka 2.19.0 (exact) in chassis-events"
  - "Kafka client import ban in the shared ESLint config"
affects: [04-13, 04-15, 04-18, 04-20]
tech-stack:
  added: ["@platformatic/kafka 2.19.0"]
  patterns: ["one no-restricted-imports entry with two path lists"]
key-files:
  modified:
    - "chassis:pnpm-workspace.yaml"
    - "chassis:pnpm-lock.yaml"
    - "chassis:packages/chassis-events/package.json"
    - "chassis:packages/chassis-eslint-config/index.js"
  created:
    - "chassis:packages/chassis-events/src/kafka.ts"
    - "chassis:packages/chassis-events/test/client.test.ts"
    - "chassis:packages/chassis-eslint-config/test/no-kafka-import.test.mjs"
    - "chassis:packages/chassis-eslint-config/test/fixtures/imports-kafka.ts"
    - "chassis:.changeset/04-03-kafka-client.md"
decisions:
  - "Exact pin 2.19.0 in the catalog; the chassis repo has no Renovate config, so the pin is the protection (RESEARCH Pitfall 11)"
status: complete
actuals:
  tokens: 9000
  tasks: 3
  commits: 2
---

# Phase 4 Plan 03: The Kafka client in chassis-events only Summary

`chassis-events` now holds `@platformatic/kafka` 2.19.0 (exact) with chassis-core, chassis-db, typebox and the otel api, and the shared ESLint config bans Kafka client imports everywhere else.

## Result

- Chassis PR: https://github.com/Outer-Pale/chassis/pull/31 (Linear OUT-256), squash-merged as `812227fd1267c2acfede17c00215477213c542f2`.
- CI run: 46602648725 (ci), success. The log shows the four `no-kafka-import` tests and `test/client.test.ts (1 test)` passing.
- Branch commits before squash: `434b9cd` (task 2), `407436d` (task 3). Chassis worktree removed after merge.
- Local checks: `pnpm -r build` has no `ERR_PNPM_TASK_CYCLE`; `pnpm install` reported no `ERR_PNPM_IGNORED_BUILDS`; `pnpm check` passes; `chassis-events` test passes; eslint-config tests: 8 pass (the three new cases were red before the rule change).
- No file in `chassis-db/src` or `chassis-testing/src` mentions chassis-events (count 0).
- Changeset: patch for chassis-events and chassis-eslint-config.

## Checkpoints auto-resolved (D-14)

Task 1, package legitimacy for `@platformatic/kafka` 2.19.0: approved. `npm view @platformatic/kafka@2.19.0 ...` printed:

```
version = '2.19.0'
repository.url = 'git+https://github.com/platformatic/kafka.git'
license = 'Apache-2.0'
engines.node = '>= 22.22.0 || >= 24.6.0'
dist.attestations.provenance.predicateType = 'https://slsa.dev/provenance/v1'
```

No `scripts.postinstall`. Publish date: 2.19.0 on 2026-11-24T08:52:40Z (7 days old); 2.20.0 on 2026-11-25T15:13:37Z (6 days), not taken. Note: the plan said "no `time.2.19.0` field via the dotted path", so the dates came from `npm view ... time --json`. Engines `>= 24.6.0` covers Node 26.

## How chassis-events passes the shared lint config

It does not need an override: no chassis package (chassis-db included, which imports `pg`) is linted with the shared config. The config applies to services and the template, where the ban matters. `chassis-events/src/kafka.ts` therefore imports the client directly.

## Deviations from Plan

None in behaviour. `kafkaOptions` is internal (not exported from `index.ts`), so API Extractor reports nothing new.

## JiT

Skipped: dependency wiring and one lint path list whose own new tests pin the behaviour (most changed lines are the lockfile).

## Pending

Nothing for Harry. The plan's Linear sub-issue OUT-256 is for the orchestrator to close.

## Self-Check: PASSED

PR merged (812227f), CI green, files present on chassis main.
