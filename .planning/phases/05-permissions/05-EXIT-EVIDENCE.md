# Phase 5: exit evidence (CI half; host half pending: 05-31)

Harry's list of stops, tags and rulings: [HARRY-ACTIONS.md](HARRY-ACTIONS.md).

Update on 2026-12-07: the D-13 grant is done and the `authz` job now runs. `authz` run 47923636692 (push, commit 349eb5e on `claude/out-198-phase-5`, chassis 0.1.11) passed all 12 tests in 8 files: `forged-if-match-412`, `failed-revoke-fails-request`, `retried-revoke-identical`, `permissions-breaker-opens-and-reports-once`, `openfga-stopped-503`, `breaker-opens-and-reports-once`, `openfga-back-recovers`, `foreign-type-refused-direct`, `lost-grant-arrives-by-outbox`, `refusal-audit-once-per-minute`, `cross-tenant-denied`, `creator-owns`. The CI column below is updated from that run. The host column is still pending: plan 05-31 needs Phase 1's stack, which is not built yet (see HARRY-ACTIONS.md, Rulings 5).

Status on 2026-12-01: the host half is pending plan 05-31 (the host run on `harry-msi-server`, a stop for Harry). This file was created by plan 05-28 and records only what ran. No host output is claimed, and no row is marked proven by a run that stopped before its tests. Plan 05-29 added its own rows' clause tests (all pending at the same install step); plan 05-31 fills in the host column (command, full output, date, commit hash).

Source of the clauses: design-checkpoint §6 step 8 "Done when" (`epics/E01-design-the-service-chassis/notes/design-checkpoint.md`), plus RES-04's breaker row (finding S-1; ADR 0020).

## What the CI runs are

- The `authz` workflow (`.github/workflows/authz.yml`, plan 05-28) brings up the test-only stand-in `platform/chain/ci/compose.chain.yaml` (Postgres 18, Kafka 4.4, Debezium Connect 3.7 with sample's and permissions' generated connectors, OpenFGA v1.23.0 on a Postgres datastore with `openfga-migrate` (plan 05-29; it was the memory datastore until then), `fga-init` on the real `fga/fga.mod`) and runs edge-auth, permissions and sample as Node processes, with no Kong (CONTEXT D-04; RESEARCH Pattern 8). Failures are injected by the harness (`platform/e2e/authz/harness.ts`), never by product code. It is evidence, not the Compose proof on the host.
- **The `authz` job cannot run its tests yet.** It installs the Setpiece workspace from GitHub Packages, which needs Harry's Phase 2 D-13 grant (and the registry-resolved `pnpm-lock.yaml` that `lockfile.yml` makes with it). Every `authz` run so far stopped at the step `Install the workspace from GitHub Packages (needs the Phase 2 D-13 grant)` with `ERR_PNPM_NO_LOCKFILE`, and every later step was skipped: run 46701650710 (commit fd4db2f), run 46701864597 (commit a017923), and for plan 05-29's tests run 46710512460 (commit e2bc20c), run 46710781498 (commit 263ba8f) and run 46711336899 (commit 7f6e0b0).
- The `fga` workflow needs no chassis package and runs today: `fga-init` twice against a real OpenFGA on the repository's own `fga/`, one store, and each service's model test against `fga/fga.mod`.
- The chassis runs are the merge CI of the named plan in `Outer-Pale/chassis`: unit and integration tests, not the end-to-end proof.

## Known blocker found by plan 05-28 (FIXED by OUT-328, chassis 0.1.8)

chassis-authz 0.1.7 sends the service token for the direct grant (`grant.ts`) and the revoke (`revoke.ts`) as `authorization: Bearer <token>`, but chassis-http verifies only the `x-chassis-internal-token` header. permissions therefore answers 401 to every direct grant and revoke from sample. Found by a local run of the harness (Postgres 16 stand-in, no Kafka or OpenFGA): `POST /v1/grants` → 401, sample logged `chassis.authz.grant_direct_failed` with `reason: "status 401"`. With the header changed in the installed copy (reverted after), permissions accepted the token and stored the grant. Until a chassis fix ships, `creator-owns` fails on its first read (the grant only arrives later, by the outbox) and every revoke clause fails (05-29). Recorded in `deferred-items.md` for a chassis plan; not fixed here (another repository and a release).

**Fixed:** OUT-328 shipped chassis 0.1.8 (grant.ts and revoke.ts send `x-chassis-internal-token`), and Setpiece is on 0.1.8 (commit 982b835). Plan 05-29 ran the revoke, breaker and foreign-type tests locally on 0.1.8 dev tarballs (Postgres 16, a model-aware fake OpenFGA; not CI evidence): all eight passed, the direct revoke reaching permissions with 204.

## Done-when table

