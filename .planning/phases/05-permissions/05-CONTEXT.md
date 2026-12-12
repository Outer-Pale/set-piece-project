# Phase 5: Permissions - Context

**Gathered:** 2026-12-01
**Status:** Ready for planning
**Linear:** [OUT-198](https://linear.app/outer-pale/issue/OUT-198) (parent issue; each GSD plan becomes a sub-issue of it)

<domain>
## Phase Boundary

Every permission check in a chassis service goes to OpenFGA through `chassis-authz`, with the subject taken from the token, a cross-tenant check denied before OpenFGA, and a refusal answered 403 with one audit record per actor, action and object per minute. Creating an example makes its creator the owner: the grant command is always written to the outbox, and a direct call after commit is the fast path. A revoke is sent before its change, guarded by `If-Match` against the stored version, and is identical on retry. Only `permissions` writes relationships (lint), and it refuses a type the caller does not own. Every call to another service goes through the chassis outbound client with a breaker that is on by default (S-1 values). Requirements AUTHZ-01 to AUTHZ-05 and RES-04. It covers design-checkpoint §6 step 8 and the E08 spec (R1 to R27), except where noted below.

AUTHZ-05 (the §4.5b race gate) is **blocked on Harry** (D-27). The other five requirements are planned so that nothing waits on it.

Not in this phase: the host drill for "OpenFGA down gives 503" and p95 check latency (Phase 6, SC-3 and OPS-02; D-12); onward tokens (R-4), `actsFor` (R-2), reconciliation W-5 and "a service's own credential cannot write" (after the skeleton, or Phase 7 as known failing under R-8); the A-2 tie rule (OUT-5; built 12 Dec 2026, see D-15).

**Inferred, not discussed** (Harry, 1 Dec 2026): "all work according to GSD happens by inferring the result of earlier phases; assume it's fine and we can rectify later." Phases 1 to 4 are assumed to pass their success criteria, and gate G3 is assumed go with Phase 4's D-13, D-19 and D-24 confirmed as proposed. Each decision names its source and what changes if an earlier phase turns out differently. This context was gathered in `--auto` mode: every gray area took the recommended option in one pass.

</domain>

<decisions>
## Implementation Decisions

### Building on Phases 1 to 4
- **D-01:** Assume Phase 1 passes with OpenFGA in `compose.base.yaml` (pinned by digest, its database from `pg-init`, `openfga-migrate` as its dependency, the preshared key read from a file through the `config.yaml` that `secrets-init` renders, E03 spec C-4 and the K-6 file-secret clause), and `scripts/up` step 2 running `fga-init` only when `fga/fga.mod` exists, under a Compose profile (design-checkpoint §4.10 `scripts/up` step 2). Phase 5 writes the `fga-init` scripts and the `fga-init` entry Phase 1's base file needs; it never writes its own copy of the base file. Source: ROADMAP Phase 1; E03 spec C-1 to C-4; design-checkpoint §4.10. **If Phase 1 differs:** the base file Phase 1 ships wins; the OpenFGA host name, port, key path and the `fga-init` entry are reconciled in the plan that touches them, as 02-21, 03-13 and Phase 4's "Reconcile" list did.
- **D-02:** Assume Phase 2 passes with the interfaces its SUMMARYs record: `edge-auth` mints 60 s internal tokens and serves `none-internal` routes (02-16, 02-18, 02-19); the generator writes the route part of `edge-auth/clients.json`; declarations v1 already has a `calls` field, today pinned to `maxItems: 0`; Phase 3 D-08 accepts `idempotent: 'none'` only on `none-internal` routes or in a service named `permissions`. If an interface has changed when Phase 5 executes, the planner uses the merged one; these decisions hold as behaviour, not signatures.
- **D-03:** Assume Phases 3 and 4 pass, on chassis **0.1.6 plus template v4** (`Outer-Pale/chassis` main at `d19ee71`): `createDb({ extensions })`, `db.tx`, `trx.create`, `trx.change`, `trx.afterCommit`, idempotency with the short read; `events(...)`, `trx.publish`, `trx.command` (receiver's schema from `<schemasDir>/<ce_type>/<rev>.json`, 04-32), `trx.audit`, A-6 at commit; `subscribe` with `mode: "outsideTransaction"` and `commit(connection?, { audit? })` (04-33); `startEvents`, redrive and discard (04-19, 04-20); `platform/index.json` with `ownedTypes` left empty for this phase (04-14, P-13); `sample` and `sample-sink` on template v4; the CI chain stand-in in `platform/chain/ci/` (04-26, 04-37). Gate G3 is go. Source: 04-CONTEXT D-01 to D-37; 04-*-SUMMARY; `HARRY-ACTIONS.md` (Phase 4). **If Phase 4 differs:** the grant fallback still goes through `cmd.permissions` and the outbox (M0022, S2 E-5); only the API names here follow what merged.
- **D-04 (CI first, host last):** As Phase 3 D-03 and Phase 4 D-04, everything CI can prove comes first and runs in GitHub Actions. New for Phase 5: `platform/chain/ci/` gains OpenFGA (the same image Phase 1 pins) and `fga-init`, and a CI authz job runs `edge-auth`, `sample` and `permissions` as processes (the 02-30 pattern, no Kong) against Postgres, Kafka, Connect and OpenFGA containers. It proves: a lost direct grant arrives through the outbox; a failed and a retried revoke; a forged `If-Match`; a cross-tenant check; the refusal audit; `fga-init` run twice gives one store. The S1 and S2 run through Kong on `harry-msi-server` comes last and is the exit evidence, saved to `05-EXIT-EVIDENCE.md` in this folder. Source: Phase 4 D-04, D-31; E08 plan issue 18; CLAUDE.md "Where work happens". The stand-in switches to Phase 1's `compose.base.yaml` when that lands (Phase 4 "Reconcile").

### The outbound client and the breaker (RES-04)
- **D-05:** The outbound client lives in `chassis-core` (undici and cockatiel), as E08 plan issues 1 to 3 place it. It takes the remaining request budget as an argument, so `chassis-core` does not import `chassis-http`. Behaviour as E08 spec R7a and R7d: at most 2 retries, only for GET, HEAD, PUT or a call carrying an `Idempotency-Key`, only on network errors, 502, 503, 504 or 429 with `Retry-After`, never on `retryable: false` or a spent budget, with full jitter and a per-target retry budget of 10%; a bulkhead of 32 per target; connect timeout 2 s, header and body timeout the remaining budget minus 50 ms; the remaining budget sent on the call; no call and a 504 when no budget is left. Source: design-checkpoint §3.3, §6 step 8; M0020; C0016 16.4 and its Superseded-by block; M0023. — **Reversibility:** costly — every service-to-service call and `chassis-authz`'s transport go through it.
- **D-06 (S-1, Q-3):** The breaker is on for every target by default, with finding S-1's values: open at 50% failures over at least 20 calls in a 10 s window, stay open 5 s, then one half-open probe. It counts network errors, 502, 503 and 504, never a 4xx. The values for the `openfga` and `permissions` targets are written in the chassis config explicitly (not left to cockatiel's defaults) and shown by `config describe`; they can be overridden per target through the 02-04 environment rule, for tuning in step 9. This settles E08 spec Q-3. Source: checkpoint-scenarios S5 finding S-1; REQUIREMENTS RES-04 (confirmed by Harry 1 Dec 2026); M0020 "stated explicitly"; STATE "ADR 0020: breaker on by default for every target". The single half-open probe is Claude's pick (no source gives one).
- **D-07:** An open breaker answers 503 Problem with `retryable: true` and is reported once per opening, not per call (C0024; M0020 "Rules that follow"). Proven by the E08-7a cases: a run of 403s does not open it; N calls against it give N 503s and one report.

### Checks (AUTHZ-01)
- **D-08 (package direction):** `chassis-authz` depends on `chassis-core`, `chassis-db`, `chassis-events` and `chassis-http`; none of them imports `chassis-authz`. P-5 (`authclaims` `{"via": ce_source}` on `cmd.<me>`) lives in `chassis-events`' message context and `onBehalfOf` in `chassis-http`, so neither needs `chassis-authz`. Source: design-checkpoint §3.3; Phase 4 D-07 (no workspace cycle). — **Reversibility:** costly — the dependency direction is in every service's `package.json` and the template.
- **D-09 (transport):** `chassis-authz` sends every OpenFGA call through the outbound client (D-05), so the breaker and bulkhead apply to checks. If `@openfga/sdk` cannot be given the outbound client as its transport, `chassis-authz` calls OpenFGA's HTTP API directly. The researcher decides which, from the SDK version it clears. Either way services never import an OpenFGA client (D-33). Source: design-checkpoint §3.3 `chassis-authz` row; E08 spec R7; C0008 Z-4.
- **D-10:** `can`, `allowed` and `which` take the subject from the token's `sub` only; the tenant is compared with the service's own row before OpenFGA, and a mismatch is denied without a call; checks after a grant or revoke in the same request, and checks on relations declared `sensitive`, use `HIGHER_CONSISTENCY`, the rest `MINIMIZE_LATENCY`; results are memoised per request only; `which` uses ListObjects and lists use `BatchCheck`. Every relation a service checks is declared, with its sensitivity, in an additive declarations v1 field written by `authz()` (`schemaVersion` stays 1, as Phase 3 D-07 and Phase 4); an undeclared relation fails start-up. The floor is not added as a contextual tuple (M0021 outranks C0008). Source: E08 spec R1, R4 to R6a, R7c; M0022; C0008 Z-1 to Z-7.
- **D-11 (refusal audit, R-12):** On the first refusal of an (actor, action, object) in a one-minute window, the chassis writes one audit record through `trx.audit` in its own short `db.tx`; later refusals in the window raise a metric. The window is kept in process memory: the skeleton runs one replica per service, and a restart can at worst write one extra record, which is the safe direction. The audit type is **`<svc>.audit.refusal.v1`**, declared by every service that registers `authz()`, the way `events(...)` declares `<svc>.audit.discard.v1` (Phase 4 D-26). In a message handler a refusal is final: the message is dropped with that audit record, not parked and not reported (C0008 W-9). Source: design-checkpoint R-12; E08 spec R2, R21a; checkpoint-scenarios S1. — **Reversibility:** one-way — a `ce_type` is permanent once an audit record carries it (M0025). **Harry to confirm the name.**
- **D-12 (OpenFGA down):** A check that cannot be made fails closed with 503 and `retryable: true`. Phase 5 builds it and proves it in unit tests and the CI authz job (stop OpenFGA, call `sample`). The host drill that stops OpenFGA is Phase 6 SC-3, and the p95 under 10 ms (E08 spec R7e) is measured with Phase 6's metrics (OPS-02). Source: ROADMAP Phase 6 SC-3; E08 spec R3, R7e; checkpoint-scenarios S5.

### Grants and revokes (AUTHZ-02, AUTHZ-03)
- **D-13 (grant):** `trx.grant` always writes a `cmd.permissions` command carrying the aggregate's version, in the transaction, through `trx.command`; it is refused unless its object is the aggregate passed to `trx.change` or `trx.create` in that transaction (version 1 on create, Phase 4 D-10). After commit (`trx.afterCommit`) it makes the direct `POST /v1/grants` with a service-context token and waits for it up to a short timeout (2 s, capped by the remaining budget; Claude's pick, no source gives a value). If the direct call fails, the response is still 2xx and the command applies the grant later, a no-op if already applied. Registering `authz()` in `defineService` adds `permissions` to the exported command targets and `calls`. Source: design-checkpoint §4.5, §6 step 8; checkpoint-scenarios S2 E-5; E08 spec R11 to R13.
- **D-14 (revoke):** `ctx.revoke(aggregateRef, …)` runs before `db.tx`, after the short idempotency read (a completed request is replayed and sends no revoke). It reads the row's stored version *n*: no `If-Match` gives 428, a different one 412, both before any network call and storing nothing. The revoke carries *n*+1 and the idempotency key `hash(request key, object, relation, subject)`; a revoke route always requires `Idempotency-Key`. A failed or refused revoke fails the request. The transaction fails at commit if `trx.change` did not touch that aggregate (the revoke stands). Source: design-checkpoint §4.5; checkpoint-scenarios S2 "Revoke retries"; E08 spec R8 to R11.
- **D-15 (A-2):** No tie rule is built. A revoke stored at *n*+1 whose transaction then fails makes a later grant at *n*+1 "not newer", so access is less than the data says, the safe direction. The tie rule stays with OUT-5. Source: checkpoint-scenarios S2 finding A-2. *Reversed 12 Dec 2026 (Harry, skeleton review 04-02): at an equal version a grant replaces a stored revoke (`services/permissions/src/store.ts`).*
- **D-16 (wire contract):** `chassis-authz` owns the wire format of what it sends: the JSON Schema of the grant command and the request bodies of `/v1/grants` and `/v1/revokes`. Setpiece's `contracts/permissions/` (package `@outer-pale/permissions-contract`, P-12) carries the same files, and a Setpiece CI check fails if they differ from the copy in the installed `chassis-authz`. That keeps the chassis free of any dependency on Setpiece, and `trx.command` reads the receiver's schema from `chassis-authz`'s folder for this one target. Source: P-12; Phase 4 04-32 (receiver's schema lookup); ADR 0002 (Setpiece depends on the chassis, never the reverse). — **Reversibility:** costly — moving the schema later changes `trx.command`'s lookup and both repositories' CI.
- **D-17 (type names):** The command is **`permissions.grant.v1`** on `cmd.permissions` (revokes have no outbox path, so no revoke command). `permissions`' events are **`permissions.relationship.granted.v1`** and **`permissions.relationship.revoked.v1`** on `ev.permissions.relationship`, kind `state`, following Phase 4's `<svc>.<aggregate>.<verb>.v1` form. Source: design-checkpoint §4.5b step 2; M0025; Phase 4 D-14, D-29. — **Reversibility:** one-way — `ce_type` values are permanent once an event carries them. **Harry to confirm.**

