# Phase 5: Permissions - Research

**Researched:** 2026-12-01
**Domain:** OpenFGA checks and writes through a chassis outbound client (undici + cockatiel breaker), `chassis-authz` (`can`, `trx.grant`, `ctx.revoke`, refusal audit), the `permissions` platform service on `outsideTransaction`, service-context tokens from `edge-auth`, model modules and `fga-init`, in `Outer-Pale/chassis` (main at `d19ee71`, 0.1.6 plus template v4) and `Outer-Pale/set-piece-project`
**Confidence:** HIGH on versions, the cockatiel behaviour (run this session), the chassis seams and the gaps between CONTEXT and the built code (read this session); MEDIUM on OpenFGA server and `fga` CLI behaviour (read from the API spec and docs, not run: no Docker here and the downloaded CLI was not executed); the Phase 1 to 4 hand-offs are assumed (D-01 to D-03), see the Assumptions Log

<user_constraints>
## User Constraints (from CONTEXT.md)

Copied verbatim from `/home/user/set-piece-project/.planning/phases/05-permissions/05-CONTEXT.md` (Phase Boundary, D-01 to D-39, Claude's Discretion, Deferred Ideas). Harry's ruling of 1 Dec 2026 ("infer, don't ask; assume earlier phases are fine and we can rectify later") applies.

### Phase Boundary

Every permission check in a chassis service goes to OpenFGA through `chassis-authz`, with the subject taken from the token, a cross-tenant check denied before OpenFGA, and a refusal answered 403 with one audit record per actor, action and object per minute. Creating an example makes its creator the owner: the grant command is always written to the outbox, and a direct call after commit is the fast path. A revoke is sent before its change, guarded by `If-Match` against the stored version, and is identical on retry. Only `permissions` writes relationships (lint), and it refuses a type the caller does not own. Every call to another service goes through the chassis outbound client with a breaker that is on by default (S-1 values). Requirements AUTHZ-01 to AUTHZ-05 and RES-04. It covers design-checkpoint §6 step 8 and the E08 spec (R1 to R27), except where noted below.

AUTHZ-05 (the §4.5b race gate) is **blocked on Harry** (D-27). The other five requirements are planned so that nothing waits on it.

Not in this phase: the host drill for "OpenFGA down gives 503" and p95 check latency (Phase 6, SC-3 and OPS-02; D-12); onward tokens (R-4), `actsFor` (R-2), reconciliation W-5 and "a service's own credential cannot write" (after the skeleton, or Phase 7 as known failing under R-8); the A-2 tie rule (OUT-5).

**Inferred, not discussed** (Harry, 1 Dec 2026): "all work according to GSD happens by inferring the result of earlier phases; assume it's fine and we can rectify later." Phases 1 to 4 are assumed to pass their success criteria, and gate G3 is assumed go with Phase 4's D-13, D-19 and D-24 confirmed as proposed. Each decision names its source and what changes if an earlier phase turns out differently. This context was gathered in `--auto` mode: every gray area took the recommended option in one pass.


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
- **D-15 (A-2):** No tie rule is built. A revoke stored at *n*+1 whose transaction then fails makes a later grant at *n*+1 "not newer", so access is less than the data says, the safe direction. The tie rule stays with OUT-5. Source: checkpoint-scenarios S2 finding A-2.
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


### Deferred Ideas (OUT OF SCOPE)


- The 4.5b lock, the `db.tx`-on-a-session seam and the race gate: written as blocked plans, run only on Harry's acceptance (D-27).
- The host drill for OpenFGA down and the p95 check latency: Phase 6 (D-12).
- The A-2 tie rule and reconciliation W-5: OUT-5, after the skeleton.
- Onward tokens (R-4), `actsFor` (R-2), whether a `system` context may ask for the reserved tenant (R-3): after the skeleton.
- "A service's own credential cannot write" (C0008; known failing under R-8): Phase 7's conformance suite.
- A shared, cross-replica refusal window (D-11): when a service runs more than one replica.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| AUTHZ-01 | Every permission check goes to OpenFGA; a refusal answers 403 and writes one audit record per actor, action and object per minute (S1; M0022) | OpenFGA Check, BatchCheck and ListObjects request shapes from the API spec; the outbound client with the verified breaker mapping (Pattern 1); the refusal audit needs a fresh `db.tx` context because of `SecondTransactionError` (Pitfall 2); undeclared relation fails start-up; fake OpenFGA for local tests, real container in CI |
| AUTHZ-02 | The creator of an example becomes its owner, and the grant still arrives through the outbox when the direct call fails (S2 E-5) | `trx.command` and `afterCommit` read in `chassis-events/src/events.ts` and `chassis-db/src/tx.ts`; an `afterCommit` that throws escapes after the commit (Pitfall 3); D-24 closes the retry gap for `outsideTransaction` (Pattern 4, Pitfall 1); the OQ-4 version advance interacts with the grant's version (Pitfall 4) |
| AUTHZ-03 | A revoke is sent before the change it belongs to, a retried revoke is identical, and a revoke with a forged `If-Match` stores nothing (S2) | Short idempotency read and the one-`db.tx`-per-request rule read in `chassis-http/src/idempotency.ts` and `chassis-db/src/tx.ts`; `ifMatch` in `etag.ts`; revoke key `hash(request key, object, relation, subject)`; CI authz job cases |
| AUTHZ-04 | Only the `permissions` service writes relationships (enforced by lint), and it refuses a grant on a type the caller doesn't own (S2 W-3; M0022) | `PERMISSIONS_SERVICE` and the `idempotent: 'none'` rule in `chassis-http/src/routes.ts`; `callers` is metadata only, not enforced at run time (Pitfall 5); ownership by exact `ownedTypes` lookup, not by name prefix (Pitfall 6); three lint rules on the `chassis-eslint-config` pattern |
| AUTHZ-05 | Grants and revokes racing on one relationship never leave a revoke undone (design-checkpoint §4.5b gate; blocked until OUT-5 accepts 4.5b or Harry waives it) | BLOCKED (D-27). Notes for the blocked plans only (Section "AUTHZ-05 notes"): lock key space, `pg_locks` check, `db.tx`-on-a-session seam |
| RES-04 | Calls to other services go through a circuit breaker, on by default, with starting thresholds of 50% failures over at least 20 calls in 10 s and 5 s open (S5 S-1, confirmed by Harry 1 Dec 2026; M0020) | cockatiel 4.0.0 `SamplingBreaker` mapping **run this session** (`minimumRps: 2` means 20 calls in 10 s; opens only above 50%); per-target env override needs static schema keys (Pitfall 9) |
</phase_requirements>

## Summary

The phase is assembly on top of Phase 4's seams, but fourteen facts read this session change how CONTEXT D-01 to D-39 and the E08 spec should be executed. **(1)** D-24 is bigger than "call `runOutside` from the timer": `runOutside` returns `behind` whenever **any** parked row exists for the key (`outside-tx.ts:152`), so a parked record being retried or redriven would always find itself "behind"; it needs a parked-head parameter. **(2)** `callers: 'service'` on a route is **metadata only**: nothing in `chassis-http` enforces it (grep of `callers` finds only `routes.ts` `routeMeta`, `define-service.ts` and the schema), and `edge-auth` refuses `callers: service` only for Kong-routed person tokens (`authorize.ts:57`); D-18's "service-context tokens only" needs a new check in `chassis-http`. **(3)** The refusal audit (D-11) cannot reuse the request as its `db.tx` context: a request carrying `CHASSIS_TX_HOOKS` throws `SecondTransactionError` on its second transaction (`tx.ts:93`), and a 403 thrown inside the handler's transaction rolls its audit row back. **(4)** `trx.afterCommit` functions run **after** the commit and their throw propagates out of `db.tx` (`tx.ts:123`), so the direct grant call must catch everything or a committed create answers 500. **(5)** cockatiel 4.0.0 has no "minimum calls": `SamplingBreaker`'s `minimumRps: 2` over `duration: 10000` is exactly "at least 20 calls in 10 s", and it opens only when failures are **strictly more than** 50% (run: 10 of 20 stays closed, 11 of 20 opens, 19 of 19 stays closed); the half-open default is one probe. cockatiel has no retry budget, so the 10% per-target budget is the one small hand-written piece. **(6)** `@openfga/sdk` 0.9.8 does accept an axios instance (`OpenFgaClient(configuration, axios?)`), but it carries axios 1.21.1, `jose` 5.10.0 (the chassis is on `jose` ^6.2.16) and its own retry and telemetry; **recommend direct HTTP** through the outbound client (about five endpoints), and keep the SDK out of every service. **(7)** OpenFGA server is **v1.23.0** (Docker Hub index digest `sha256:2a1b4ef95f2f27e6d420f11cf14390b4f537e699de8d18b6a07d8b355e11cf02`, pushed 2026-11-20) and the `fga` CLI is **v0.9.0** (image digest `sha256:7a7f9fb0a27a788a0fa7907eb5fc751c3134ca0776245578308e011606b61091`, 2026-11-12; v0.9.0 fixes a GHSA where a config file in the working directory could redirect the endpoint, so run `fga` in a clean directory). There is **no `@testcontainers/openfga` module** (npm 404): use a `GenericContainer`, as `startTestKafka` does. **(8)** Edge-auth's `clients.json` schema is `additionalProperties: false` at the top and in each route, and the chassis declarations schema has `calls` with `maxItems: 0` in two copies (chassis and Setpiece's vendored one) plus `edge-auth`'s own TypeBox schema: three places change together. **(9)** The type-ownership rule of D-20 (a type starts with the service's underscore name) is ambiguous for `sample` and `sample-sink` (`sample_sink_x` starts with `sample_`); ownership must be an exact lookup in `ownedTypes` with a longest-prefix refusal in the generator. **(10)** `uses` entries become `depends_on: service_healthy` in the generated Compose file (`compose.ts:196`), so OpenFGA must **not** be put in `uses` (a service would then refuse to start while OpenFGA is down, against R-6). **(11)** Per-target breaker overrides through the 02-04 environment rule work only on **static** schema keys, so the outbound config must name the `openfga` and `permissions` targets as fixed properties. **(12)** `fga model test` composes only what its model file lists, so a service module alone cannot be tested in template CI without a stand-in base module. **(13)** The one-hop grant needs a version that survives OQ-4: a second `trx.publish` on the same result advances the row version, after which the grant command's recorded version is stale. **(14)** The CI authz job should run OpenFGA on the **memory** datastore in the stand-in (Phase 1's Postgres-backed OpenFGA and `openfga-migrate` are the host's proof), which is enough for every Phase 5 clause.

The work splits into a chassis track (about 14 plans: D-24 and D-25 first, then the outbound client, `chassis-http` caller kinds, `chassis-authz` in four slices, `chassis-testing`, lint, conformance, template v5, one 0.1.7 release) and a Setpiece track (edge-auth service tokens, generator output for `calls`, `fga/fga.mod`, `ownedTypes`, `permissions`, `fga-init` and the init image, the CI authz job, `sample` on v5, host run, ship). The blocked AUTHZ-05 plans go last with nothing depending on them.