| # | Clause (design-checkpoint §6 step 8) | Test | CI proof | Host proof |
|---|--------|------|----------|------------|
| 1 | 403 plus one audit record per minute | `refusal-audit-once-per-minute` (authz) | passed: `authz` run 47923636692 (commit 349eb5e, 12 of 12 tests ✓); chassis run 46664477735 (05-11, refusal audit) | pending: 05-31 |
| 2 | OpenFGA down gives 503 | `openfga-stopped-503`, `openfga-back-recovers` (authz, `openfga-down.test.ts`) | passed: `authz` run 47923636692 (commit 349eb5e, 12 of 12 tests ✓); chassis run 46661759457 (05-10, fail closed) | pending: 05-31 |
| 3 | a cross-tenant check is denied | `cross-tenant-denied` (authz); the model test's tenant-b denial (`fga`) | passed: `authz` run 47923636692 (commit 349eb5e, 12 of 12 tests ✓); `fga` run 46711336895 (model test green); chassis run 46661759457 (05-10, other-tenant denied with no call) | pending: 05-31 |
| 4 | a failed revoke fails the request | `failed-revoke-fails-request` (authz, `revoke.test.ts`) | passed: `authz` run 47923636692 (commit 349eb5e, 12 of 12 tests ✓); chassis run 46674070469 (05-14) | pending: 05-31 |
| 5 | a retried revoke is identical | `retried-revoke-identical` (authz, `revoke.test.ts`) | passed: `authz` run 47923636692 (commit 349eb5e, 12 of 12 tests ✓); chassis run 46674070469 (05-14) | pending: 05-31 |
| 6 | a lost grant call arrives through the outbox | `lost-grant-arrives-by-outbox` (authz); `creator-owns` (authz) for the direct path | passed: `authz` run 47923636692 (commit 349eb5e, 12 of 12 tests ✓); chassis run 46669859702 (05-13, grant command and direct call) | pending: 05-31 |
| 7 | the generator writes `fga/fga.mod` (base module and every service's module) | `fga.test.ts` in platform/generate; `fga` workflow on the real tree | `generate` run 46656727213 (05-21); `fga` run 46701864830 (fga-init composes the real `fga/fga.mod`, commit a017923) | not applicable (CI clause) |
| 8 | a write call outside `permissions` fails lint | the chassis ESLint config tests (05-04) | chassis run 46653904113 (05-04) | not applicable (CI clause) |
| 9 | the 4.5b gate passes, once R-16 is ruled | 05-37 (blocked) | blocked: AUTHZ-05 waits on Harry's ruling (OUT-5 or a waiver, D-003) | blocked: AUTHZ-05 |
| 10 | a revoke with a forged `If-Match` gets 412 and stores nothing | `forged-if-match-412` (authz, `revoke.test.ts`) | passed: `authz` run 47923636692 (commit 349eb5e, 12 of 12 tests ✓); chassis run 46674070469 (05-14, 412 before the call) | pending: 05-31 |
| 11 | a second `scripts/up` reuses the OpenFGA store | `fga` workflow: fga-init twice, `FGA-SAME-IDS ok`, `FGA-ONE-STORE ok` | `fga` run 46658778359 (05-23, fixture tree); `fga` run 46701864830 (real tree, commit a017923) | pending: 05-31 (`scripts/up` twice) |
| 12 | RES-04: sample's calls to permissions go through a breaker on by default at S-1's values | `permissions-breaker-opens-and-reports-once` (authz, `permissions-breaker.test.ts`; S-1's four values set explicitly in sample's environment) | passed: `authz` run 47923636692 (commit 349eb5e, 12 of 12 tests ✓); chassis runs 46655761318 (05-06, breaker) and 46658576892 (05-08, settings) | pending: 05-31 |
| 13 | RES-04: the openfga breaker opens at S-1's values, reports once, and answers 503 with no call while open | `breaker-opens-and-reports-once` (authz, `openfga-down.test.ts`; chassis defaults, not overridden) | passed: `authz` run 47923636692 (commit 349eb5e, 12 of 12 tests ✓); chassis runs 46655761318 (05-06, breaker) and 46658576892 (05-08, settings) | pending: Phase 6 drill (D-12) |
| 14 | AUTHZ-04: `permissions` refuses a grant on a type the caller does not own, and stores nothing | `foreign-type-refused-direct` (authz, `foreign-type.test.ts`) | passed: `authz` run 47923636692 (commit 349eb5e, 12 of 12 tests ✓) | pending: 05-31 |

Model tests (D-29, D-30): each `services/*/src/authz/model.test.fga.yaml` runs in the `fga` workflow against the real `fga/fga.mod` and prints `FGA-MODEL-TEST-OK <svc>`; the run id is in 05-28-SUMMARY.md.