### The `permissions` service (AUTHZ-04)
- **D-18:** `permissions` is a Setpiece service built from template v5 with its own database. Its routes `POST /v1/grants` and `POST /v1/revokes` take service-context tokens only, are never written into `kong.yaml`, use `idempotent: 'none'` (Phase 3 D-08; the version rule makes a repeat harmless, design-checkpoint §4.5b notes) and declare `acceptsOnBehalfOf`. Exact route shapes are Claude's discretion within E08 spec R12 and R17.
- **D-19 (Q-5):** `chassis-authz` exposes a write entry point that lint allows only in a service named `permissions`; no service imports `@openfga/sdk`. This settles E08 spec Q-5 as E08 plan issue 12 proposed. Source: E08 spec R14; C0008 Z-4; R-8 (interim).
- **D-20 (ownership, P-9):** Each service's declarations name its model module. The generator reads every module and fills `platform/index.json` `ownedTypes`; it refuses a type in a service's module that does not start with that service's name in underscore form (`sample_example`), and the base module's types (`tenant`, `floor`, `user`, `app`) belong to no service. `permissions` refuses a grant or revoke on a type the caller does not own, the caller being the token's `sub` (`svc:<name>`) on the direct path and the stamped `ce_source` on the outbox path: 403 Problem on the direct path, `commit(conn, { audit })` with no apply on the outbox path (not parked). Source: P-9; M0022 Decision bullet 4; C0008 W-3; checkpoint-scenarios S2 E-4; design-checkpoint §4.2 "A refusal is not a failure". The prefix rule is Claude's pick to make ownership checkable from names. — **Reversibility:** costly — OpenFGA type names are in every stored tuple.
- **D-21 (the store before OUT-5):** `permissions` builds the plain versioned store of E08 plan issue 15, shaped as §4.5b steps 2 to 4 without the lock: in one `db.tx`, the upsert on `relationship_version` (`where stored.version < v`) and, only when it changed a row, `ev.permissions.relationship` through `trx.change` on a relationship aggregate with the actor (D-23); after commit, read the stored `(version, op)` and apply that op to OpenFGA with `on_duplicate: ignore` or `on_missing: ignore`, no transaction open. A failed apply gives 503 on the direct path and a parked record on the outbox path. `relationship_version` has `tenant_id` leading its key, RLS, and the tenant in every lookup now, because R-16 asks for it and M0021 requires it regardless of OUT-5. Accepting 4.5b later adds steps 1, 5 and 6 around this code unchanged. Source: E08 plan issue 15 and "Order" ("until OUT-5 accepts 4.5b, issue 15's store is what runs"); design-checkpoint §4.5b, R-16; M0022 Ordering and Audit rows; E08 spec R18, R20. — **Reversibility:** costly — the table is a released migration (immutable, additive only, Phase 3 D-10).
- **D-22:** The `cmd.permissions` subscriber runs in `outsideTransaction` mode: the chassis checks first, then D-21's write and apply, then `commit(conn)`. A failed apply leaves no inbox row, so the command is retried or redriven (needs D-24). Source: design-checkpoint §4.2 "`outsideTransaction` mode"; E08 spec R21.
- **D-23 (actor):** `onBehalfOf` is accepted only from a service-context caller on a route declaring `acceptsOnBehalfOf`, and changes only the envelope's actor (`authid` = the person, `authclaims` = exactly `{"via": "<service>"}`); checks keep the token's `sub`. The generator refuses `acceptsOnBehalfOf` in any service but `permissions`. On `cmd.<me>` the chassis sets `authclaims` to `{"via": ce_source}` (P-5). A test compares the envelopes of the direct path and the outbox path. Source: design-checkpoint §4.6 "The actor on a service's call made for a person"; P-5; E08 spec R15, R16.