**Primary recommendation:** Do D-24 and D-25 first (they unblock `permissions` and drop the `forEvents` cast); build the outbound client with cockatiel `SamplingBreaker({ threshold: 0.5, duration: 10_000, minimumRps: 2 })` and `halfOpenAfter: 5000`; call OpenFGA over plain HTTP through that client with TypeBox-validated responses and no `@openfga/sdk`; enforce `callers` in `chassis-http`; give the refusal audit its own context object; resolve ownership from `ownedTypes` by exact lookup; keep OpenFGA out of `uses`; and prove everything that needs a container in a Docker-capable GitHub Actions job, with the fake OpenFGA HTTP server for everything local.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Permission check (`can`, `allowed`, `which`) | API / Backend (`chassis-authz` in each service) | OpenFGA (decision) | M0022: checks go straight from the service to OpenFGA, fail closed; the chassis compares tenant before the call (Z-3) |
| Outbound calls, breaker, bulkhead, retries | API / Backend (`chassis-core` outbound client) | none | One client for OpenFGA, `permissions` and `edge-auth`; the SDK is not used (OQ-1) |
| Refusal audit, one per actor, action, object, minute | API / Backend (`chassis-authz` + `events` audit type) | Database (outbox) | Written through `trx.audit` in its own short transaction with a fresh context (Pitfall 2) |
| Grant on create | API / Backend (`trx.command` in the transaction, direct call in `afterCommit`) | `permissions` service, Kafka | The command is always written; the direct call is a latency shortcut (S2 E-5) |
| Revoke before change | API / Backend (`ctx.revoke` before `db.tx`) | `permissions`, Database (version read) | The short read of the stored version comes before any network call (§4.5) |
| Writing relationships | Platform service `permissions` (only writer) | OpenFGA, its own Postgres database | M0022; lint forbids writes elsewhere (R-8 interim) |
| Service-context tokens | `edge-auth` (`/v1/service-tokens`, `none-internal`) | Generator (`calls` in `clients.json`), secrets-init (client secrets) | R-5; the audience check reads declared `calls` |
| Caller kind enforcement (`person` / `service` / `both`) | API / Backend (`chassis-http` hook) | `edge-auth` (Kong-routed person routes) | Today only the edge checks it (Pitfall 5) |
| Model composition, `fga.mod`, `ownedTypes` | Platform (generator, init image `fga-init`) | OpenFGA store | Only the generator sees every module (P-9, M-1 to M-3) |
| Type ownership check | `permissions` (reads `platform/index.json` `ownedTypes`) | Generator (computes it) | Exact lookup (Pitfall 6) |

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `undici` | **8.13.1** (exact; latest is 8.14.0, 3.6 days old) | `Pool` per target for the outbound client: `connections: 32` is the bulkhead's transport, `connect.timeout`, `headersTimeout`, `bodyTimeout` | Named by design-checkpoint §3.3 (outbound client "undici and cockatiel") [VERIFIED: design-checkpoint.md §3.3 `chassis-authz` row and §6 step 8]; `npm view undici@8.13.1` published 2026-11-20 (10.6 days), engines `>=22.19.0`, provenance attestation present (SLSA v1) [VERIFIED: npm view]; `Pool` GET against a local server returned 200 on Node 26.14.0 [VERIFIED: ran]. Node 26.14.0 embeds undici 8.12.4 (`process.versions.undici`), so 8.13.1 is one minor above it |
| `cockatiel` | **4.0.0** (exact; released 2026-05-26, 188 days) | `SamplingBreaker`, `circuitBreaker`, `bulkhead`, `retry`, `Policy.wrap` | Named by §3.3; engines `>=22`; no dependencies [VERIFIED: npm view]. Behaviour run on Node 26.14.0, see Pattern 1 |
| OpenFGA server | **v1.23.0** (`openfga/openfga@sha256:2a1b4ef95f2f27e6d420f11cf14390b4f537e699de8d18b6a07d8b355e11cf02`, index digest of tags `v1.23.0`, `v1.23`, `v1`, `latest`; pushed 2026-11-20) | The permission engine | Design-checkpoint §4.13 says "OpenFGA v1.23" [VERIFIED: design-checkpoint.md §4.13 table row `OpenFGA | v1.23 | Release notes`]; the digest is from the Docker Hub tags API this session. Phase 1's pin wins on the host (D-01) |
| `fga` CLI | **v0.9.0** (`openfga/cli@sha256:7a7f9fb0a27a788a0fa7907eb5fc751c3134ca0776245578308e011606b61091`, pushed 2026-11-12; `fga_0.9.0_linux_amd64.tar.gz` sha256 `c09b7e843d7015200b91d6a072c2667d04baa8b1792720700ab7c3f99e23a1e9`) | `fga model test`, `fga model write --file fga.mod`, in CI and the init image | The release file downloaded through the proxy matched `checksums.txt` [VERIFIED: ran `sha256sum` against the published line]. The binary was **not executed** here (the sandbox refused it), so its CLI behaviour is [CITED: openfga.dev/docs/modeling/modular-models] only |
| `typebox` | ^1.4.7 (catalog) | TypeBox schemas for OpenFGA responses and the grant/revoke bodies; `typebox/schema` validates the command schema | Already the chassis validator (Phase 4 research) [VERIFIED: `pnpm-workspace.yaml:38`] |
| `testcontainers` | 12.2.1 (already pinned in `chassis-testing`) | `GenericContainer` for OpenFGA in `chassis-testing` | [VERIFIED: `chassis-testing/package.json` line 37]; 12.2.2 is latest (2026-11-19) |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@openfga/syntax-transformer` | 0.2.3 (2026-11-17, 14 days; deps `ajv`, `antlr4`, `yaml`) | Parse model modules in the **generator and its tests** (type names per module, composition check, `fga.mod` golden) | Setpiece `platform/generate` devDependency only; never in a service. `transformModuleFilesToModel([{name, contents}], '1.2')` composed a base module and a service module with `extend type tenant` into one model on Node 26.14.0 [VERIFIED: ran] |
| `@openfga/sdk` | 0.9.8 (2026-11-12) | **Not used** (OQ-1). Listed so nobody pulls it in | Rejected on function, not legitimacy |
| Fake OpenFGA | in-repo (`node:http`) | A local `chassis-testing` helper answering `/check`, `/batch-check`, `/list-objects`, `/write` | Every `chassis-authz` unit test that needs no container; runs on this machine |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Direct HTTP through the outbound client | `@openfga/sdk` with a custom axios adapter | The SDK constructor takes `axios?: AxiosInstance` [VERIFIED: `dist/client.d.ts:167`], so a custom `adapter` could route through undici. But the adapter must reproduce axios's response and error shapes so the SDK's own retry (`retryParams`) and error mapping behave; the SDK adds `axios` 1.21.1, `jose` 5.10.0 (a second `jose` major beside the chassis's ^6.2.16) and `tiny-async-pool` to every service; and its retries would fight the outbound client's 10% budget. Five endpoints are cheaper to own |
| `SamplingBreaker` | `ConsecutiveBreaker` | Does not express "50% over 20 calls in 10 s" (S-1) |
| `GenericContainer` for OpenFGA | a Testcontainers module | None exists: `npm view @testcontainers/openfga` returns E404 [VERIFIED: ran] |
| `fga` CLI binary in the init image | `COPY --from=openfga/cli@sha256:...` | Whether the image keeps the binary at a fixed path is [ASSUMED]; a release tarball plus its published sha256 is checkable (done this session for linux_amd64) |

**Installation (chassis):**
```bash
pnpm --filter @outer-pale/chassis-core add --save-exact undici@8.13.1 cockatiel@4.0.0
# chassis-authz depends on chassis-core, chassis-db, chassis-events, chassis-http (D-08); no new third-party runtime dependency
```
`strictDepBuilds` applies: neither package has an install script [VERIFIED: `npm view <pkg> scripts.postinstall scripts.install` printed nothing for undici, cockatiel, `@openfga/sdk`, `@openfga/syntax-transformer`]. `minimumReleaseAge: 4320` (3 days, `pnpm-workspace.yaml:6`) is satisfied by 8.13.1 and by 8.14.0 alike; 8.13.1 is chosen for margin.

**Version verification (run this session):**
```
npm view undici            -> 8.14.0 (2026-11-27), engines >=22.19.0, MIT, provenance
npm view cockatiel         -> 4.0.0 (2026-05-26), engines >=22, MIT
npm view @openfga/sdk      -> 0.9.8 (2026-11-12), engines >=20.19.0, Apache-2.0, deps axios 1.21.1, jose 5.10.0, tiny-async-pool, @opentelemetry/api
npm view @openfga/syntax-transformer -> 0.2.3 (2026-11-17), Apache-2.0, repo github.com/openfga/language
npm view testcontainers    -> 12.2.2 (2026-11-19)
npm view @testcontainers/openfga -> E404
Docker Hub tags API: openfga/openfga v1.23.0 / v1.23 / v1 / latest (2026-11-20); openfga/cli v0.9.0 / v0.9 / v0 / latest (2026-11-12)
```

## Package Legitimacy Audit

Run: `gsd_run query package-legitimacy check --ecosystem npm undici cockatiel @openfga/sdk @openfga/syntax-transformer testcontainers axios jose` this session. Package names `undici` and `cockatiel` come from the repository's design checkpoint (an authoritative in-repo source); `@openfga/sdk` from C0008 and the E08 spec; `@openfga/syntax-transformer` was **found through the npm registry and the SDK's own dependency graph**, not from an in-repo document, so its name is `[ASSUMED]` until confirmed; its registry metadata (repo `github.com/openfga/language`, maintainers `openfgateam`, `aaguiarz`, `rhamzeh_auth0`, the same maintainers as `@openfga/sdk`) is consistent with the official project.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| `undici` | npm | years (Node core's HTTP client); latest 8.14.0 is 3.6 days old | 327,387,986/wk | github.com/nodejs/undici | **SUS** (reason `too-new`: latest version under 7 days) | Flagged. `[WARNING: flagged as suspicious — verify before using.]` The planner adds a `checkpoint:human-verify` before the install; pin **8.13.1** (10.6 days old). The flag is about the release, not the package |
| `cockatiel` | npm | 188 days since 4.0.0; years of history | 2,715,424/wk | github.com/connor4312/cockatiel | OK | Approved |
| `@openfga/sdk` | npm | 0.9.8 is 18.9 days old | 1,069,576/wk | github.com/openfga/js-sdk | **SUS** (`too-new`) | **Not installed** (OQ-1). No checkpoint needed |
| `@openfga/syntax-transformer` | npm | 0.2.3 is 14.0 days old | 604,346/wk | github.com/openfga/language | **SUS** (`too-new`) `[ASSUMED]` name provenance | Flagged. `[WARNING: flagged as suspicious — verify before using.]` Generator devDependency only; the planner adds a `checkpoint:human-verify` before the install |
| `testcontainers` | npm | 12.2.1 cleared in Phase 3 | 11,141,268/wk | github.com/testcontainers/testcontainers-node | SUS for 12.2.2 (`too-new`) | Stay on the pinned 12.2.1 |
| `axios`, `jose` | npm | only via `@openfga/sdk` | 137,236,554/wk, 222,850,068/wk | axios/axios, panva/jose | SUS (`too-new`, latest versions recent) | Not installed (they arrive only with the rejected SDK) |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** `undici` (install behind `checkpoint:human-verify`, pin 8.13.1), `@openfga/syntax-transformer` (devDependency, same checkpoint), `@openfga/sdk`, `axios`, `jose` (not installed)

*Postinstall check:* `npm view <pkg> scripts.postinstall scripts.install` printed nothing for the four installed or considered packages; the seam reports `postinstall: null` for all seven.

*The `fga` CLI is not an npm package.* It is a GitHub release binary and an image. Legitimacy evidence this session: the tarball's sha256 equals the line in the release's `checksums.txt`; the release is the project's own (`github.com/openfga/cli`, CHANGELOG fetched from `raw.githubusercontent.com` shows 0.9.0 on 2026-11-12 with the GHSA fix). The image and the release both need a digest or checksum pin in the init image and in CI.

## Architecture Patterns

### System Architecture Diagram

```
 person ──Kong──> edge-auth /v1/authorize ──mints 60 s token (aud=sample)──> sample
                                                                               │
  sample handler (request ctx)                                                  │
   ├─ can(request, relation, {type,id,tenant}) ──tenant != caller.tenant? ──> deny (no OpenFGA call)
   │        └─ undeclared relation? start-up already refused
   │        └─ per-request memo ──> outbound client [openfga target]
   │                                   retry(<=2, budget 10%) ∘ breaker(50%/20 calls/10 s, open 5 s) ∘ bulkhead(32) ∘ undici Pool
   │                                         └─ POST /stores/{id}/check|batch-check|list-objects  (Bearer preshared key)
   │                                         └─ breaker open / OpenFGA down ──> 503 Problem retryable:true (fail closed)
   │        └─ refused ──> audit once per (actor,action,object,minute): fresh ctx ──> db.tx ──> trx.audit(<svc>.audit.refusal.v1) ──> 403
   │
   ├─ POST create:  db.tx { trx.create; trx.publish; trx.grant ──> trx.command(permissions, permissions.grant.v1) }  (outbox, always)
   │                 afterCommit: token ◄── edge-auth /v1/service-tokens (Basic svc:sample + secret, cached 60 s per target+tenant)
   │                              POST permissions /v1/grants (2 s cap, errors swallowed, response still 2xx)
   │
   └─ DELETE/unshare (If-Match, Idempotency-Key required):
        short idempotency read (replay? no revoke) ──> read stored version n ──> 428 / 412 before any network call
        ──> ctx.revoke(ref, …) ──> POST permissions /v1/revokes (version n+1, key hash(request key,obj,rel,subj)) ──> fail = request fails
        ──> db.tx { trx.change at n }   (commit fails if the aggregate was not touched; the revoke stands)

 Outbox ──Debezium──> cmd.permissions (Kafka) ──> permissions subscriber (outsideTransaction):
        chassis checks ──> ownedTypes[ce_source] has type? no ──> commit(conn,{audit}) (no apply, not parked)
        yes ──> db.tx { upsert relationship version if newer; trx.change relationship aggregate; publish ev.permissions.relationship }
            ──> read stored (version, op) ──> OpenFGA write on_duplicate/on_missing ignore ──> commit(conn)
        failure ──> parked ──> retry timer / redrive run it again (D-24)

 permissions HTTP /v1/grants, /v1/revokes (service tokens only; callers:'service' enforced by chassis-http) ──> same write path, 403 if type not owned by token sub
