# Phase 5: Permissions - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-01
**Phase:** 05-permissions
**Mode:** `--auto` (unattended run; Harry's standing ruling of 1 Dec 2026: infer earlier phases' results). Every area took the recommended option in one pass; no question was put to Harry.
**Areas discussed:** Earlier phases, Where the checks run, Outbound client home, Breaker values (Q-3), OpenFGA transport, Refusal audit window, Grant wait, Revoke, Wire contract, Type names, The store before OUT-5, Ownership, `OUTSIDE_NOT_RETRIABLE`, `Db<DB>` cast, AUTHZ-05, Service tokens, `fga-init` store, Template v5, Delivery

---

## Earlier phases
| Option | Description | Selected |
|--------|-------------|----------|
| Assume Phases 1 to 4 pass, G3 go, D-13/D-19/D-24 confirmed | Harry's standing ruling | ✓ |
| Wait for G3 evidence | Blocks the unattended run | |
**Choice:** [auto] recommended. D-01 to D-03.

## Where the checks run
| Option | Description | Selected |
|--------|-------------|----------|
| Extend the CI chain stand-in with OpenFGA and a process-level authz job; host last | Evidence before the host is free (Phase 4 D-04 pattern) | ✓ |
| Host only | Waits on `harry-msi-server` for every clause | |
**Choice:** [auto] recommended. D-04.

## Outbound client home
| Option | Description | Selected |
|--------|-------------|----------|
| `chassis-core`, budget passed in | E08 plan issues 1 to 3; no import of `chassis-http` | ✓ |
| `chassis-http` | design-checkpoint §5 row 21 names it, but `chassis-authz` and the token source would need http for every caller | |
**Choice:** [auto] recommended. D-05.

## Breaker values (Q-3)
| Option | Description | Selected |
|--------|-------------|----------|
| S-1's values on every target, stated explicitly for `openfga` and `permissions` | Settled in S5 finding S-1; RES-04 confirmed by Harry 1 Dec | ✓ |
| Separate values per target | No source | |
**Choice:** [auto] recommended. D-06, D-07.

## OpenFGA transport
| Option | Description | Selected |
|--------|-------------|----------|
| SDK if its transport can be the outbound client, else direct HTTP; researcher decides | §3.3 requires the outbound client | ✓ |
| SDK with its own HTTP stack | Breaker would not apply to checks | |
**Choice:** [auto] recommended. D-09.

## Refusal audit window
| Option | Description | Selected |
|--------|-------------|----------|
| In-process window; type `<svc>.audit.refusal.v1` | One replica per service in the skeleton; a restart errs safe | ✓ |
| A chassis table for the window | An immutable migration for a skeleton need | |
**Choice:** [auto] recommended, type name flagged one-way. D-11.

## Grant wait
| Option | Description | Selected |
|--------|-------------|----------|
| 2 s, capped by the remaining budget | No source gives a value | ✓ |
**Choice:** [auto] recommended. D-13.

## Revoke and A-2
| Option | Description | Selected |
|--------|-------------|----------|
| §4.5 as written; no tie rule | A-2 belongs to OUT-5; less access is the safe direction | ✓ |
| Provisional revokes | OUT-5's candidate, not ruled | |
**Choice:** [auto] recommended. D-14, D-15.

## Wire contract
| Option | Description | Selected |
|--------|-------------|----------|
| `chassis-authz` owns the grant command schema and bodies; Setpiece's contract copies them with a CI equality check | No chassis dependency on Setpiece (ADR 0002) | ✓ |
| Chassis depends on `@outer-pale/permissions-contract` | Reverses the repository direction | |
**Choice:** [auto] recommended, costly. D-16.

## Type names
| Option | Description | Selected |
|--------|-------------|----------|
| `permissions.grant.v1`; `permissions.relationship.granted.v1` and `.revoked.v1` | Phase 4's naming form | ✓ |
**Choice:** [auto] recommended, one-way, Harry to confirm. D-17.

## The store before OUT-5
| Option | Description | Selected |
|--------|-------------|----------|
| Plain versioned store shaped as 4.5b steps 2 to 4, tenant and RLS now | E08 plan issue 15; accepting 4.5b only wraps it | ✓ |
| Build full 4.5b now | §4.5b: "Step 8 builds it only after OUT-5 accepts it" | |
**Choice:** [auto] recommended. D-21, D-22.

## Ownership (P-9)
| Option | Description | Selected |
|--------|-------------|----------|
| Module names its types with the service prefix; generator fills `ownedTypes` | Ownership checkable from names | ✓ |
| Ownership listed by hand in declarations | Can drift from the model | |
**Choice:** [auto] recommended, costly. D-20.

## `OUTSIDE_NOT_RETRIABLE`
| Option | Description | Selected |
|--------|-------------|----------|
| Chassis plan early in Phase 5: retry and redrive run outside handlers through `runOutside` with a parked-row `Finish` | §4.2 R12-3 relies on it for the fallback grant | ✓ |
| Leave it; resend by hand | A grant lost during an OpenFGA outage stays lost | |
**Choice:** [auto] recommended. D-24.

## `Db<DB>` cast
| Option | Description | Selected |
|--------|-------------|----------|
| Phase 5's release takes `Db<any>`; template v5 drops `forEvents` | One release is due anyway | ✓ |
| Keep the cast | Every new service copies it | |
**Choice:** [auto] recommended. D-25, D-26.

## AUTHZ-05
| Option | Description | Selected |
|--------|-------------|----------|
| Needs Harry; 4.5b plans written but blocked and last; waiver recorded if given | ROADMAP: Harry decides before the phase closes | ✓ |
| Build 4.5b and the gate now | Contradicts §4.5b | |
**Choice:** [auto] recommended. D-27.

## Service tokens and `calls`
| Option | Description | Selected |
|--------|-------------|----------|
| `/v1/service-tokens` as §4.6; secrets helper beside `kafka-secrets.mjs`; `calls` opened in v1 | R-5; Phase 4's secrets pattern | ✓ |
**Choice:** [auto] recommended. D-28.

## `fga-init` store
| Option | Description | Selected |
|--------|-------------|----------|
| Fixed name `setpiece` | One store per deployment (C0008 M-5) | ✓ |
**Choice:** [auto] recommended, costly. D-30.

## Template v5
| Option | Description | Selected |
|--------|-------------|----------|
| Model, owner grant on create, check on read, share and unshare pair; `sample` recopied; `sample-sink` stays on v4 | AUTHZ-03 needs a revoke route in `sample` | ✓ |
**Choice:** [auto] recommended. D-31 to D-33.

## Delivery
| Option | Description | Selected |
|--------|-------------|----------|
| Phase 4's lessons: no tags, 0.1.x, tarballs, one chassis PR per plan, JiT in the ship plan, no hook bypass, one Setpiece PR | Unattended-run lessons | ✓ |
**Choice:** [auto] recommended. D-34 to D-39.

## Claude's Discretion

Plan split; the `authz()` API and declaration fields; route shapes; SDK or HTTP; library versions; the grant wait, the half-open probe and the client secret's file name; the CI job layout and host script name.

## Deferred Ideas

The 4.5b lock and gate (on Harry's acceptance); the OpenFGA-down host drill and p95 (Phase 6); A-2 and W-5 (OUT-5); onward tokens, `actsFor`, R-3 (after the skeleton); "a service's own credential cannot write" (Phase 7); a cross-replica refusal window.