### Phase 4 gaps closed here
- **D-24 (`OUTSIDE_NOT_RETRIABLE`):** A chassis plan early in Phase 5 makes the retry timer and redrive run `outsideTransaction` handlers through `runOutside` with a parked-row `Finish` (the seam in `chassis-events` `src/consumer/outside-tx.ts`), under the same session lock, and removes `OUTSIDE_NOT_RETRIABLE`. `discard` is unchanged. Proven in chassis CI with a fixture subscriber (fail, retry succeeds, inbox row written and parked row removed; redrive in order), then on the host by redriving a parked `sample-sink` record, which Phase 4's host tests were told not to expect. This is required, not optional: design-checkpoint §4.2 relies on it ("A failed OpenFGA apply during an outage leaves no inbox row, so the command is retried or redriven and the fallback grant still lands", R12-3, critical). Source: 04-33-SUMMARY deviation 2; Phase 4 `HARRY-ACTIONS.md` review item 1. **If Phase 4's consumer has changed,** the requirement holds: a parked outside record must retry and redrive like any other.
- **D-25 (`Db<DB>` cast):** Phase 5's chassis release makes `startEvents`, `RedriveWiring` and any other `chassis-events` entry that takes a database accept `Db<any>`; template v5 drops the `forEvents` cast from `db.ts`, and `sample` and `sample-sink` drop it when they move to the new chassis. Source: 04-22-SUMMARY; Phase 4 `HARRY-ACTIONS.md` review item 2.
- **D-26:** `commit(conn, { audit })` keeps running through `db.tx` on a pool connection (04-33 deviation 1). That is enough for D-20's refusal and D-21's store. The `db.tx`-on-a-session seam in `chassis-db`, which §4.5b's step 2 on the lock connection needs, is built only with AUTHZ-05 (D-27).

