# E08 · Permissions · plan (build step 8)

> **Superseded 30 Nov 2026.** This plan's issue list is retired, and its Linear issues are canceled. The work is now planned through GSD: see the matching phase in [`.planning/ROADMAP.md`](../../../.planning/ROADMAP.md), which has one Linear issue per phase. The plan stays as reference for that phase.

Status: r2 passed plan review (reviews/plan-r2.md), with its four minor findings applied. Issues created in Linear (OUT-93 to OUT-110, Backlog, with their blocking relations). Built from `spec.md` (r3, passed). Each issue is one PR of about 400 changed lines or fewer, names the requirements it meets (spec §3) and the test that proves it, and passes INVEST.

**Nothing here can start yet.** Every issue extends packages from steps 3 to 7 (spec §2), and `Outer-Pale/chassis` and `Outer-Pale/set-piece-project` have no code yet. Issues 16 and 17 also wait for OUT-5 to accept 4.5b. Chassis issues test against fakes for OpenFGA, `edge-auth` and `permissions`, or a test service inside the package; every assertion that needs `sample`, `relationship_version` or the running platform is in issue 18.

Repos: **chassis** = `Outer-Pale/chassis` (packages); **setpiece** = `Outer-Pale/set-piece-project` (platform services, generator, Compose).

