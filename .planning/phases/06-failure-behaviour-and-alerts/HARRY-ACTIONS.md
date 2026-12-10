# Phase 6: actions and notes for Harry

Phase 6 has no gate.

## Needs Harry

- **Breaker review (06-16, D-04): done.** Harry kept the S-1 values on 9 Dec 2026. Was: accept or change the recommendation in [06-EXIT-EVIDENCE.md](06-EXIT-EVIDENCE.md#breaker-review-context-d-04): keep the S-1 breaker values.
- **Alert thresholds (06-16): done.** Harry kept all three on 9 Dec 2026. Was: confirm the starting thresholds still stand now that the drill has run: slot lag at 25% of `max_slot_wal_keep_size`, consumer lag above 100 for 2 min, breaker open for 30 s. All three fired and cleared in the drill.
- **Host run (06-15), optional:** 06-15 now runs in the `resilience` workflow, not on the host (re-planned 8 Dec 2026, as 04-29 and 05-31 were). To see the drill on `harry-msi-server` as well, run from this branch, at the repo root: `pnpm install --frozen-lockfile`, `scripts/up --dev` (the drill logs in the seeded test users), `set -a; . ./.env.dev; set +a`, then `scripts/failure-drill`. `--dry-run` touches nothing.

## Open findings

- When Postgres stops, a request that reaches a service before its `/readyz` fails gets 500 `internal-error` with `retryable: false`. Kong answers 503 about 3 s later. A chassis follow-up could map a lost database connection to 503 with `retryable: true`.
- SC-1's "consumers resume from their offsets" is not proven separately (06-11 SUMMARY).
- The claude.ai project instructions still say Phases 2 and 3 track chassis 0.1.11. Phase 5 and every branch above it are on 0.1.12 (06-08).
