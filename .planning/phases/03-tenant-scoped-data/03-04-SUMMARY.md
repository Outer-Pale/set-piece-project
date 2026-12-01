---
phase: 03-tenant-scoped-data
plan: 04
subsystem: platform-secrets
tags: [scram, postgres, secrets, node-test]
requires: []
provides:
  - scripts/scram.mjs (scramVerifier, scramKeys)
  - scripts/db-secrets.mjs (database part of secrets-init)
  - platform/generate/db-name.ts (dbName)
affects: [03-07, 03-10, 03-13]
tech-stack:
  added: []
  patterns: [node:test for scripts, no-dependency SCRAM via node:crypto]
key-files:
  created:
    - scripts/scram.mjs
    - scripts/db-secrets.mjs
    - scripts/test/scram.test.mjs
    - scripts/test/db-secrets.test.mjs
    - platform/generate/db-name.ts
    - platform/generate/test/db-name.test.ts
  modified:
    - .github/workflows/generate.yml
key-decisions:
  - "db-secrets exports dbSecrets() and runs as a CLI only when invoked directly, so tests call it in-process"
  - "scramKeys() exported beside scramVerifier() (which returns the string) so tests can verify the RFC vector"
requirements-completed: [DATA-01]
status: complete
duration: 15min
completed: 2026-12-01
commits: 2
plan_head_before: ccc3e09db340454bebf6b526094d52c4ddac89fb
plan_head_after: 407c022d8a11230f57a1b17d816676b92a5c6edb
actuals:
  tokens: 6000
  tasks: 2
  commits: 2
---

# Phase 3 Plan 04: SCRAM verifiers and database secrets Summary

SCRAM-SHA-256 verifier (node:crypto, no dependency) proven against RFC 7677, and `scripts/db-secrets.mjs`, which writes owner/app/cdc passwords and `.scram` verifiers for each service whose declarations carry `database`.

## Commits (Setpiece, branch claude/out-196-phase-3)

- 28dd4e6 feat(03): SCRAM verifier and database secrets script (OUT-196) (Task 1)
- 407c022 ci(03): run the scripts tests in the generate workflow (OUT-196) (Task 2)

CI: `generate` run 46580735187 green on 407c022, including `node --test scripts/test/`.

## CLI usage (for plan 03-13)

```
node scripts/db-secrets.mjs --secrets <dir> [--root <repo>]
```

Prints `wrote <file name>` per file written (never a password). `--root` defaults to the repo root. A missing `--secrets` exits 2 with a usage line. Passwords are written only when absent; a `.scram` file is written when absent or when its password was just written. Files are mode 0444, no trailing newline. The script imports `platform/generate/inputs.ts`, which needs `pnpm --dir platform/generate install` (typebox) to have run on the host.

## Checks run

- `node --test scripts/test/`: 9 pass, 0 fail (RFC 7677 vector, six files with mode and newline checks, re-run unchanged in content and mtime, no files without `database`, `sample-peer`, deleted verifier recreated and verified, usage exit, stdout has no password).
- `pnpm --dir platform/generate test`: 8 files, 99 tests pass (includes `db-name`).

## Deviations from Plan

None in substance. Task 2's behaviour tests were written together with Task 1's code, so Task 2 contained only the CI step; the test cases are all present and passing.

## Notes

- `services` workflow run 46580735299 fails with "workflow file issue". The same workflow fails on the base commit ccc3e09, so it is pre-existing and unrelated to this plan. Not touched.
- No host evidence needed or faked; nothing pending for this plan. No tags.

## Checkpoints auto-resolved (D-14)

None.

## Known Stubs

None.

## Threat Flags

None.

## Self-Check: PASSED