### AUTHZ-05 (needs Harry)
- **D-27:** AUTHZ-05 is blocked until OUT-5 accepts §4.5b or Harry waives it (decision log D-003; OUT-5 is archived, so a waiver may be the only route). **Harry rules before Phase 5 closes.** The planner writes the 4.5b work as plans marked blocked and placed after the main slice, with nothing depending on them: the dedicated lock pool and lock check (§4.5b steps 1, 5, 6) around D-21's code, the `db.tx`-on-a-session seam (D-26), and the gate (a grant and a revoke racing on one relationship a thousand times; a lock session killed mid-write in the round 9 interleaving; a crash after the OpenFGA call with the post-crash check). If Harry accepts, they run; if he waives, the waiver is recorded verbatim with its date in this folder's `HARRY-ACTIONS.md` and REQUIREMENTS marks AUTHZ-05 waived, and D-21's store stays. ROADMAP SC-5's breaker half does not wait. Source: ROADMAP Phase 5 "Blocked item"; design-checkpoint §4.5b "Step 8's gate", R-16; E08 spec §2, R19. — **Reversibility:** one-way for Harry's ruling only in the sense that a waiver ships a known race (a late grant can undo a revoke under concurrent writes to one relationship) into the skeleton.

### Tokens, `calls` and the model
- **D-28 (service-context tokens, R-5):** `edge-auth` gains `POST /v1/service-tokens` (`none-internal`): HTTP Basic with the service name and its own client secret, body `{ audience, tenant }`, audience checked against the caller's declared `calls`, tenant against `deploy/tenants.yaml`; the token has `sub = svc:<name>`, a claim marking it a service, and lives 60 s. Each service mounts only its own client secret and `edge-auth` mounts all of them. A secrets helper beside `scripts/kafka-secrets.mjs` writes them (Phase 1's `secrets-init` calls it, as Phase 4 did). The chassis caches a token per target and tenant for its 60 s. The person is never in the token; `chassis-authz` puts the actor in the request bodies and the command payload. Declarations v1 drops `calls`' `maxItems: 0` (additive, `schemaVersion` stays 1) and the generator writes the `calls` part of `clients.json`. Source: design-checkpoint R-5, §4.6 "Service-context tokens" and "`/v1/service-tokens` contract"; C0022 22.2, 22.3 P-7; E08 spec R22, R23. The secret's file name is Claude's discretion.
- **D-29 (model):** The base module (`tenant`, `floor`, `user`, `app`) lives in Setpiece under `fga/`; each service's module is its `src/authz/model.fga` with `model.test.fga.yaml`, including a cross-tenant denial run by `fga model test` in template CI and Setpiece CI; the generator writes `fga/fga.mod` listing the base module and every service's module. The `fga` CLI is pinned by version in CI and added to the platform init image (design-checkpoint §4.10, R9-R1). Source: C0008 M-1, M-2, M-4; E08 spec R24, R26, R27.
- **D-30 (`fga-init`):** `fga-init` runs from the init image: it finds the store by the fixed name **`setpiece`** or creates it, never a second; writes a model only when the composed model differs from the latest; writes the store id and model id to `./generated/fga.env`, which services read as `env_file` with `required: false` and pin. Proven by running it twice in the CI authz job (one store, same model id) and by a second `scripts/up` on the host. Source: design-checkpoint §4.10 step 2, §6 step 8 ("a second `scripts/up` reuses the OpenFGA store"); C0008 M-3, M-5; E08 spec R25. — **Reversibility:** costly — renaming the store makes `fga-init` create a new, empty one; the tuples stay behind in the old.

