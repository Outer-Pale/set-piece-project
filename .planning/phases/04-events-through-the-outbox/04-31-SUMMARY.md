---
phase: 04-events-through-the-outbox
plan: 31
status: complete
completed: 2026-12-08
requires: ["04-30"]
---

# 04-31: Ship Phase 4

- jit:run on the whole Phase 4 diff (base main cb1a6ac, head edf5a3e) ran 7 tests.
  - One caught a gap: a service that declared events but no database got a connector and a `<db>_cdc` secret that `secrets-init` never writes. `buildConnector` now refuses it (PR #63).
  - 7 tests landed. The six vitest ones were discarded by the runner only because its worktrees have no `node_modules`. They were run in the real tree: 226 generator tests passed.
- CLAUDE.md proposal (not applied; Harry decides): proposed Commands lines for the generator tests, `scripts/chain-check` and `scripts/slot-recovery`; the `stack-chain` rule; the Kong `depends_on` rule; and the title-rule question from Phase 2 D-16, "Commit and PR titles use `<type>(<phase>): <what> (<OUT-NNN>)`".
- The PR is Outer-Pale/set-piece-project#24 (https://github.com/Outer-Pale/set-piece-project/pull/24), `claude/out-197-phase-4` into main. Its body has the evidence, gate G3, the tags with SHAs and "For Harry".
