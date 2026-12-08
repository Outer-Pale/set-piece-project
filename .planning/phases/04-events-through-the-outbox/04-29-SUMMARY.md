---
phase: 04-events-through-the-outbox
plan: 29
status: complete
subsystem: platform-chain-stack
tags: [chain, stack-chain, actions, kafka, kong, tempo, loki]
requires: ["04-28", "01-12", "03-13"]
provides:
  - ".github/workflows/stack-chain.yml: Phase 1's stack up from a clean checkout, then scripts/chain-check against it"
  - "04-EXIT-EVIDENCE.md: every Done-when clause with its stack or CI proof"
affects: [04-30, 04-31]
---

# 04-29: the chain on Phase 1's stack, in Actions

Re-planned on 7 Dec 2026 (Harry) from a host run to the `stack-chain` workflow.

## Result

- `stack-chain` run 48076636391, commit ef3a35a: all 26 host tests passed. Evidence: [04-EXIT-EVIDENCE.md](04-EXIT-EVIDENCE.md), section "Stack run (04-29)", and the run's `stack-chain-evidence` artifact.
- Every Done-when clause now has recorded proof; no row is pending.

## Task 1: reconcile with Phase 1's real stack

Landed in PR #45 (squash a3f6d39 on `claude/out-197-phase-4`) and PR #58:

- Phase 1 and Phase 3 merged in through Phase 3, then main at cb1a6ac; generated files regenerated (`kafka/init.sh` now written executable).
- Kafka console tools run in the test-only `chain-kafka` container (`platform/chain/overrides/kafka-tools.yaml`); `KAFKA_TOOLS` in `platform/chain/src/target.ts` picks `kafka` in CI and `chain-kafka` on the stack.
- `psqlExec` in `platform/chain/src/psql.ts`: superuser over TCP with `SET ROLE`, because Phase 1's `pg_hba` has no local socket trust.
- `kafka-init` test writes the admin client config from `/run/secrets/kafka_admin`.
- `edge.ts`: tenant from Keycloak's organization claim; test password and Kong certificate from `secrets/`.
- `logs.ts`: Loki selector by the `service` field.
- `kong-ready.ts` setup and waits after `sample` is recreated (Kong's health checker marks it down first).
- `scripts/chain-check`: starts and removes `chain-kafka`, deletes its test topics, refuses a deployed host.
- `scripts/build-local` writes `IMAGE_INIT`; `edge.yml` and `stack-chain.yml` log in to GHCR for the private init image.
- The `chain` job keeps the stand-in in `platform/chain/ci/`: it runs on every chain change in minutes, while `stack-chain` brings the whole stack up (about 25 minutes) and is paths-filtered.

## Deviations from 04-28

- `failed-task-restarted-by-up` runs `scripts/up --dev` (plain `scripts/up` dropped the test users and the faults override), then re-applies the faults override to `sample`.
- `trace-continues-across-kafka` reads the trace id from the record's `ce_traceparent` and checks it is sampled, instead of asserting the caller's trace id. Kong forwarded an unsampled trace at its default 1% rate, so `compose.base.yaml` takes Phase 6's 06-07 lines early (`KONG_TRACING_SAMPLING_RATE: "1.0"`, `KONG_TRACING_INSTRUMENTATIONS: all`, same text so the merge up is clean). `sample` adopting the caller's trace stays Phase 6.
- An agent review had removed Kong's `depends_on` on the routed services; the `edge` workflow then got 503 because Kong kept the failed DNS lookup for `sample`. Restored (PR #58).

## Open

- `scripts/down` (from Phase 1, same on main) fails when `IMAGE_EDGE_AUTH` is set: it adds `compose.services.yaml` to the spike overlay, and Compose refuses `edge-auth`'s repeated `security_opt`. `stack-chain` now calls it without `.env.dev`, as `edge.yml` does. Left for Phase 1's owner.

- One-off `edge` flake on ef3a35a (run 48076636431, attempt 1): `service-check`'s "sample started with the Collector down still gets its lines to Loki" found no start-up line in 180 s; the Collector had been logging failed exports to `otel-lgtm` before the stop. The re-run of the failed job passed. Watch for it in Phase 6, which raises Kong's span volume.
- One-off Kong K-2 flake (run 47998705404) recorded in 01-03-SUMMARY; not seen in these runs.
