# Phase 4: Events through the outbox - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-01
**Phase:** 04-events-through-the-outbox
**Mode:** `--auto` (unattended run; Harry's standing ruling of 1 Dec 2026: infer earlier phases' results). Every area took the recommended option in one pass; no question was put to Harry.
**Areas discussed:** Earlier phases, Event tables (OQ-3), Package direction, A-6 and creates, Data-migration helper, Schema URL (OQ-1), Revision checks without tags, `cmd.*` retention (OQ-2), Consumer names, Init image signing, Test-only behaviour, Where the chain runs, Delivery

---

## Earlier phases
| Option | Description | Selected |
|--------|-------------|----------|
| Assume Phases 1 to 3 pass and build on their recorded interfaces | Harry's standing ruling; reconcile if they differ | ✓ |
| Wait for host evidence from Phases 1 to 3 | Blocks the unattended run | |
**Choice:** [auto] recommended. D-01 to D-03.

## Event tables (OQ-3)
| Option | Description | Selected |
|--------|-------------|----------|
| `chassis-db` ships them as `0002_events.sql` on the chassis track | §4.14 governs over §3.3; Phase 3 shipped only `0001_idempotency.sql` | ✓ |
| `chassis-events` ships its own DDL | Contradicts §4.14 | |
**Choice:** [auto] recommended. D-05, with the 26 Nov `ce_specversion` erratum.

## Package direction
| Option | Description | Selected |
|--------|-------------|----------|
| `chassis-events` depends on `chassis-db`; `chassis-db` exposes an extension seam | No cycle; matches Phase 3 D-04's direction | ✓ |
| `chassis-db` imports `chassis-events` | Pulls Kafka into every database user | |
**Choice:** [auto] recommended. D-07.

## A-6 and creates
| Option | Description | Selected |
|--------|-------------|----------|
| A-6 on for every `Db` with `events(...)`; add `trx.create` so version 1 publishes | M0025 "every change published, no gaps" | ✓ |
| A-6 only for `trx.change` | Leaves creates unpublished | |
**Choice:** [auto] recommended. D-10.

## Data-migration helper (A-7)
| Option | Description | Selected |
|--------|-------------|----------|
| Helper in `chassis-db`, typed structurally against `publish`; tested, no runner CLI | §3.3 places it in `chassis-db`; skeleton has no backfill | ✓ |
| Helper in `chassis-events` | Departs from §3.3 | |
| Helper plus a runner CLI | Speculative | |
**Choice:** [auto] recommended. D-11.

## Schema URL (OQ-1)
| Option | Description | Selected |
|--------|-------------|----------|
| R-1's no-domain form `https://outer-pale.github.io/set-piece-project/<svc>/<ce_type>/<rev>.json`, matching Phase 2 D-09; Harry confirms before G3 | Only form a source names concretely | ✓ |
| Block until Harry names a domain | Stops the run | |
**Choice:** [auto] recommended, flagged one-way. D-13 (also reserves the service name `problems`).

## Revision checks without tags
| Option | Description | Selected |
|--------|-------------|----------|
| `schemaGates` in `chassis-testing`, run from service tests with `SCHEMAS_BASE_REF`; reusable workflow pinned by SHA | Works without tags, like `migrationGates` | ✓ |
| Only in the tagged reusable workflow | `services.yml` is already blocked on a missing tag | |
**Choice:** [auto] recommended. D-15, D-16.

## `cmd.*` retention (OQ-2)
| Option | Description | Selected |
|--------|-------------|----------|
| 30 days | The spec's proposal (C0011 default, R-10 baseline) | ✓ |
| No time limit | Not required by R-10 for commands | |
**Choice:** [auto] recommended; Harry to confirm. D-19.

## Consumer names
| Option | Description | Selected |
|--------|-------------|----------|
| Subscriber = group id = `<svc>.<subscription>`, ACL on prefix `<svc>.` | One name across Kafka and the inbox tables | ✓ |
**Choice:** [auto] recommended. D-20.

## Init image signing
| Option | Description | Selected |
|--------|-------------|----------|
| Build, push and sign from the phase branch; prove exact identity for that ref; re-prove `refs/heads/main` after merge; deploy wiring stays Phase 7 | Fits one PR at the end and no tags | ✓ |
| Sign only on `main` | No evidence until after the merge | |
**Choice:** [auto] recommended. D-22.

## Test-only behaviour
| Option | Description | Selected |
|--------|-------------|----------|
| Test-only handlers and paths off unless `testing.faults` is true, set only by the chain override; fixture service built from template v4 | Keeps faults out of a normal `scripts/up` | ✓ |
**Choice:** [auto] recommended. D-29.

## Where the chain runs
| Option | Description | Selected |
|--------|-------------|----------|
| CI chain job for connector-level clauses, then the full chain on `harry-msi-server` as exit evidence | Evidence before the host is free | ✓ |
| Host only | Everything waits on the host | |
**Choice:** [auto] recommended. D-04, D-31.

## Delivery
| Option | Description | Selected |
|--------|-------------|----------|
| Phase 3's delivery model plus the run's lessons (no tags, tarballs, one chassis PR per plan, 0.1.x, one Setpiece PR) | Carried forward | ✓ |
**Choice:** [auto] recommended. D-33 to D-37.

## Claude's Discretion
Plan split; the extension seam's shape and the declarations fields; checker, validator and Testcontainers module choices; fixture name, `platform/index.json` mount path, chain layout, runbook script name; test parameters.

## Deferred Ideas
Phase 5 (grants, P-5, owned types); Phase 6 (alerts, slot query, consumer lag); Phase 7 (deploy pin, P-14); after the skeleton (pruning, snapshot route, views); a data-migration runner CLI.