```

### Recommended Project Structure

```
chassis/packages/
├── chassis-core/src/outbound/        # client.ts (Pool per target), policy.ts (retry/breaker/bulkhead), budget.ts (10% token bucket), config.ts (static target keys), token-source.ts
├── chassis-http/src/auth/            # caller-kind hook (person | service | both), onBehalfOf parsing for acceptsOnBehalfOf routes
├── chassis-events/src/consumer/      # outside-tx.ts (parked-head option), retry.ts, redrive.ts (D-24); message-context.ts (P-5)
├── chassis-authz/
│   ├── src/                          # authz.ts (authz()), check.ts, openfga-http.ts, refusal.ts, grant.ts, revoke.ts, write.ts (permissions only), declarations.ts
│   └── schemas/permissions.grant.v1/1.json   # the command schema trx.command reads (D-16); body schemas for /v1/grants, /v1/revokes
├── chassis-testing/src/              # openfga.ts (GenericContainer), fake-openfga.ts (node:http), conformance-authz.ts
└── chassis-eslint-config/            # three rules (D-33) + fixtures
chassis/template/services/{{name}}/src/authz/  # model.fga, model.test.fga.yaml  (v5)

set-piece-project/
├── fga/                              # base.fga (tenant, floor, user, app); fga.mod generated
├── contracts/permissions/            # same files as chassis-authz/schemas (CI diff)
├── services/permissions/             # from template v5; own database; routes /v1/grants, /v1/revokes
├── services/edge-auth/src/           # service-tokens.ts, client-secrets.ts; clients.ts gains `calls`
├── platform/generate/                # fga.ts (fga.mod), owned-types in platform-index.ts, calls in clients.ts
├── platform/images/init/             # fga CLI + fga-init script
├── platform/chain/ci/                # openfga + fga-init in the stand-in; authz job
└── scripts/service-secrets.mjs       # client secrets, called by secrets-init (as kafka-secrets.mjs)
```

### Pattern 1: the outbound client and the breaker (D-05 to D-07)

**What:** one `createOutbound({ targets, now })` in `chassis-core`. Per target (`openfga`, `permissions`, `edge-auth`): an undici `Pool` (`connections: 32`, `connect: { timeout: 2000 }`), a cockatiel policy `wrap(retry, breaker, bulkhead)` so retry is outermost and every attempt passes the breaker (an open breaker stops the retries). The call function converts network errors and 502, 503, 504 into a thrown `UpstreamError` **inside** the breaker, and returns 4xx responses without throwing, so a 403 or 404 is never counted (D-06). Header and body timeouts are `remaining budget - 50 ms`; the call sends `x-chassis-budget-ms` and refuses (504, no network) at zero.

**Verified breaker numbers (run this session, Node 26.14.0, cockatiel 4.0.0):**
```js
// Source: ran /tmp scratch test; cockatiel SamplingBreaker.js lines 33-90 read
circuitBreaker(handleAll, { halfOpenAfter: 5000,
  breaker: new SamplingBreaker({ threshold: 0.5, duration: 10000, minimumRps: 2 }) })