| # | Linear | Issue | Repo | Requirements | Named test(s) | Needs |
|---|---|---|---|---|---|---|
| 1 | [OUT-93](https://linear.app/outer-pale/issue/OUT-93) | Outbound client: undici and cockatiel with retries, retry budget, bulkhead and breaker | chassis (`chassis-core`) | R7a | E08-7a | — |
| 2 | [OUT-94](https://linear.app/outer-pale/issue/OUT-94) | Outbound client: deadline and timeouts; breaker settings for OpenFGA and `permissions` stated in config, with documented provisional values for Harry to confirm (Q-3, D-005) | chassis (`chassis-core`) | R7b, R7d | E08-7b, E08-7d | 1 |
| 3 | [OUT-95](https://linear.app/outer-pale/issue/OUT-95) | Service-context token source, with 60 s cache per target and tenant | chassis (`chassis-core`) | R22 (client half) | E08-22 (cache and `sub = svc:<name>` cases, against a fake `edge-auth`) | 1 |
| 4 | [OUT-96](https://linear.app/outer-pale/issue/OUT-96) | `edge-auth` `/v1/service-tokens`, client-secret files from `scripts/secrets-init`, and the generated `calls` part of `clients.json` | setpiece | R22 (server half), R23 | E08-22 (refusal cases), E08-23 | — |
| 5 | [OUT-97](https://linear.app/outer-pale/issue/OUT-97) | `chassis-authz` checks: `can`/`allowed`, subject from the token, cross-tenant refusal before OpenFGA, transport through the outbound client, 503 Problem when a check can't be made | chassis (`chassis-authz`) | R1, R3 (unit), R4 (chassis half), R7 | E08-1, E08-3 (unit), E08-4 (unit), E08-7 | 1 |
| 6 | [OUT-98](https://linear.app/outer-pale/issue/OUT-98) | `chassis-authz` declared relations and sensitivity; consistency choice from sensitivity and an internal "this request wrote" flag; per-request memo; `which` and `BatchCheck` | chassis (`chassis-authz`) | R5 (unit, via the flag), R6, R6a, R7c | E08-5 (unit), E08-6, E08-6a, E08-7c | 5 |
| 7 | [OUT-99](https://linear.app/outer-pale/issue/OUT-99) | Refusals: 403 with one audit record per minute plus a metric; final refusal in a message handler | chassis (`chassis-authz`) | R2, R21a | E08-2, E08-21a (on a test service in the package) | 5 |
| 8 | [OUT-100](https://linear.app/outer-pale/issue/OUT-100) | `ctx.revoke`: before the transaction, `If-Match` 428 and 412, version *n*+1, derived idempotency key, aggregate binding; sets the "wrote" flag | chassis (`chassis-authz`) | R8 (unit), R9, R10, R11 (revoke half), R5 (after-revoke case) | E08-8 (unit), E08-9 (no call reaches the fake `permissions`), E08-10, E08-11, E08-5 | 3, 5, 6 |
| 9 | [OUT-101](https://linear.app/outer-pale/issue/OUT-101) | `authz()` in `defineService` adds `permissions` to command targets and `calls`; P-5 `authclaims` on `cmd.<me>` | chassis (`chassis-core`, `chassis-events`) | R13, R15 | E08-13, E08-15 | 5 |
| 10 | [OUT-102](https://linear.app/outer-pale/issue/OUT-102) | `trx.grant`: outbox command always, direct call after commit with a short wait; sets the "wrote" flag | chassis (`chassis-authz`, `chassis-events`) | R11 (grant half), R12 (unit), R5 (after-grant case) | E08-11, E08-12 (unit), E08-5 | 3, 5, 6, 9 |
| 11 | [OUT-103](https://linear.app/outer-pale/issue/OUT-103) | `onBehalfOf` in the chassis: accepted only from a service-context caller on a route declaring `acceptsOnBehalfOf`; sets only the envelope's actor; checks keep the token's `sub` | chassis (`chassis-http`, `chassis-events`) | R16 (chassis half) | E08-16 (envelope cases, on a test service) | 3, 5, 9 |
| 12 | [OUT-104](https://linear.app/outer-pale/issue/OUT-104) | Lint rules (no OpenFGA writes outside `permissions`, no role checks anywhere, no direct `@openfga/sdk` import outside the chassis), and the `chassis-authz` write entry point that lint allows only in `permissions` (Q-5) | chassis (`chassis-eslint-config`, `chassis-authz`) | R14 | E08-14 | 5 |
| 13 | [OUT-105](https://linear.app/outer-pale/issue/OUT-105) | Base model module, `fga/fga.mod` generator, `fga-init` (store by fixed name, model only on change, `generated/fga.env`), `fga` CLI in the init image | setpiece | R24, R25 (unit), R27 | E08-24, E08-25 (unit: run twice on a test OpenFGA), E08-27 | — |
| 14 | [OUT-106](https://linear.app/outer-pale/issue/OUT-106) | Template v5: `src/authz/model.fga` and `model.test.fga.yaml` with a cross-tenant denial, run in CI; `sample` regenerated | chassis (`create-service`), setpiece (`sample`) | R4 (model half), R26 | E08-4 (`fga model test`), E08-26 | 6, 13 |
| 15 | [OUT-107](https://linear.app/outer-pale/issue/OUT-107) | `permissions` service: `/v1/grants` and revoke routes, type ownership from declarations, a plain versioned write that drops an older version; the generator refuses `acceptsOnBehalfOf` in any other service | setpiece | R16 (generator half), R17 (direct path), R18 | E08-16 (generator fixture), E08-17, E08-18 | 3, 4, 8, 9, 10, 11, 12, 13, 14 |
| 16 | [OUT-108](https://linear.app/outer-pale/issue/OUT-108) | `permissions` 4.5b write path: `relationship_version` with tenant and RLS and the tenant in the lock key, store-first converge (steps 1–6), `ev.permissions.relationship` only when the upsert changed a row, the `cmd.permissions` handler in 4.5b order with ownership by the stamped `ce_source` | setpiece | R19 (algorithm), R20, R21, R17 (outbox path) | E08-20, E08-21, E08-17 (outbox case) | 15, **OUT-5 acceptance** |
| 17 | [OUT-109](https://linear.app/outer-pale/issue/OUT-109) | The 4.5b gate: a thousand grant/revoke races on one relationship, a lock session killed mid-write in the round 9 interleaving, a crash after the OpenFGA call | setpiece | R19 (gate) | E08-19a, E08-19b, E08-19c | 16 |
| 18 | [OUT-110](https://linear.app/outer-pale/issue/OUT-110) | Step 8 on Compose: the exit criterion end to end, plus the assertions that need the platform (E08-9's `relationship_version` unchanged; E08-22's request-context revoke from `sample` carries `sub = svc:sample`; E08-21a in `sample`) | setpiece | R3, R5 (e2e), R7e, R8, R12, R25 (e2e), and the exit criterion | E08-3, E08-5 (e2e), E08-7e, E08-8, E08-9, E08-12, E08-21a, E08-22, E08-25 | 1 to 17 |

## Order

1 → 2 → … → 18, in number order. No issue needs a later one. 4 and 13 depend on nothing in this plan and can move earlier. Issue 16 replaces issue 15's plain versioned store with the 4.5b store; until OUT-5 accepts 4.5b, issue 15's store is what runs.

## Coverage

Every requirement in spec §3 is in at least one issue: R1 (5), R2 (7), R3 (5, 18), R4 (5, 14), R5 (6, 8, 10, 18), R6 (6), R6a (6), R7 (5), R7a (1), R7b (2), R7c (6), R7d (2), R7e (18), R8 (8, 18), R9 (8, 18), R10 (8), R11 (8, 10), R12 (10, 18), R13 (9), R14 (12), R15 (9), R16 (11, 15), R17 (15, 16), R18 (15), R19 (16, 17), R20 (16), R21 (16), R21a (7, 18), R22 (3, 4, 18), R23 (4), R24 (13), R25 (13, 18), R26 (14), R27 (13).

## Size notes

The largest is 15. If it, or 16, goes past about 400 lines, split it at the time and log it.

## Open questions carried from the spec

Q-3 (breaker thresholds): issue 2 ships documented provisional values for Harry to confirm (D-005). Q-5 (how `permissions` writes): settled in issue 12 as a `chassis-authz` write entry point that lint allows only in `permissions`.