### Template v5, `sample` and checks
- **D-31:** Template v5 adds `authz()` registration, `src/authz/model.fga` and its test, an owner grant on create, a check on read, and a share and unshare pair on the example (a grant of a viewer through `trx.change` plus `trx.grant`, and a revoke through `ctx.revoke` plus `trx.change`), so AUTHZ-03 has a route to test in `sample`. `sample` moves to v5 with `copier recopy`, keeping local files as 03-20 and 04-23 did; `permissions` is created from v5; `sample-sink` stays on v4's shape and only takes the new chassis (D-25). The exact route shapes are Claude's discretion. Source: design-checkpoint §3.4 (template v5 "adds the model"), §6 step 8; Phase 4 D-30.
- **D-32:** `chassis-testing` gains an OpenFGA Testcontainer (the image Phase 1 pins) and `conformance()` grows the authz checks the chassis can prove alone (declared relations, the refusal audit, the cross-tenant denial before OpenFGA), each with a passing and a broken fixture. Source: design-checkpoint §3.3 `chassis-testing` row, §4.14 (conformance grows per step); Phase 4 D-32.
- **D-33 (lint):** Three `chassis-eslint-config` rules, each proven red on a fixture as 03-03 and Phase 4 D-08 did: no OpenFGA write entry point outside a service named `permissions`; no role, scope or group check (`.roles`, `.includes('admin')`) in any service, `permissions` included; no `@openfga/sdk` import outside the chassis packages. Source: E08 spec R14; M0022; C0008 Z-4; R-8.