// 19 calls, all fail            -> opened false  (below 20 calls)
// 20 calls, 10 fail (50%)       -> opened false  (needs strictly more than 50%)
// 20 calls, 11 fail             -> opened true
// 20 calls, 20 fail             -> opened true, BrokenCircuitError on call 21
```
`minimumRps` is a **rate over the window** (`total < duration * minimumRps / 1000` returns "not enough"), so "at least 20 calls in 10 s" is `minimumRps: 2` with a 10 s window; state the mapping in the config comment and in `config describe`. The default half-open is one probe call with no permitted failures [VERIFIED: `CircuitBreakerPolicy.d.ts` lines 49-53 "Defaults to a single call with no permitted failures"], which matches D-06's pick. `onBreak` fires once per opening: that is the hook for D-07's single report.

**Not in cockatiel (grep for "budget" in its `dist` finds nothing):** the per-target retry budget of 10% of the call rate is a ~30 line token bucket: add one token per call, spend one per retry, cap at 10% of a sliding count. Write it, test it, and do not reach for a library.

**Retry rules (D-05, E08 R7a):** methods GET, HEAD, PUT, or any call carrying `Idempotency-Key`; only on network errors, 502, 503, 504, or 429 with `Retry-After`; never on a Problem with `retryable: false`; at most 2; full jitter (`random() * min(cap, base * 2^n)`); none when the remaining budget is spent.

### Pattern 2: `chassis-authz` over plain HTTP (D-09, D-10)

Requests (field names from the OpenFGA API spec fetched this session, `github.com/openfga/api` `docs/openapiv2/apidocs.swagger.json`):

| Call | Path | Body fields |
|------|------|-------------|
| check | `POST /stores/{store_id}/check` | `tuple_key {user, relation, object}`, `authorization_model_id`, `consistency` |
| list of checks | `POST /stores/{store_id}/batch-check` | `checks[] {tuple_key, correlation_id (letters, digits, hyphens, at most 36)}`, `authorization_model_id`, `consistency` |
| which | `POST /stores/{store_id}/list-objects` | `type`, `relation`, `user`, `authorization_model_id`, `consistency` |
| write | `POST /stores/{store_id}/write` | `writes {tuple_keys[], on_duplicate: "ignore"}`, `deletes {tuple_keys[], on_missing: "ignore"}`, `authorization_model_id` |

`consistency` is `MINIMIZE_LATENCY` or `HIGHER_CONSISTENCY` (`UNSPECIFIED` behaves as the former) [VERIFIED: spec `ConsistencyPreference`]. Field limits: `user` 512, `relation` 50, `object` 256 characters. Server defaults to keep in mind: `maxChecksPerBatchCheck` 50, `maxTuplesPerWrite` 100, `requestTimeout` 3 s, `listObjectsMaxResults` 1000 [CITED: raw.githubusercontent.com/openfga/openfga/main/.config-schema.json]; chunk lists at 50 and do not rely on `which` for more than 1000 results. Auth is `Authorization: Bearer <preshared key>`. Env names: `OPENFGA_DATASTORE_ENGINE` (`memory` default), `OPENFGA_AUTHN_METHOD=preshared`, `OPENFGA_AUTHN_PRESHARED_KEYS` [CITED: same schema]; the key must be read from the file Phase 1's `config.yaml` rendering names, never from an environment variable in Compose (K-6, D-01).

Validate every OpenFGA response with a TypeBox schema before use; an unparseable answer is a check that "cannot be made" (503, fail closed).

Settings (declared in the chassis config so `config describe` shows them): `authz.url`, `authz.storeId`, `authz.modelId`, and the secret `openfga-key` at `/run/secrets/chassis/openfga-key` [ASSUMED name; Phase 1's file name wins]. By the loader's rule `authz.storeId` is `AUTHZ__STORE_ID` and `authz.modelId` is `AUTHZ__MODEL_ID` [VERIFIED: `config/load.ts` `envName`: camelCase to UPPER_SNAKE joined by `__`], which is what `generated/fga.env` writes. A missing store or model id is a start-up error that lists every problem (the loader already does this).

### Pattern 3: caller kind enforcement and `onBehalfOf` (D-18, D-23)

Add one `onRequest` step in `chassis-http`, after the token hook, that reads the route's declared `callers` from the route config (already passed in `config: { timeoutMs, auth }` in `http.ts`; add `callers`). Rule: a service caller is `sub === client_id` and `sub` matches `^svc:[a-z][a-z0-9-]*$` (the convention design-checkpoint §4.5 writes: "For a service-context caller, both `caller_sub` and `client_id` are `svc:<name>`"); a route with `callers: 'service'` refuses a person with 403, `callers: 'person'` refuses a service with 403, `both` allows either. D-28 asks for "a claim marking it a service": see OQ-2. `onBehalfOf` is read from the body only when the caller is a service and the route declares `acceptsOnBehalfOf`; anywhere else it is a 400 or ignored by schema (`additionalProperties: false` on bodies already rejects it).

### Pattern 4: D-24, running an `outsideTransaction` handler from retry and redrive

Both call sites (`retry.ts` `attemptHead`, `redrive.ts` `redrive`) run `db.tx(messageContext(envelope), … handler.handle(trx, message) … recordHandled … deleteParked)`. For a resolved handler with `outside` set, branch before opening the transaction:

1. Call `runOutside({ db, subscriber, partitionKey: key, envelope, message, handle: handler.outside, finish: parkedFinish(head), parkedHead: head })`.
2. `parkedFinish(head)` implements the existing `Finish` seam (`outside-tx.ts:67`, both `raw(conn)` and `tx(trx)` forms) with the delete of that one `chassis_parked` row (`deleteParked` already exists in `retry.ts`).
3. **`runOutside` must learn the parked head.** Today, after the inbox re-read, it runs `select 1 from chassis_parked where subscriber = $1 and partition_key = $2 limit 1` and returns `behind` on any hit (`outside-tx.ts:152`). For a record that is itself the parked head, that is always a hit. Add an option so the check is "a parked row exists that is **not** this record's position", and keep the old behaviour for the live path.
4. The `duplicate` branch in `runOutside` runs `run.finish.raw(conn)`, which with the parked finish deletes the parked row: correct ("a record that was in fact handled is only cleared").
5. A `failed` result counts the attempt (`countFailure`), exactly as for a transaction handler; `behind` cannot occur for a head.
6. Remove `OUTSIDE_NOT_RETRIABLE` and the rejecting `handle` in `resolveRegistration` (`outside-tx.ts:50`, `:60`); keep `discard` as is.

Proof: chassis CI with a fixture subscriber: fail, retry (injected clock) succeeds, one inbox row, parked row gone; redrive in order across two parked records; a handler that throws leaves the lock free. Then on the host by redriving a parked `sample-sink` record (D-24).

### Pattern 5: the refusal audit (D-11, AUTHZ-01)

State in process memory keyed `actor|action|object` with a one-minute window: first refusal opens the window and writes the audit; later ones raise a metric (`metrics.getMeter('@outer-pale/chassis-authz')` counter, as Phase 4's `chassis.events.parked` did). The audit write uses `db.tx(freshCtx, trx => trx.audit('refusal', 1, payload))` where `freshCtx = { caller: request.caller, id, correlationId }` is a **new object that does not carry `CHASSIS_TX_HOOKS`**, and copies `Symbol.for("chassis.deadline")` if present (so the 100 ms lock settings and the remaining budget still apply). `envelopeFromContext` needs `ctx.caller.sub` for a request-kind context [VERIFIED: `context.ts` reads `bag.caller?.sub`]. In a message context use the record's `MESSAGE_CONTEXT`. The audit type `<svc>.audit.refusal.v1` is declared by `authz()` the way `events(...)` adds `<svc>.audit.discard.v1` (`audit-types.ts`, `chassisAuditTypes`); its schema has `action`, `object`, `reason`.

### Pattern 6: the grant command and the direct call (D-13, D-16)

`trx.grant(result, { relation, user })`: look up `state.resultOf(result)` for the aggregate and its type, refuse a result not made in this transaction, write `trx.command('permissions', 'permissions.grant.v1', key, payload)` where `key` is the aggregate id and the payload carries `{ object, relation, user, version, actor? }` (the person is **not** in the token; the chassis puts the actor in the body, design-checkpoint §4.6), then `trx.afterCommit(directCall)`. `trx.command` reads the receiver's schema from `commandTargets.permissions.schemasDir` (`events.ts` `loadCommandSchemas(target, schemasDir)` reads `<dir>/<type>/<rev>.json` and keeps only directories whose parsed type is a command for that target [VERIFIED: `events.ts` lines 66 to 79 of the read]), so `chassis-authz` exports `PERMISSIONS_SCHEMAS_DIR` resolved from `import.meta.url` and lists `schemas` in package `files`. `authz()` returns `{ extension, declaration }`; `defineService` must merge `calls: ['permissions']` into declarations and `permissions` into `events.commandTargets`; since `events(...)` builds `commandTargets` from its own options, the clean way is that `authz()` hands the target to `events(...)` before it is built (OQ-11).

### Pattern 7: the `permissions` write path before OUT-5 (D-21, D-22)

Per write: in one `db.tx` read the relationship aggregate row `for update` (id = deterministic uuid v5 of `(object, relation, user)`), then if the stored `source_version >= v` do nothing, else `trx.create` or `trx.change` the row with `{ source_version: v, op }` and `trx.publish('permissions.relationship.granted.v1' | 'revoked.v1', …)`; after commit read the stored `(source_version, op)` (not the request's) and apply **that** op to OpenFGA with `on_duplicate: ignore` / `on_missing: ignore`; no transaction is open during the call. Row lock plus the chassis's `trx.change` version check serialise two writers on one relationship inside Postgres, which is all D-21 asks before OUT-5; a lost insert race gives a unique violation to retry once. Keep `tenant_id` leading the key and RLS on the table now (R-16, M0021). Planner's discretion whether this is one table or two (OQ-12).

### Pattern 8: the CI authz job (D-04)

Extend `platform/chain/ci/compose.chain.yaml` with `openfga` (v1.23.0 by digest, `command: ["run"]`, `OPENFGA_DATASTORE_ENGINE=memory`, preshared key from a secrets-init stand-in file) and a `fga-init` one-shot from the init image. Run `edge-auth`, `sample` and `permissions` as Node processes (the `platform/e2e` pattern, no Kong) against the stand-in's Postgres, Kafka and Connect. Memory-backed OpenFGA keeps the job small and is enough for every Phase 5 clause; the Postgres-backed OpenFGA and `openfga-migrate` belong to Phase 1's base file and its host run (A-8). Add a `.github/workflows/authz.yml` modelled on `chain.yml` (same pinned action SHAs, `packages: read` for the GHCR init image).

### Anti-Patterns to Avoid

- **A service importing `@openfga/sdk` or calling OpenFGA's write API outside `permissions`:** lint D-33; the write entry point exists only in a `chassis-authz` subpath that lint allows in a service named `permissions` (D-19).
- **Checking `callers` only at the edge:** a service-to-service call never passes Kong.
- **Prefix matching for ownership:** `sample` would own `sample_sink_*` (Pitfall 6).
- **Putting OpenFGA or `permissions` into `uses` blindly:** it becomes a start-up `depends_on` (Pitfall 8).
- **Letting the SDK or any library retry on its own:** two retry layers multiply load on a failing OpenFGA.
- **A revoke version taken from a header:** it is read from the stored row (§4.5).
- **A relationship write inside the consumer's transaction:** `outsideTransaction` exists so no transaction is held across the OpenFGA call (§4.2).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Circuit breaker, bulkhead, retry with backoff | A counter-based breaker, a semaphore | cockatiel 4.0.0 `SamplingBreaker`, `bulkhead`, `retry` | State machine, half-open handling, windows are subtle; behaviour verified this session |
| Connection pool and timeouts | A socket pool | undici `Pool` | Connect, headers and body timeouts, keep-alive |
| Model parsing and composition checks (generator, tests) | A regex over `.fga` files | `@openfga/syntax-transformer` | Handles `module`, `extend type`, conditions; composed base plus module in a run |
| Model unit tests | A homemade evaluator | `fga model test` | The CLI embeds the engine; the cross-tenant denial is a test file, not code |
| Canonical JSON for the revoke key hash | A new serialiser | `canonicalJson` and `createHash("sha256")` as in `chassis-http/src/idempotency.ts` | The same recipe the idempotency hash uses |
| Timing-safe secret compare (service tokens) | `===` on strings | `crypto.timingSafeEqual` on equal-length digests | Basic credentials guard token minting |
| Token signing | Anything new | `mintInternalToken` in `services/edge-auth/src/mint.ts` plus `InternalTokenClaims` | The chassis claims schema already validates what is signed |

The one small piece to write by hand is the 10% retry budget (Pattern 1); cockatiel does not have it.

## Runtime State Inventory

Not a rename, refactor or migration phase: omitted. Two additive changes touch shared files and are listed here because they have runtime effect: `calls` loses `maxItems: 0` (chassis schema, Setpiece's vendored copy and `edge-auth`'s `ClientsSchema` all change together, Pitfall 7), and `startEvents`/`RedriveWiring` accept `Db<any>` (D-25, a type-only change).

## Common Pitfalls

### Pitfall 1: a parked outside record is always "behind"
**What goes wrong:** D-24 as worded ("run through `runOutside` with a parked-row `Finish`") looks like a three-line change. `runOutside` queries `chassis_parked` for the key and returns `behind` on any row (`outside-tx.ts:152`). A retry of the parked head would be told it is behind itself, forever, until five attempts are spent.
**Why it happens:** the loop calls `runOutside` for fresh records, where "anything parked means wait" is correct.
**How to avoid:** add a parked-head option (Pattern 4 step 3) and test "retry succeeds" and "redrive in order" in chassis CI with a fixture subscriber before anything depends on it.
**Warning signs:** a retry test that passes only when the parked row is deleted by the test.

### Pitfall 2: the refusal audit cannot share the request's transaction context
**What goes wrong:** two separate failures. (a) The request carries `CHASSIS_TX_HOOKS` when its route is idempotent; `db.tx` sets `hooks.used = true` on the first transaction and throws `SecondTransactionError` on the second (`tx.ts:93-94`), so an audit transaction opened with the request as context breaks either the audit or the handler's own `db.tx`. (b) Raising the 403 inside the handler's transaction rolls its audit row back.
**How to avoid:** the audit uses a fresh context object (Pattern 5) and its own `db.tx`, finishing before the 403 is thrown.
**Warning signs:** an audit test that passes on a GET route and fails on a POST route with an `Idempotency-Key`.

### Pitfall 3: `afterCommit` errors escape after the commit
**What goes wrong:** `for (const f of after) await f();` runs after the commit (`tx.ts:123`) and is not wrapped. A rejected direct grant call would turn a committed create into a 500, the client retries with the same key, and the key row exists: a replay of nothing stored.
**How to avoid:** the direct call catches every error, logs it with a stable code, and returns; its wait is `min(2 s, remaining budget)`; D-13 already says the response stays 2xx. Test with a blocked `permissions` (the CONTEXT's injected failure).

### Pitfall 4: the grant's version and a second event
**What goes wrong:** OQ-4's rule (Phase 4, `advanceVersion` in `extensions.ts`) moves the row to the next version when a **second** `trx.publish` is made for the same result. A grant recorded at the version the result had when `trx.grant` ran is then older than the row's final version. A later real change at the final version grants again: harmless. But a **revoke** computed from the stored version `n` then expecting `n+1` is wrong if the change publishes two events (the row ends at `n+2`).
**How to avoid:** keep one event per change on routes that grant or revoke; in `trx.grant`/`ctx.revoke` use `state.resultOf(latest)` at call time and document the rule; a conformance test publishes twice and asserts the revoke's version equals the row's final version minus one only for single-event changes.

### Pitfall 5: `callers` is declared, not enforced
**What goes wrong:** a route declared `callers: 'service'` is reachable by any holder of a valid internal token addressed to that service, including a person's. Kong-routed requests are filtered by `edge-auth` (`authorize.ts:57`), but a service-to-service call never passes Kong, so nothing checks the declared kind.
**How to avoid:** Pattern 3 in `chassis-http`, with conformance checks for both directions; `permissions` routes are in neither `kong.yaml` nor `clients.json` person routes (D-18), and the chassis check is the second wall.

### Pitfall 6: name-prefix ownership is ambiguous
**What goes wrong:** D-20's rule ("a type starts with the service's name in underscore form") makes `sample_sink_example` start with `sample_`. Whichever service the check asks about, `startsWith` gives two owners.
**How to avoid:** the generator builds `ownedTypes` from each module's own `type` definitions (not `extend type` of base types), refuses a type whose longest matching service prefix is not its own module's service, refuses duplicates, and `permissions` looks up `ownedTypes[caller].includes(type)`. Test with `sample` and `sample-sink` fixtures, which already exist in the repository.

### Pitfall 7: three schemas pin `calls`
**What goes wrong:** relaxing `calls` in the chassis `declarations.v1.json` (`"maxItems": 0`, line 7) is not enough: Setpiece's generator vendors a copy (`platform/generate/schema/declarations.v1.json`, 04-02's drift pitfall), `inputs.ts` types it `unknown[]`, and `edge-auth`'s `ClientsSchema` is `additionalProperties: false` at the top and inside each route (`inputs.ts:26`, `:40`, `:44`), so a new `calls` key in `clients.json` makes edge-auth refuse to start.
**How to avoid:** one plan changes all three and the golden `edge-auth/clients.json`, with `schemaVersion` still 1 (additive, D-02, D-28).

### Pitfall 8: `uses` means `depends_on: service_healthy`
**What goes wrong:** `compose.ts:196` turns every `uses` entry into a start-up dependency. Putting `openfga` there makes `sample` wait for OpenFGA at boot, which contradicts R-6 (OpenFGA is reported, never fails readiness) and Phase 6's drill. Putting `permissions` there is fine for ordering (sample waits for `permissions` once), but `permissions` is the one hard sibling dependency.
**How to avoid:** OpenFGA is an `authz.url` setting, not a `uses` entry; `permissions` and `edge-auth` use `uses` plus `uses.<name>.url` as the loader requires.

### Pitfall 9: environment overrides need fixed keys
**What goes wrong:** D-06 wants per-target overrides "through the 02-04 environment rule". The loader maps **schema leaves** to variable names (`leaves(schema)` over `properties`), so a `Record<string, …>` of targets cannot be overridden.
**How to avoid:** the outbound config schema lists `openfga` and `permissions` as fixed properties, each with `breaker.threshold`, `breaker.windowMs`, `breaker.minimumRps`, `breaker.halfOpenAfterMs`, `bulkhead`, `retries`; other targets use a `default` block. `config describe` then prints the values (D-06) and `OUTBOUND__OPENFGA__BREAKER__THRESHOLD` works.

### Pitfall 10: a service module alone is not a model
**What goes wrong:** `sample`'s `src/authz/model.fga` says `extend type tenant`; `tenant` lives in Setpiece's base module, so `fga model test` on the service file fails in the **chassis** repository's template CI.
**How to avoid:** template v5 ships a stand-in base file under the service's `test/` (copy of the four base types) and its `model.test.fga.yaml` points at a small `fga.mod` listing the stand-in and the module; Setpiece CI runs the same test file against the real base (OQ-6). The generator test composes the real base and every module with `@openfga/syntax-transformer` so drift fails there.

### Pitfall 11: the `fga` CLI reads a config file from the working directory
**What goes wrong:** before v0.9.0 a config file in the current directory could override the server endpoint and token issuer (GHSA-6mmf-c7m2-3pv9, CHANGELOG 0.9.0). A CI step run inside a checked-out repository directory could be redirected by a file in the repo.
**How to avoid:** pin v0.9.0 or later, and run `fga` with an explicit `--api-url`, `--store-id` and token flags from a clean temporary directory in `fga-init`.

### Pitfall 12: service-token minting is an unauthenticated-looking route on the services network
**What goes wrong:** `/v1/service-tokens` authenticates with Basic credentials and is reachable by every service container. A compromised service could try other services' secrets. There is no Kong rate limit in front of it.
**How to avoid:** constant-time compare; a small per-source failure counter with a delay or refusal; log each issue with `sub`, `aud`, `tenant`, `jti`, never the secret; refuse unknown service names without revealing which part failed; the audience must be in the caller's `calls`; the tenant must be in `deploy/tenants.yaml`. Secrets are alphanumeric with no trailing newline (secrets-init rule).

### Pitfall 13: `ctx.revoke` and the single transaction per request
**What goes wrong:** `ctx.revoke` is called **before** `db.tx`, after the idempotency short read; the route's `db.tx` is the one allowed transaction. Reading the row's stored version for the revoke must therefore not use a second `db.tx` on the request context.
**How to avoid:** read the version with `db.pool.query` through a read-only helper that sets the tenant itself (`set_config('chassis.tenant_id', …, true)` in a short transaction on a pool client), or with a fresh context as in Pitfall 2. Check that RLS still applies (the test: another tenant's row gives 404 before any revoke).

### Pitfall 14: the sender check for `cmd.permissions` needs the index
**What goes wrong:** `platform/index.json` `senders.permissions` is derived from `events.acceptsCommandsFrom` of `permissions` (`platform-index.ts` lines 17 to 25). If every authz service gets `permissions` as a command target automatically (D-13) but `permissions` lists senders by hand, a new service's grant is dropped by the sender check as a forgery.
**How to avoid:** the generator derives `senders.permissions` from every declaration that lists `permissions` in `events.commandTargets`, and refuses a mismatch with `permissions`' own list.

## Code Examples

### Breaker and retry wiring (verified behaviour)
```ts
// Source: cockatiel 4.0.0 dist/*.d.ts read this session; thresholds from S-1 (checkpoint-scenarios.md "Finding S-1")
import { SamplingBreaker, circuitBreaker, bulkhead, retry, handleWhen, wrap, ExponentialBackoff } from "cockatiel";

