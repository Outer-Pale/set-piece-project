# Phase 6: actions and notes for Harry

Phase 6 has no gate.

## Needs Harry

- **Breaker review (06-16, D-04):** accept or change the recommendation in [06-EXIT-EVIDENCE.md](06-EXIT-EVIDENCE.md#breaker-review-context-d-04): keep the S-1 breaker values.
- **Host run (06-15), optional:** 06-15 now runs in the `resilience` workflow, not on the host (re-planned 8 Dec 2026, as 04-29 and 05-31 were). To see the drill on `harry-msi-server` as well, run from this branch: `scripts/up`, then `scripts/failure-drill`. It needs `pnpm --dir platform/e2e install` for the vitest checks; `--dry-run` touches nothing.

## Open findings

- When Postgres stops, a request that reaches a service before its `/readyz` fails gets 500 `internal-error` with `retryable: false`. Kong answers 503 about 3 s later. A chassis follow-up could map a lost database connection to 503 with `retryable: true`.
- SC-1's "consumers resume from their offsets" is not proven separately (06-11 SUMMARY).
- Project instructions and the chassis CLAUDE.md still say chassis 0.1.11; every phase branch from Phase 5 up is on 0.1.12 (06-08).