### Delivery (unattended-run lessons)
- **D-34:** No git tags can be created in this environment. Chassis releases go by version bump in a release PR, squash-merged, and `publish.yml` publishes on push to `main`. Tags (`v0.1.7`, `template-v5`) are listed with their SHAs for Harry in this folder's `HARRY-ACTIONS.md`, and nothing in Phase 5 depends on them. Source: Phase 4 D-33.
- **D-35:** Chassis stays on **0.1.x** (patch changesets): Phase 5 releases 0.1.7, and a later patch only if a plan needs one. 0.2.0 stays Phase 7's upgrade proof. `chassis-authz` is one of the eight packages the Phase 2 D-13 grant covers. Source: Phase 3 D-25; Phase 4 D-35.
- **D-36:** No local `read:packages` token and no Docker. Containers and Testcontainers run in GitHub Actions; Setpiece uses dev-only local chassis tarballs under `.work/` (never committed, lockfile untouched) until the published packages resolve in CI. Source: Phase 4 D-34.
- **D-37:** Chassis work is one PR per plan in `Outer-Pale/chassis`, squash-merged when CI is green. Executors have no subagent tool, so `jit:run` runs only in the ship plan, on Setpiece. Git hooks are never bypassed (Phase 4 `HARRY-ACTIONS.md` review item 4). Source: Phase 4 D-35 and its lessons.
- **D-38:** Setpiece work lands on branch `claude/out-198-phase-5`, stacked on `claude/out-197-phase-4`, and ships as one PR for OUT-198 at the end. Titles are `<type>(05): … (OUT-198)` (`feat`, `fix`, `docs`, `ci`, `test`). The CLAUDE.md title rule is still awaiting Harry (Phase 4 `HARRY-ACTIONS.md`). Source: Phase 4 D-36.
- **D-39 (Harry's stops):** `harry-msi-server` availability for the host run; the AUTHZ-05 ruling (D-27); confirming the one-way names: the refusal audit type (D-11), the command and event types (D-17); the store name (D-30) for review. Phase 5 has no gate. Everything else is resolved by the orchestrator and recorded in each plan's SUMMARY.

### Claude's Discretion
- How the work splits into GSD plans. The E08 plan's issue list (1 to 18) is the starting point, re-cut for GSD as Phases 2 to 4 did; D-24 and D-25 go early on the chassis track.
- The exact `authz()` declaration API, the additive declarations fields (relations with sensitivity, model module, `acceptsOnBehalfOf`), the route shapes of `permissions` and the share and unshare pair.
- The `@openfga/sdk`-or-HTTP choice (D-09), the OpenFGA, cockatiel, undici and `fga` CLI versions; the researcher runs the package legitimacy checks.
- Values not from a source: the grant wait (2 s, D-13), the single half-open probe (D-06), the client secret's file name (D-28).
- The CI authz job's layout and the host check script's name.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.** Authority order (`docs/process/overnight-project-instructions.md`): master ADRs, then the design checkpoint, then the scenarios, then the chassis ADRs.

### Phase scope
- `.planning/ROADMAP.md` "Phase 5" — goal, AUTHZ-01 to AUTHZ-05, RES-04, success criteria, the blocked item
- `.planning/REQUIREMENTS.md` — AUTHZ-01 to AUTHZ-05, RES-04
- `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md` — S1 (refused branch, refusal audit), S2 (E-4, E-5, A-2, revoke retries), S5 (OpenFGA down; finding S-1)

### Step 8 spec and plan (reference)
- `epics/E08-permissions/notes/spec.md` — requirements R1 to R27 with tests E08-n; traceability; Q-3 (answered by D-06) and Q-5 (answered by D-19)
- `epics/E08-permissions/notes/plan.md` — issues 1 to 18 in dependency order (superseded as an issue list; reference only)
- `epics/E08-permissions/notes/reviews/` — spec and plan review rounds
- The E08 decision log D-003 and D-005 named in the ROADMAP and plan is not in the repository ("kept in the project's run files"); the answers here are inferred from the spec's proposals and the sources.

### Design checkpoint (`epics/E01-design-the-service-chassis/notes/design-checkpoint.md`)
- §1.3 — rulings R-5, R-8, R-12, R-15, R-16
- §3.3, §3.4 — `chassis-authz` and `chassis-testing` rows; template v5 files
- §4.2 — "`outsideTransaction` mode", "Retrying and redrive", "A refusal is not a failure"
- §4.5 — idempotency, grant and revoke on the changed aggregate, the revoke's version
- §4.5b — the permissions write path proposed for OUT-5, and step 8's gate
- §4.6 — `onBehalfOf`, service-context tokens, `/v1/service-tokens` contract, `none-internal`
- §4.10 — `fga/fga.mod`, `fga-init`, the init image, `scripts/up` step 2
- §4.17 — P-5, P-9, P-12
- §6 step 8 — "What" and "Done when"

### Master ADRs (locked)
- `docs/adr/0020-circuit-breaker.md`, `docs/adr/0021-tenancy.md`, `docs/adr/0022-authorization-with-openfga.md`, `docs/adr/0023-rest-api-style.md` (deadline), `docs/adr/0025-event-contract.md`, `docs/adr/0012-token-validation-at-the-gateway.md`

### Chassis ADRs (Proposed; read with their "Superseded by" blocks; the checkpoint wins)
- `docs/chassis/adr/0008-authorization-interface-and-engine.md` (authorization interface and engine: Z-1 to Z-9, W-2 to W-9, M-1 to M-5)
- `docs/chassis/adr/0016-resilience-and-health.md` (16.4 outbound calls)
- `docs/chassis/adr/0022-tokens-for-onward-hops.md` (22.2 service-context tokens, 22.3 P-7)
- `docs/chassis/adr/0024-exception-tracking.md` (one report)

### Earlier phases (consumed, not rebuilt)
- `epics/E03-prove-the-host/notes/spec.md` — Phase 1's OpenFGA, `pg-init`, `openfga-migrate`, file secrets
- `.planning/phases/02-a-person-reaches-a-chassis-service-through-the-edge/02-CONTEXT.md` and `02-16`, `02-18`, `02-19`, `02-30` SUMMARYs — `none-internal`, token minting, two-process e2e
- `.planning/phases/03-tenant-scoped-data/03-CONTEXT.md` — D-08 (`idempotent: 'none'` in `permissions`), D-10, D-19
- `.planning/phases/04-events-through-the-outbox/04-CONTEXT.md` — D-01 to D-37
- `.planning/phases/04-events-through-the-outbox/04-20`, `04-22`, `04-25`, `04-26`, `04-32`, `04-33`, `04-36`, `04-37` `-SUMMARY.md` — `startEvents`, the template's `forEvents` cast, `sample-sink`, the CI chain stand-in, `trx.command`, `outsideTransaction` and its known gap
- `.planning/phases/04-events-through-the-outbox/HARRY-ACTIONS.md` — review items 1 and 2, the reconcile list, outstanding tags

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `chassis:packages/chassis-authz/src/index.ts` — placeholder export only; Phase 5 fills it.
- `chassis:packages/chassis-events/src/consumer/outside-tx.ts` — `runOutside`, `Finish`, `finishDelivery`, `OUTSIDE_NOT_RETRIABLE` (D-24); `retry.ts`, `redrive.ts`, `redrive-cli.ts` take both registration kinds.
- `chassis:packages/chassis-events/src/consumer/message-context.ts` — the actor from `ce_auth*`; P-5 goes here.
- `chassis:packages/chassis-events/src/runtime.ts` and `consumer/redrive.ts` — take the untyped `Db` (D-25).
- `chassis:packages/chassis-events/src/events.ts` (`trx.command`, `trx.audit`, the declared audit types) — the model for `<svc>.audit.refusal.v1` and the grant command.
- `chassis:packages/chassis-core/src/platform-index.ts` — `ownedTypes` already in the schema, empty until now.
- `chassis:packages/chassis-core/schema/declarations.v1.json` — `calls` (`maxItems: 0`), `events.commandTargets`.
- `chassis:packages/chassis-http/src/idempotency.ts`, `etag.ts`, `deadline.ts`, `auth/` — the short read, `If-Match`, the budget, caller verification.
- `chassis:packages/chassis-eslint-config` — the no-raw-db and Kafka-import rules are the model for D-33.
- `chassis:template/services/{{name}}/src/db.ts` — `forEvents` to drop (D-25).
- Setpiece `services/edge-auth` (`routes/authorize.ts`, `jwks.ts`), `platform/generate/` (`clients.json`, `platform/index.json`, `kafka/init.sh`, Compose), `scripts/kafka-secrets.mjs`, `platform/chain/ci/`, `platform/e2e/`, `platform/images/init/`.

### Established Patterns
- Golden files plus `--check` for every generated file; gates proven red on a broken fixture; API reports and changesets with each package change.
- Test-only behaviour off unless `testing.faults` is on (Phase 4 D-29).
- Host check scripts written and linted in CI, run on the host in the last plans, exit evidence in the phase folder.
- Every requirement cites a file and section; a punch-list item applies only in the step it names.

### Integration Points
- Phase 1's `compose.base.yaml` (OpenFGA, `openfga-migrate`, `fga-init` entry), `scripts/up` step 2, `scripts/secrets-init` (not on this branch; D-01).
- `compose.services.yaml` gains `permissions`, its migrate and connector containers, the client-secret mounts and `env_file: generated/fga.env`.
- `connect/sample.json` gains `cmd.(permissions|sample-sink)`; `kafka/init.sh` gains `cmd.permissions` and `ev.permissions.relationship`; `platform/index.json` gains `ownedTypes` and `senders.permissions`.

</code_context>

<specifics>
## Specific Ideas

- Harry, 1 Dec 2026: "all work according to GSD happens by inferring the result of earlier phases; assume it's fine and we can rectify later."
- The exit criterion is §6 step 8 "Done when", as ROADMAP Phase 5's success criteria restate it, minus the items ROADMAP moved to Phase 6 (D-12) and the 4.5b gate while AUTHZ-05 is blocked (D-27).
- Each test injects its failure on purpose (a blocked direct grant, a forged `If-Match`, a refusing `permissions`, a stopped OpenFGA in CI), so the test can fail.

</specifics>

<deferred>
## Deferred Ideas

- The 4.5b lock, the `db.tx`-on-a-session seam and the race gate: written as blocked plans, run only on Harry's acceptance (D-27).
- The host drill for OpenFGA down and the p95 check latency: Phase 6 (D-12).
- Reconciliation W-5: OUT-5, after the skeleton. (The A-2 tie rule was built 12 Dec 2026, see D-15.)
- Onward tokens (R-4), `actsFor` (R-2), whether a `system` context may ask for the reserved tenant (R-3): after the skeleton.
- "A service's own credential cannot write" (C0008; known failing under R-8): Phase 7's conformance suite.
- A shared, cross-replica refusal window (D-11): when a service runs more than one replica.

</deferred>

---

*Phase: 05-permissions*
*Context gathered: 2026-12-01*