const breaker = circuitBreaker(handleWhen((e) => e instanceof UpstreamError), {
  halfOpenAfter: 5_000,
  breaker: new SamplingBreaker({ threshold: 0.5, duration: 10_000, minimumRps: 2 }), // 50% over >= 20 calls in 10 s
});
breaker.onBreak(() => reportOnce("outbound breaker opened", target)); // D-07: once per opening
const policy = wrap(retry(handleWhen(isRetriable), { maxAttempts: 2, backoff: new ExponentialBackoff() }), breaker, bulkhead(32, 0));
```

### OpenFGA check over the outbound client
```ts
// Source: OpenFGA API spec (CheckBody: tuple_key, authorization_model_id, consistency)
await out.post("openfga", `/stores/${storeId}/check`, {
  tuple_key: { user: `user:${caller.sub}`, relation, object: `${type}:${id}` },
  authorization_model_id: modelId,
  consistency: sensitive || afterWrite ? "HIGHER_CONSISTENCY" : "MINIMIZE_LATENCY",
}); // response { allowed: boolean }; anything unparseable or a thrown UpstreamError -> 503 Problem retryable:true
```

### Write with idempotent apply
```ts
// Source: OpenFGA API spec (WriteRequestWrites.on_duplicate, WriteRequestDeletes.on_missing)
body: { writes: { tuple_keys: [tuple], on_duplicate: "ignore" }, authorization_model_id: modelId }   // grant
body: { deletes: { tuple_keys: [tuple], on_missing: "ignore" }, authorization_model_id: modelId }   // revoke
```

### Module composition check in the generator
```ts
// Source: @openfga/syntax-transformer 0.2.3, run this session on Node 26.14.0
import { transformer } from "@openfga/syntax-transformer";
const model = transformer.transformModuleFilesToModel([{ name: "core.fga", contents }, { name: "sample.fga", contents }], "1.2");
// -> type_definitions [tenant(member), floor(tenant), user, app, sample_example(tenant, owner, viewer, can_read, can_change)]
```
(`module <name>` heads each file; the schema version is the second argument; without it the call throws `schema-version-required`.)

### A model file and its cross-tenant test (shape)
```yaml
# Source: [CITED: openfga.dev/docs/modeling/modular-models]; the test-file keys are [ASSUMED] until run by the CLI in CI
name: sample_example is not readable across tenants
model_file: ./fga.mod
tuples:
  - { user: "user:anne", relation: owner, object: "sample_example:1" }
  - { object: "sample_example:1", relation: tenant, user: "tenant:a" }
tests:
  - name: tenant b member cannot read
    check:
      - { user: "user:bob", object: "sample_example:1", assertions: { can_read: false } }
```

### Revoke key
```ts
// Source: design-checkpoint §4.5 "The revoke's idempotency key is hash(request key, object, relation, subject)"
const revokeKey = createHash("sha256").update(canonicalJson({ key: idempotencyKey, object, relation, subject })).digest("hex").slice(0, 64);
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Single `fga.dsl` per deployment | Modular models: `fga.mod` with `schema: '1.2'` and `contents:` | OpenFGA docs (current) | Per-service modules composed by the generator (D-29) |
| One write call per tuple, errors on duplicate | `on_duplicate: ignore` and `on_missing: ignore` on `/write` | in the API spec fetched this session | Makes the "apply the stored op" step idempotent (§4.5b step 4) |
| N single checks for a list | `BatchCheck` (`/batch-check`, correlation ids) | in the API spec | Z-7; chunk at 50 |
| Library-default breaker | Explicit values per target | M0020 | S-1 numbers in config and `config describe` |
| `fga` CLI config file in the working directory | Fixed in 0.9.0 (GHSA-6mmf-c7m2-3pv9) | 2026-11-12 | Pin >= 0.9.0 |

**Deprecated/outdated:** `@testcontainers/kafka`-style modules for OpenFGA: none exist; use `GenericContainer`.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Phases 1 to 4 pass as CONTEXT D-01 to D-03 describe (Phase 1's OpenFGA in `compose.base.yaml` by digest, `openfga-migrate`, key file; chassis 0.1.6 interfaces) | whole document | `compose.base.yaml`, `fga/`, `scripts/secrets-init` are **not on this branch** (checked: no `fga/` directory; `platform/chain/ci/` is the stand-in); reconcile as 02-21 and 03-13 did |
| A2 | The OpenFGA server (v1.23.0) accepts every request shape quoted from the API spec on `main`, including `on_duplicate` and `consistency` | Pattern 2 | A field is newer than v1.23.0: CI authz job fails on the first write; fix by dropping the field. Medium |
| A3 | `fga model test` accepts a `fga.mod` as `model_file`, and `contents` entries may use `..` paths | Code Examples, OQ-5 | Test files or `fga.mod` layout change; fallback: generator copies modules into `fga/modules/` |
| A4 | The `openfga/cli` image and the release tarball both contain the `fga` binary at a stable path usable in a multi-stage `COPY` | Alternatives | Use the checksum-verified tarball in the init image instead |
| A5 | OpenFGA's memory datastore is enough for every Phase 5 CI clause | Pattern 8 | Add `openfga-migrate` and a Postgres datastore to the stand-in |
| A6 | The preshared key file name is `openfga-key` under `/run/secrets/chassis/` | Pattern 2 | One reconcile edit when Phase 1's name is known |
| A7 | `@openfga/syntax-transformer` is the official OpenFGA package (name found through the registry) | Package Legitimacy Audit | Do not install; write the generator's module checks with a small DSL reader instead |
| A8 | Phase 1's host OpenFGA uses a Postgres datastore, so Postgres-backed behaviour is proven on the host, not in CI | Pattern 8 | A Postgres-only OpenFGA bug is found late |
| A9 | One replica per service, so an in-process refusal window is enough (D-11) | Pattern 5 | Duplicate audit records after a restart, the safe direction |
| A10 | The `callers` hook can read `callers` from route config added in `http.ts` without breaking declarations export | Pattern 3 | Small refactor in `chassis-http` |

## Open Questions (RESOLVED)

1. **OQ-1: `@openfga/sdk` or direct HTTP (D-09, the researcher decides).**
   - What we know: the SDK takes a custom axios instance, so a swap is possible; it brings axios 1.21.1, `jose` 5.10.0 and its own retry.
   - What's unclear: whether an axios adapter over undici stays correct across SDK minors.
   - **Recommendation:** direct HTTP through the outbound client with TypeBox-validated responses. Keep the SDK out of every service; `@openfga/sdk` is not added anywhere. Record in the plan that D-09's fallback is the chosen path.
   - Resolved: recommendation taken; direct HTTP through the outbound client, no `@openfga/sdk` anywhere (05-10; lint bans the SDK in 05-04).

2. **OQ-2: the claim that marks a service token (D-28).**
   - What we know: `InternalTokenClaims` has no such claim; design-checkpoint §4.5 states service callers have `sub = client_id = svc:<name>`.
   - **Recommendation:** treat `sub === client_id` with `sub` matching `^svc:[a-z][a-z0-9-]*$` as the marker (no schema change), and add an explicit optional claim only if Harry wants one visible in tokens. Keycloak person ids are UUIDs, so the prefix cannot occur in a person token.
   - Resolved: recommendation taken; `sub === client_id` matching `^svc:` marks a service token, no new claim (05-07, 05-20).

3. **OQ-3: enforcing `callers`.**
   - **Recommendation:** add the Pattern 3 hook in `chassis-http`, with conformance checks in both directions, in the same plan as the service-token verification; it is needed by D-18 and is invisible to existing person routes (they declare `person`).
   - Resolved: recommendation taken; the caller-kind hook is in chassis-http (05-07), with conformance checks both ways (05-12).

4. **OQ-4: the subject of a check in a message handler (R21a).**
   - What we know: D-10 says the subject comes from the token's `sub`; a message handler has no token, only `ce_authid` and `ce_authtype`.
   - **Recommendation:** in a message context the subject is `ce_authid` when `ce_authtype` is a person (`app_user`), and a service actor (`service_account`) is denied (no check made) unless a later phase says otherwise; the refusal is final and audited per C0008 W-9. Confirm in the plan that writes `can()` for messages.
   - Resolved: recommendation taken; in a message context the subject is `ce_authid` for `app_user` and a `service_account` actor is denied without a call (05-10), and refusals there are final (05-09, 05-11).

5. **OQ-5: `fga.mod` `contents` paths.**
   - **Recommendation:** the generator writes `fga/fga.mod` with paths relative to `fga/` (`base.fga`, `../services/<svc>/src/authz/model.fga`); the CI authz job runs `fga model write --file fga/fga.mod` against the memory OpenFGA first. If the CLI refuses `..`, the generator copies modules to `fga/modules/<svc>.fga` and a stale-copy check fails CI.
   - Resolved: recommendation taken; paths relative to `fga/` (05-21), proven with the real CLI in the `fga` workflow (05-23), with the `fga/modules/` copy as the fallback if `..` is refused.

6. **OQ-6: the base module in template CI.**
   - **Recommendation:** template v5 carries a stand-in base under `test/` and its own small `fga.mod`; Setpiece CI runs the same `model.test.fga.yaml` against `fga/fga.mod`. Drift between stand-in and base is caught by the generator test (Pitfall 10).
   - Resolved: recommendation taken; template v5 ships a stand-in base and `fga.mod` under `test/authz/` (05-17); the generator refuses a drifted stand-in (05-22); Setpiece runs each model test against `fga/fga.mod` (05-28).

7. **OQ-7: ownership naming (D-20).**
   - **Recommendation:** Pitfall 6: exact `ownedTypes`, longest-prefix refusal, the service-name underscore form as the prefix. Say so in the plan; Harry's D-39 list names only the audit and event type names.
   - Resolved: recommendation taken; exact `ownedTypes` from each module's own types, longest-prefix and duplicate refusals (05-22), exact lookup in `permissions` (05-25).

8. **OQ-8: where the refusal window and metric live.**
   - **Recommendation:** in `chassis-authz`, one `Map` per process pruned on each write; a counter `chassis.authz.refusals` with attributes `action` and `service`, left for Phase 6 to adopt as it did `chassis.events.parked`.
   - Resolved: recommendation taken; one `Map` per process and the `chassis.authz.refusals` counter in chassis-authz (05-11).

9. **OQ-9: how `trx.grant` gets an actor into the command and `/v1/grants` body.**
   - **Recommendation:** the payload field `actor { type, id }` from `envelopeFromContext`'s columns; `permissions` ignores it for authorisation and uses it only for the envelope (D-23). Both paths are compared in one test (design-checkpoint §4.6 "Step 8 compares the two").
   - Resolved: recommendation taken; `actor { type, id }` in the command payload and the `/v1/grants` body (05-13), compared across both paths (05-09, 05-27).

10. **OQ-10: the grant wait (D-13) and the revoke deadline.**
    - **Recommendation:** 2 s cap for the grant (Claude's pick, as D-13 says), the request's remaining budget minus 50 ms for revoke; both go through the outbound client, so the breaker applies.
    - Resolved: recommendation taken; 2 s capped by the budget for the grant (05-13), budget minus 50 ms for the revoke (05-14).

11. **OQ-11: how `authz()` adds `permissions` to command targets and `calls`.**
    - What we know: `events(...)` builds `commandTargets` (`events.ts` `declaration.commandTargets: Object.keys(options.commandTargets ?? {})`) and `defineService` hard-codes `calls: []` (`define-service.ts:156`).
    - **Recommendation:** `authz({ service, events, relations, model })` returns `{ extension, declaration: { calls: ['permissions'], commandTargets: { permissions: { schemasDir } }, relations, model } }`; `defineService` merges, and `events(...)` accepts an `extraCommandTargets` from `authz()`. `calls` items become plain service names (strings with the `uses` pattern), `uses` stays the URL list.
    - Resolved: taken with one change: `authz()` returns an events-options fragment (`commandTargets.permissions` and the refusal audit type) that the service passes into `events({...})`, so `events(...)` itself is unchanged; `defineService` merges `calls` and the authz block and refuses an authz registration without the `permissions` target (05-02, 05-11, 05-13, 05-16).

12. **OQ-12: one table or two for `permissions`.**
    - **Recommendation:** one aggregate table `relationships` (deterministic id, chassis `version`, `source_version`, `op`, tenant leading, RLS), because `trx.change` requires an aggregate row and the event numbering is the row version; the external version is a column. A second table adds nothing before OUT-5.
    - Resolved: recommendation NOT taken; CONTEXT D-21's two-store shape is kept: `relationship_version (tenant_id, object, relation, subject, version, op)` with `tenant_id` leading the key, RLS on, written by the version-guarded upsert `on conflict … do update … where relationship_version.version < excluded.version`, plus a separate relationship aggregate whose `trx.change` publishes `ev.permissions.relationship` only when the upsert changed a row (05-24, 05-25). The locked decision wins over the recommendation.

13. **OQ-13: `Db<any>` (D-25).**
    - **Recommendation:** the mechanical change at the sites found by grep (11 files) (`redrive-cli.ts`, `retry.ts`, `outside-tx.ts`, `loop.ts`, `subscribe.ts`, `metrics.ts`, `delivery.ts`, `discard.ts`, `park.ts`, `redrive.ts`, `runtime.ts`), with the API report refreshed; do not change `Db`'s default type argument.
    - Resolved: taken in a narrower form; only the exported option types (`startEvents`, `RedriveWiring`, subscribe and discard options) widen to `Db<any>`, internal parameters stay unless `tsc` needs them (05-05).

14. **OQ-14: host-only items.**
    - The p95 under 10 ms (E08 R7e) and the OpenFGA-down drill are Phase 6 (D-12); the CI authz job proves the 503 by stopping OpenFGA, and the unit proof is the open breaker making no network call.
    - Resolved: recommendation taken; the OpenFGA-down 503 and S-1's breaker are proven in the CI authz job (05-29); the host drill and p95 are Phase 6, and `scripts/authz-check` skips the OpenFGA-stopping tests on the host by name (05-30).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | everything | yes | 26.14.0 | none needed |
| pnpm | chassis and Setpiece | yes | 12.25.1 (the `pnpm --version` this session) | none needed |
| Docker daemon | Testcontainers, authz job | **no** (CLI at `/usr/bin/docker`, no `/var/run/docker.sock`) | none | GitHub Actions `ubuntu-latest` (D-36) |
| `psql` client | scripts | yes (client 16.15; `/usr/lib/postgresql/16/bin` has client tools only, no `initdb`) | 16.15 | Testcontainers in Actions |
| `fga` CLI | `fga model test`, `fga-init` | no (a v0.9.0 tarball was downloaded and its checksum verified; **not executed**) | 0.9.0 | Run in Actions through the pinned `openfga/cli` image or the verified tarball |
| `copier` | `copier recopy` for template v5 | **no** | none | Install per task as in Phase 3 (03-20) and Phase 4 |
| `cosign` | init-image identity check | **no** | none | Actions (`sigstore/cosign-installer`) |
| `gh` | PRs and Actions logs | installed (2.89.0) but **GitHub access is not enabled for this session** (every API call returned 403 "GitHub access to this repository is not enabled") | n/a | The orchestrator's token; executors read CI through the REST route recorded in Phase 4 |
| `jq`, `curl` | scripts, probes | yes | 1.7, 8.5.0 | none needed |
| Network to npm, Docker Hub, GitHub raw and release files | version checks | yes (through the proxy) | n/a | none needed |
| GitHub Packages `read:packages` token | installing chassis packages locally | no (D-36) | n/a | Dev-only tarballs under `.work/`; CI uses `GITHUB_TOKEN` |
| `harry-msi-server` | host run | Harry's stop (D-39) | n/a | Record pending in `05-EXIT-EVIDENCE.md` as Phase 4 did |

**Missing dependencies with no fallback:** none for planning; the host run needs Harry.
**Missing dependencies with fallback:** Docker, `fga`, `copier`, `cosign`, `read:packages` (Actions or local installs).

## Validation Architecture

> `workflow.nyquist_validation` is `true` in `.planning/config.json` (read this session).

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest ^5.1.2 (chassis catalog) with Testcontainers 12.2.1 (`postgres:18`, `apache/kafka:4.4.0`, `openfga/openfga:v1.23.0`); `node --test` for Setpiece scripts; `vitest` per Setpiece package (`platform/generate`, `platform/chain`, `platform/e2e`, `services/*`); `fga model test` for models |
| Config file | chassis root `vitest.config.ts` (`projects: ["packages/*"]`); Setpiece per package |
| Quick run command | `pnpm --filter @outer-pale/chassis-authz test` (fake OpenFGA, no container); `pnpm --dir platform/generate test`; `pnpm --filter edge-auth test` |
| Full suite command | chassis: `pnpm -r test && pnpm -r check`; Setpiece: `pnpm --dir platform/generate test && node platform/generate/main.ts --check && pnpm -r --filter './services/*' test` plus the `authz` workflow |

Where: **C** chassis CI, **S** Setpiece CI (no containers), **X** Setpiece Actions container job, **H** `harry-msi-server`, **L** local (this machine: no Docker, no Postgres server).

### Phase Requirements to Test Map

| Req ID | Behavior | Test Type | Automated Command | Where | File Exists? |
|--------|----------|-----------|-------------------|-------|--------------|
| AUTHZ-01 | E08-1/R1: subject is the token `sub`, no API takes a subject | unit (fake OpenFGA records the request) | `pnpm --filter @outer-pale/chassis-authz test -- subject` | C, L | no, Wave 0 |
| AUTHZ-01 | R2: first refusal audited once per minute, later raise a metric, 403 | integration (Postgres) + unit with a fake clock | `... test -- refusal-audit` | C (L for the window logic) | no |
| AUTHZ-01 | R2 on an idempotent POST route (Pitfall 2) | integration | `... test -- refusal-audit-with-hooks` | C | no |
| AUTHZ-01 | R3: OpenFGA down gives 503 `retryable:true`; open breaker makes no network call | unit + authz job (stop OpenFGA, call `sample`) | `... test -- fail-closed`; `authz` workflow step `openfga-stopped-503` | C, L, X | no |
| AUTHZ-01 | R4: cross-tenant denied before OpenFGA | unit (fake counts calls = 0) + CI authz job | `... test -- cross-tenant` | C, L, X | no |
| AUTHZ-01 | R5/R6/R6a: consistency, memo per request, one `BatchCheck` or `ListObjects` call | unit | `... test -- consistency memo lists` | C, L | no |
| AUTHZ-01 | R7c: undeclared relation fails start-up listing it | unit | `... test -- undeclared-relation` | C, L | no |
| AUTHZ-01 | R21a: a refusal in a message handler drops with one audit, no parked row, no report | integration (Postgres, Kafka) | `... test -- refusal-in-handler` | C | no |
| AUTHZ-01 | model composition and cross-tenant model test | `fga model test` + generator golden | `fga model test --tests ...` in a clean dir; `pnpm --dir platform/generate test -- fga` | X (CLI), S | no |
| AUTHZ-02 | creator becomes owner; grant command always written; direct call after commit | integration + authz job (owner can read at once) | `... test -- grant`; authz job `creator-owns` | C, X | no |
| AUTHZ-02 | blocked direct grant still arrives through the outbox (injected failure) | authz job | `authz` job `lost-grant-arrives-by-outbox` | X, H | no |
| AUTHZ-02 | `afterCommit` error does not fail the response (Pitfall 3) | unit/integration | `... test -- grant-direct-failure` | C | no |
| AUTHZ-02 | D-24: fail, retry succeeds, redrive in order, for an outside handler | integration with fixture subscriber (clock) | `pnpm --filter @outer-pale/chassis-events test -- outside-retry` | C | no |
| AUTHZ-02 | same, on `sample-sink` on the host | host | `scripts/chain-check` extended (new test) | H | no |
| AUTHZ-03 | revoke sent before the change; failed revoke fails the request, nothing stored | integration + authz job | `... test -- revoke`; authz job `failed-revoke-fails-request` | C, X | no |
| AUTHZ-03 | forged `If-Match` gives 412, 428 when missing, before any network call | unit/integration | `... test -- revoke-if-match` | C, L | no |
| AUTHZ-03 | retried revoke identical (same key and version); completed request replays with no second revoke | integration | `... test -- revoke-retry` | C | no |
| AUTHZ-04 | lint: no write call outside `permissions`, no role/scope checks, no `@openfga/sdk` import | lint fixtures red on bad, green on good | `pnpm --filter @outer-pale/chassis-eslint-config test` | C, L | no |
| AUTHZ-04 | `permissions` refuses a type the caller does not own: 403 direct, audit + no apply on outbox | integration + authz job | `... test -- ownership` (Setpiece `services/permissions`) | S/X | no |
| AUTHZ-04 | ownership naming collision (`sample` vs `sample-sink`) | generator unit | `pnpm --dir platform/generate test -- owned-types` | S, L | no |
| AUTHZ-04 | `callers` enforced both ways | conformance | `... chassis-http test -- callers` | C, L | no |
| AUTHZ-05 | (blocked) race gate of 4.5b | integration | not planned until D-27 is ruled | X | n/a |
| RES-04 | breaker at 50% over 20 calls in 10 s, open 5 s, one probe; 4xx never counted | unit with fake clock and fake server | `pnpm --filter @outer-pale/chassis-core test -- outbound-breaker` | C, L | no |
| RES-04 | one report per opening, N calls give N 503s | unit | `... test -- breaker-report-once` | C, L | no |
| RES-04 | retries only on the listed conditions, 10% budget, bulkhead 32, no call at zero budget | unit | `... test -- outbound-retry bulkhead budget` | C, L | no |
| RES-04 | `config describe` shows breaker values per target; env override works | unit | `... test -- outbound-config` | C, L | no |
| (D-28) | `/v1/service-tokens`: Basic, audience in `calls`, tenant in `tenants.yaml`, 60 s, `sub svc:<name>` | edge-auth unit | `pnpm --filter edge-auth test -- service-tokens` | S, L | no |
| (D-30) | `fga-init` twice: one store, same model id | authz job | `authz` job step `fga-init-twice` | X, H | no |
| (D-16) | Setpiece contract files equal the installed `chassis-authz` copy | CI diff | script in `repo-checks` | S | no |
| (D-25) | `startEvents` accepts `Db<any>`; template v5 has no `forEvents` | type test, template-check | `tsc` in chassis-events and template check | C | no |
| (D-26) | `commit(conn, {audit})` through `db.tx` suffices for refusal and store | covered by the two integration tests above | n/a | C | n/a |

### Sampling Rate

- **Per task commit:** the owning package's quick test (the container-free ones: breaker, retry, budget, check shapes, subject, memo, lint, generator goldens, edge-auth).
- **Per wave merge:** `pnpm -r test` in the changed repo plus the touched CI jobs; container suites run only in Actions (D-35, D-36).
- **Phase gate:** both repositories green, the `authz` workflow green, host output saved to `05-EXIT-EVIDENCE.md` or listed as pending with the exact command (D-04).

### Wave 0 Gaps

- [ ] `chassis-core` outbound module and its test setup (`undici`, `cockatiel` behind the SUS checkpoint for undici)
- [ ] `chassis-testing`: `startTestOpenFga()` (`GenericContainer`, `Wait.forHttp("/healthz", 8080)`, memory datastore, preshared key), `startFakeOpenFga()` (`node:http`), authz conformance checks with passing and broken fixtures
- [ ] `chassis-authz` package scripts (`test` is missing from its `package.json`; it only has `build` and `check`), vitest wiring, `@outer-pale/chassis-testing` devDependency, `schemas/` in `files`
- [ ] `chassis-eslint-config`: three rules and fixtures (`no-restricted-syntax` and `no-restricted-imports` entries; the rule file is `index.js` with a `paths` list; the write-entry exemption for `permissions` is a second config block)
- [ ] Setpiece: `platform/generate/fga.ts` and golden files, `services/edge-auth/test` for service tokens, `platform/chain/ci` OpenFGA service and `fga-init`, `.github/workflows/authz.yml`
- [ ] Framework installs: `undici@8.13.1`, `cockatiel@4.0.0` (chassis-core); `@openfga/syntax-transformer@0.2.3` (generator devDependency, behind the SUS checkpoint)

**How each check runs under D-34 to D-37:** every chassis container test (Postgres, Kafka, OpenFGA) runs in the chassis CI `check` job on the PR; this session cannot run them, so the plan's verify step is "push, read the CI run" (through the REST route used in Phase 4, since `gh` is not enabled here). Container-free tests run locally (`pnpm --filter … test` with the fake OpenFGA and fake clock). Setpiece packages are installed from local dev tarballs under `.work/` (never committed, lockfile untouched) until the published chassis 0.1.7 resolves with `GITHUB_TOKEN` in CI. Tags cannot be created: the release is a version-bump PR and `publish.yml` publishes on push to `main`; `v0.1.7` and `template-v5` go in `HARRY-ACTIONS.md` with their SHAs.

## Security Domain

> `security_enforcement` applies (Phase 3 recorded ASVS level 1, `security_block_on` high).

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Service-context tokens: HTTP Basic with the service's own client secret (file), constant-time compare, 60 s tokens signed by `edge-auth` (R-5); OpenFGA preshared key as a secret file |
| V3 Session Management | no | Tokens are 60 s and stateless; no sessions |
| V4 Access Control | **yes** | The phase's subject: OpenFGA decides every permission, fail closed; tenant compared before the call; `callers` enforced in `chassis-http`; only `permissions` writes; ownership by exact `ownedTypes`; `acceptsOnBehalfOf` only in `permissions` and only from service callers |
| V5 Input Validation | **yes** | TypeBox bodies with `additionalProperties: false`; OpenFGA object and relation length limits (256 and 50) checked before sending; the command schema validated at write and on receipt; responses validated before use |
| V6 Cryptography | yes | EdDSA via `jose` through existing `mintInternalToken`; `timingSafeEqual`; no new crypto |
| V7 Error handling and logging | yes | Stable event codes for refusals, breaker openings and dropped commands; never log secrets, tokens or the preshared key; one audit record per actor, action, object, minute |
| V8 Data protection | yes | Audit and outbox payloads hold ids only; `relationship_version` has `tenant_id` leading and RLS |
| V10 Malicious code and supply chain | yes | Exact pins, `minimumReleaseAge`, no SDK, `undici` SUS checkpoint, OpenFGA and `fga` CLI by digest/checksum, run `fga` in a clean directory (Pitfall 11) |
| V13 API | yes | `permissions` routes never in `kong.yaml`; service tokens only |
| V14 Configuration | yes | OpenFGA's preshared key grants full read and write (R-8 interim): stated, with lint as the control |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| A service writes relationships directly with the shared preshared key | Elevation of privilege | Lint (D-33) as the stated interim (R-8); `permissions` ownership check; known-failing conformance item in Phase 7 |
| A caller makes a check as another person | Spoofing | No API takes a subject; the subject is `request.caller.sub` only; `onBehalfOf` changes the envelope only |
| Cross-tenant read through a shared model | Information disclosure | Tenant compared before OpenFGA (Z-3) plus the model grants nothing across tenants (tested with `fga model test`) |
| A late grant undoes a revoke | Tampering | Versioned store, `where stored.version < v`; the full 4.5b gate is AUTHZ-05 (blocked) |
| A forged `If-Match` writes an arbitrary version | Tampering | Revoke version read from the stored row; 412/428 before any call |
| Grant on a type the caller does not own | Elevation of privilege | `ownedTypes` exact lookup keyed by token `sub` or stamped `ce_source` |
| Forged `cmd.permissions` record | Spoofing | Phase 4's sender check plus `senders.permissions` derived from declarations (Pitfall 14) |
| Guessing service secrets at `/v1/service-tokens` | Spoofing | Constant-time compare, failure counting, no hints in the error, audience and tenant checks |
| OpenFGA outage becomes an allow | Elevation of privilege | Fail closed: breaker open or unparseable answer is 503 |
| Retry storm on a failing OpenFGA | Denial of service | 10% budget, bulkhead of 32, breaker |
| A person token reaching a service-only route | Elevation of privilege | `callers` hook (Pitfall 5) |
| `fga` CLI redirected by a working-directory config | Tampering | CLI >= 0.9.0, explicit flags, clean directory |
| Audit flood from repeated refusals | Denial of service | One record per actor, action, object, minute; the rest a metric |

## Recommended Plan Shape

Numbering is the planner's. One PR per chassis plan, squash-merged when CI is green (D-37); Setpiece plans commit on `claude/out-198-phase-5` (D-38). Chassis stays on 0.1.x: one release PR to **0.1.7** at the end of the chassis track (D-35). Blocked AUTHZ-05 plans last, with nothing depending on them (D-27).

| Wave | Chassis track (C) | Setpiece track (S) |
|------|-------------------|--------------------|
| 1 | **C1** D-24: `runOutside` parked-head option, `retry.ts` and `redrive.ts` outside branch, remove `OUTSIDE_NOT_RETRIABLE`, fixture-subscriber tests. **C2** D-25: `Db<any>` in the 11 files, refreshed API report. **C3** declarations additive fields (`calls` items, relations with sensitivity, model module, `acceptsOnBehalfOf`), `defineService` merge | **S1** `calls` relaxed in the vendored schema, `inputs.ts`, `edge-auth` `ClientsSchema`, generator writes `calls` into `clients.json` (golden) |
| 2 | **C4** outbound client in `chassis-core` (undici, cockatiel, budget, config schema with static keys, token source), behind the SUS checkpoint. **C5** `chassis-http` caller kinds and `acceptsOnBehalfOf` parsing | **S2** `edge-auth` `POST /v1/service-tokens` and client-secret loading; `scripts/service-secrets.mjs`; generator mounts client secrets |
| 3 | **C6** `chassis-testing` OpenFGA container and fake server. **C7** `chassis-authz` part 1: `authz()`, declared relations, `can`/`allowed`/`which`, memo, consistency, tenant guard, fail closed | **S3** generator: `fga/fga.mod`, `ownedTypes` in `platform/index.json`, senders for `permissions`, refusals (prefix collision, `acceptsOnBehalfOf` outside `permissions`) |
| 4 | **C8** `chassis-authz` part 2: refusal audit (`<svc>.audit.refusal.v1`), message-context refusal. **C9** part 3: `trx.grant`, grant command schema, direct call. **C10** part 4: `ctx.revoke`, version read, `If-Match`, idempotent key | **S4** init image: `fga` CLI and `fga-init`, base module `fga/base.fga` |
| 5 | **C11** P-5 `authclaims.via` in the message context; write entry point and the three lint rules. **C12** `conformance()` authz checks with broken fixtures | **S5** `contracts/permissions` and its diff check (D-16); CI stand-in gains OpenFGA and `fga-init` |
| 6 | **C13** template v5 (authz registration, model and test, owner grant, check, share and unshare). **C14** release PR 0.1.7 (no tag) | **S6** `services/permissions` from template v5: store, subscriber, routes, events (D-17, D-21, D-22) |
| 7 | | **S7** `sample` on v5 with `copier recopy`; `sample-sink` takes the new chassis; regenerate platform files |
| 8 | | **S8** the `authz` CI job and its named tests (Pattern 8) |
| 9 | | **S9** host check script and host run on `harry-msi-server`, `05-EXIT-EVIDENCE.md`, `HARRY-ACTIONS.md` (tags, AUTHZ-05 ruling, type names, store name) |
| 10 | | **S10** ship: jit:run and the one PR for OUT-198 |
| blocked | | **S11 to S13** (AUTHZ-05): lock pool and lock check, `db.tx`-on-a-session seam, the gate. Run only on Harry's acceptance (D-27) |

Notes for the planner:
- C1, C2, C3 and S1 are independent and can start together. C4 needs no Phase 5 predecessor and can start in wave 1 if capacity allows.
- Everything that needs a container is proven by pushing and reading CI; write each container test to fail, not skip, without a runtime (Phase 3 rule, C0010 10.8).
- Each chassis plan updates `etc/*.api.md` and adds a patch changeset.
- The first chassis plan to land should be C1: Phase 4's own `HARRY-ACTIONS.md` review item 1 asks for the decision, and D-24 is required (D-24 text).

### AUTHZ-05 notes (for the blocked plans only)

- `pg_advisory_lock(hashtext(...))` uses an int4 key; the consumer's key lock already uses `hashtext(subscriber || ':' || partition_key)` (`outside-tx.ts` `LOCK_KEY`). Use the two-int4 form `pg_advisory_lock(namespace, hashtext(tenant || ':' || relationship))` with a fixed namespace constant so a relationship lock and a consumer lock cannot collide.
- Step 5's "lock still held" query reads `pg_locks` for `locktype = 'advisory'`, `pid = pg_backend_pid()`, and for the two-int4 form `classid` and `objid` carry the two keys with `objsubid = 2` [CITED: PostgreSQL docs, `pg_locks`; not run here].
- `commit(connection)` honours a given connection only without `audit` (04-33 deviation 1); the `db.tx`-on-a-session seam in `chassis-db` is the blocked plan's first task (D-26).
- The gate's "lock session killed mid-write" is `pg_terminate_backend` on the lock connection from a second connection; `db.session` already destroys a connection that throws, which drops the lock.

## Project Constraints (from CLAUDE.md)

- Node 22 for the repo's ADR scripts; services run Node 26. `node scripts/adr-check.mjs` is the only required CI check and must pass before a PR. Never edit `docs/chassis/adr-combined.md` (generated) or `docs/adr/` (locked) without Harry.
- Authority order: master ADRs, design checkpoint (rulings R-0 to R-16, punch list P-1 to P-15), scenarios, chassis ADRs; cite a file and section for every requirement or decision. Linear text and epic plans are indexes, never sources.
- ADR 0017 in the chassis set was removed on purpose (`KNOWN_GAPS`): do not reuse the number.
- Anything needing Docker runs on `harry-msi-server`; the cloud environment has no Docker daemon (confirmed: no `/var/run/docker.sock`).
- Planning is in `.planning/`, committed; each GSD plan becomes a Linear sub-issue of OUT-198. Scratch and review reports go in `.work/` (never committed).
- Commit and PR titles: CONTEXT D-38 uses `<type>(05): … (OUT-198)`; the CLAUDE.md `docs(<EPIC>)` rule is still awaiting Harry (Phase 4 `HARRY-ACTIONS.md`).
- Claude may squash-merge its own PRs once CI is green; run `jit:run` before a PR opens (executors have no subagent tool, so it runs only in the ship plan, D-37).
- Done means a check passed: each plan names the command it ran and what it printed.
- Surgical changes: do not refactor adjacent Phase 2 to 4 code except where D-24, D-25, `calls` and the caller-kind check force it.
- Treat design talk as work in progress; the audit type (D-11), the command and event types (D-17), the store name (D-30) and the AUTHZ-05 ruling (D-27) are Harry's stops (D-39). Phase 5 has no gate.
- Global instruction: tell Harry when a convention or command is wrong twice; candidates seen this session: `gh` is installed but not enabled for this session, so CI results need the REST route recorded in Phase 4.

## Sources

### Primary (HIGH confidence)
- Run this session: `npm view` for `undici`, `cockatiel`, `@openfga/sdk`, `@openfga/syntax-transformer`, `testcontainers`, `@testcontainers/openfga` (E404), `axios`, `jose`; `gsd_run query package-legitimacy check`; Docker Hub tags API for `openfga/openfga` and `openfga/cli`; a scratch test of cockatiel 4.0.0 `SamplingBreaker`, `circuitBreaker`, `BrokenCircuitError` and an undici 8.13.1 `Pool` request on Node 26.14.0; `@openfga/syntax-transformer` composing a base and a service module; `sha256sum` of the `fga_0.9.0_linux_amd64.tar.gz` download against `checksums.txt`; environment probes
- Chassis code read at `/home/user/chassis` main (`d19ee71`): `chassis-events/src/{events.ts,context.ts,runtime.ts,consumer/outside-tx.ts,consumer/retry.ts,consumer/redrive.ts,consumer/loop.ts,consumer/message-context.ts,consumer/lock.ts,consumer/redrive-cli.ts}`; `chassis-db/src/{tx.ts,extensions.ts,change.ts,session.ts,index.ts}`; `chassis-core/src/{define-service.ts,platform-index.ts,config/load.ts,index.ts}` and `schema/declarations.v1.json`; `chassis-http/src/{http.ts,routes.ts,idempotency.ts,deadline.ts,index.ts,auth/claims.ts,auth/verify.ts}`; `chassis-testing/src/{index.ts,kafka.ts,conformance.ts}` and `package.json`; `chassis-authz/{package.json,src/index.ts}`; `chassis-eslint-config/index.js`; template `src/routes/example.ts`, `db.ts`, `main.ts.jinja`, `config.ts`, `subscriptions.ts`, `redrive-wiring.ts.jinja`; `pnpm-workspace.yaml`
- Setpiece code read: `services/edge-auth/src/{mint.ts,types.ts,authorize.ts,config.ts,inputs.ts,routes/*}`, `platform/generate/{clients.ts,inputs.ts,platform-index.ts,compose.ts}`, `platform/index.json`, `edge-auth/clients.json`, `platform/chain/ci/compose.chain.yaml`, `.github/workflows/chain.yml`, Phase 4 SUMMARY files 04-25, 04-26, 04-33, 04-36 and `HARRY-ACTIONS.md`, `04-RESEARCH.md`
- Repository documents: `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` §1.3 (R-8, R-15, R-16), §3.3, §3.4, §4.2 (retry, redrive, `outsideTransaction`), §4.5, §4.5b, §4.6, §4.10, §4.13, §6 step 8; `checkpoint-scenarios.md` (E-3, E-4, E-5, A-2, S-1); `epics/E08-permissions/notes/spec.md`; `docs/chassis/adr/0008-authorization-interface-and-engine.md` (Z-1 to Z-5, W-9, M-2, M-3); `.planning/phases/05-permissions/05-CONTEXT.md`, `REQUIREMENTS.md`

### Secondary (MEDIUM confidence)
- `https://raw.githubusercontent.com/openfga/api/main/docs/openapiv2/apidocs.swagger.json` (paths, `CheckBody`, `BatchCheckBody`, `ListObjectsBody`, `ConsistencyPreference`, `on_duplicate`, `on_missing`, field length limits), fetched this session; it is `main`, not the v1.23.0 tag (A2)
- `https://raw.githubusercontent.com/openfga/openfga/main/.config-schema.json` (env names and defaults)
- `https://openfga.dev/docs/modeling/modular-models` (`fga.mod`, `schema`, `contents`, `extend type`, one module per file)
- `https://openfga.dev/docs/getting-started/setup-openfga/docker` (run command, preshared flags)
- `https://raw.githubusercontent.com/openfga/cli/main/CHANGELOG.md` (0.9.0 and its GHSA fix)

### Tertiary (LOW confidence)
- `fga model test` file keys and `model_file: fga.mod` support (A3), the `openfga/cli` image layout (A4), PostgreSQL `pg_locks` key layout for the two-int4 form: not run; no Docker and the CLI binary was not executed

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. Versions from the registries and Docker Hub; cockatiel and undici behaviour run on Node 26.14.0. The OpenFGA server and CLI were not run (A2, A3).
- Architecture: MEDIUM. Chassis seams are read from code and the gaps (Pitfalls 1 to 5) are exact; the `permissions` table shape, the `authz()` declaration API and the caller-kind marker are recommendations (OQ-2, OQ-11, OQ-12).
- Pitfalls: HIGH for 1 to 8 and 13 and 14 (each tied to a line read this session), MEDIUM for 10 to 12 (CLI and docs, not run).

**Research date:** 2026-12-01
**Valid until:** 2026-12-08 for `undici` and the `@openfga` packages (all moved within the last three weeks); 2026-12-31 for the design findings and the chassis seams unless Phase 4's merged shapes change.
