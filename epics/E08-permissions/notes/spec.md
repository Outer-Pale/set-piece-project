# E08 · Permissions · spec (build step 8)

Status: r3 passed review (reviews/spec-r3.md), with its five minor findings applied. Written 25 Nov 2026 on the nightly run, after Harry's go-ahead past the stage-0 park (run log D-001).

Abbreviations: **DC** = `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`; **SC** = `…/checkpoint-scenarios.md`; **M00nn** = `docs/adr/00nn-*.md`; **C00nn** = `docs/chassis/adr/00nn-*.md`.

## 1. Outcome

The walking skeleton gains authorization: `chassis-authz` (`can`, `allowed`, `which`, `trx.grant`, `ctx.revoke`, the refusal audit), `acceptsOnBehalfOf`, the outbound client (undici and cockatiel: S-1's breaker, the bulkhead, retries), the `permissions` platform service, the base model, `fga-init`, service-context tokens, and the `calls` part of `edge-auth/clients.json`. Template v5 adds the model (DC §6 step 8 "What").

### Exit criterion (DC §6, step 8, "Done when", word for word)

> **S1 and S2 complete:** 403 plus one audit record per minute; OpenFGA down gives 503; a cross-tenant check is denied; a failed revoke fails the request; a retried revoke is identical; a lost grant call arrives through the outbox (registering `authz()` in `defineService` adds `permissions` to the exported command targets and `calls`; the generator writes `fga/fga.mod`, an OpenFGA modular model listing the base module and every service's module); a write call outside `permissions` fails lint; the 4.5b gate passes, once R-16 is ruled; a revoke with a forged `If-Match` gets 412 and stores nothing;  a second `scripts/up` reuses the OpenFGA store

"On Compose" means on the target host, from a clean checkout, with `scripts/up` (DC §6 preamble).

## 2. Preconditions this step builds on (not built here)

Step 8 depends on steps 3 to 7 (DC §6 "No step needs a later one"): `chassis-core` (`defineService`, `ctx`, declarations export), `chassis-http` (internal-token verification, problems, idempotency), `chassis-db` (`db.tx`, `trx.change`, `If-Match`), `chassis-events` (outbox, `trx.command`, `trx.audit`, consumer `outsideTransaction` mode, inbox), `edge-auth` with `/v1/service-tokens`' route kind `none-internal`, and the generator (step 5). **Blocker (status, not an open question): on 25 Nov 2026 none of these exists.** `Outer-Pale/chassis` and `Outer-Pale/set-piece-project` have no branches, so this spec can be planned but not built or run on Compose until E04 to E07 land (run log D-002).

**Blocker for R19 only: OUT-5 has not accepted 4.5b.** DC §4.5b: "Step 8 builds it only after OUT-5 accepts it." DC §1.3 hands R-16 to OUT-5 "as its starting design", which does not replace that acceptance. OUT-5 is in Backlog (Linear, 25 Nov 2026). The A-2 tie rule (SC S2) is also OUT-5's. R19 is built only after OUT-5 accepts 4.5b, unless Harry waives it (run log D-003).

## 3. Requirements

Each requirement is Given / When / Then, with its source and the test that proves it. Test ids are `E08-<n>`.

### Checks (`chassis-authz`)

**R1 · Subject is always the caller.** Given a request with a verified internal token, when a handler calls `ctx.can(action, resource)`, `ctx.allowed(…)` or `ctx.which(action, type)`, then OpenFGA is asked with `user` = the token's `sub`, `relation` = the action and `object` = the resource, and no API accepts a subject. Source: M0022 Decision bullet 2; C0008 Z-1; DC §4.6 "`can`, `allowed` and `which` always take their subject from the token's `sub`". Test E08-1 (unit, with a recording OpenFGA fake).

**R2 · A refused check is 403 with one audit record per minute.** Given a caller without the relation, when `ctx.can` is called repeatedly for the same actor, action and object inside one minute, then each request gets a 403 Problem, exactly one audit record is written (in its own short transaction, on the first refusal of the window), and later refusals in the window increase a metric. Source: DC §6 Done when "403 plus one audit record per minute"; R-12; C0008 Z-9; M0022 Audit row; SC S1 refused branch. Test E08-2 (integration: N refusals in 60 s → 1 outbox `audit.*` row, metric = N−1).

**R3 · OpenFGA down gives 503.** Given OpenFGA is unreachable or times out, when a handler checks a permission, then the request fails with a 503 Problem and is never allowed. Source: DC §6 Done when; M0022 "A check that cannot be made is refused"; C0008 Z-5. Test E08-3 (on Compose: stop `openfga`, call `sample` → 503).

**R4 · Cross-tenant checks are denied before OpenFGA.** Given a resource whose tenant (from the service's own row) differs from `req.caller.tenant`, when a check is made, then it is denied without calling OpenFGA, even when a matching tuple exists; and the model grants nothing across tenants. Source: DC §6 Done when "a cross-tenant check is denied"; M0022 Tenant row; C0008 Z-3, M-4. Test E08-4 (integration with a planted cross-tenant tuple; plus an `fga model test` cross-tenant question).

**R5 · Consistency after a change.** Given a request that has asked for a grant or revoke, when it makes a later check, then that check uses `HIGHER_CONSISTENCY`; checks on relations declared `sensitive` also use it; every other check uses `MINIMIZE_LATENCY`. Source: DC §3.3 `chassis-authz` row; C0008 "Consistency". Test E08-5 (unit on the request options sent; and end to end on Compose, C0008 "Confirm in the walking skeleton": "A revoke followed by a check on newly added content is denied with `HIGHER_CONSISTENCY`").

**R6 · Memoised per request only.** Given two identical checks in one request, then OpenFGA is called once; across requests, it is called each time. Source: C0008 Z-6. Test E08-6 (unit).

**R6a · Lists use one call.** `ctx.which` uses ListObjects, and a list of checks uses `BatchCheck`, never N single checks. Source: C0008 Z-7. Test E08-6a (unit: `which` for a list makes one OpenFGA call).

**R7 · Checks go through the outbound client.** Given the OpenFGA SDK, when it makes an HTTP call, then the call goes through the chassis outbound client, so S-1's breaker and the bulkhead apply. Source: DC §3.3 `chassis-authz` row. Test E08-7 (unit: breaker open → check fails 503 without a network call).

**R7a · Outbound client behaviour.** The outbound client (undici and cockatiel) retries at most 2 times, only GET, HEAD and PUT or calls carrying an `Idempotency-Key`, only on network errors, 502, 503, 504 or 429 with `Retry-After`, never when the response says `retryable: false`, never once the caller's budget is spent, with full jitter; a per-target token bucket limits retries to 10% of the call rate; a bulkhead allows 32 concurrent calls per target; a breaker is on for every target and counts network errors and 502, 503 and 504, never a 4xx; an open breaker answers with 503 and is reported once, not per call. Source: C0016 16.4 (its Superseded-by block: "two retries with a budget, and the bulkhead" still stand); M0020 "Rules that follow" (breaker on by default; what it counts; "An open breaker answers with 503 and is reported once, not per call"); DC §1.2 Resilience row. Test E08-7a (unit per rule, including: a run of 403s does not open the breaker; a `retryable: false` 503 is not retried; N calls against an open breaker give N 503s and one exception report).

**R7d · Deadline on outbound calls.** The outbound client's connect timeout is 2 s, and its headers and body timeout is the remaining deadline minus 50 ms; the remaining budget travels on the outbound call; with no budget left, the call is not made and the request gets 504. Source: DC §5 row 21 (element "`chassis-http`, outbound client"; DC §6 step 3: "the outbound client follows in step 8"); M0023 "The time left for a request travels with it"; C0016 16.4 and its Superseded-by block ("timeouts, the deadline, a 504 on an exhausted budget" still stand). Test E08-7d (unit: a spent budget gives 504 with no network call; the outbound budget header equals the remaining time).

**R7b · Breaker settings for OpenFGA and `permissions` are stated explicitly.** The breaker settings for the OpenFGA check target and the `permissions` target are written in the chassis config with their values documented, not left to library defaults. Source: M0020 "A call to a platform service that every request needs, such as the permission check, has its breaker settings stated explicitly, because opening it stops everything." Test E08-7b (`config describe` lists both targets' breaker settings). Values: Q-3.

**R7c · Declared relations.** Every relation a service checks is declared in its `defineService` declarations, with its sensitivity; an undeclared relation fails start-up. Source: C0008 Z-2 and "Consistency" ("Each relation declares its sensitivity"). Test E08-7c (start-up with an undeclared relation exits non-zero, listing it).

**R7e · Check latency.** On Compose, p95 of `can()` to OpenFGA is under 10 ms. Source: C0008 "Confirm in the walking skeleton" ("p95 of `can()` to OpenFGA within the cluster is under 10 ms"). Test E08-7e (load script against `sample`, p95 from the check span).

### Writes (`trx.grant`, `ctx.revoke`)

**R8 · Revoke before the transaction; failure fails the request.** Given a route that revokes, when `ctx.revoke(aggregateRef, …)` is called, then the call to `permissions` is made before `db.tx` opens, and if it fails or is refused the request fails. Source: DC §6 Done when "a failed revoke fails the request"; M0022 Revokes row; C0008 W-2. Test E08-8 (on Compose: `permissions` refuses → request fails, no aggregate change committed).

**R9 · Revoke version from the stored row, guarded by `If-Match`.** Given a revoke route, when `If-Match` is missing then 428; when it differs from the row's stored version *n* then 412, and nothing is sent to `permissions` or stored; otherwise the revoke carries *n*+1. Source: DC §6 Done when "a revoke with a forged `If-Match` gets 412 and stores nothing"; DC §4.5 "A revoke's version is never taken from the client". Test E08-9 (integration: forged `If-Match` → 412, `relationship_version` unchanged; missing `If-Match` → 428; in both cases no call reaches `permissions`).

**R10 · A retried revoke is identical.** Given a revoke route (which always requires `Idempotency-Key`), when the request is retried, then the revoke sent carries idempotency key `hash(request key, object, relation, subject)` and the same version; a completed request is replayed by the short idempotency read before any revoke. Source: DC §6 Done when "a retried revoke is identical"; DC §4.5; SC S2 "Revoke retries". Test E08-10 (integration: force the first attempt's transaction to roll back after its revoke, retry with the same key, and compare the two revoke bodies byte for byte; separately, a retry after a completed request is replayed and sends no revoke).

**R11 · Grant and revoke only on the changed aggregate.** `trx.grant` is refused when its object is not the aggregate passed to `trx.change`; a transaction fails at commit if `trx.change` did not touch the aggregate given to `ctx.revoke` (the revoke stands). Source: DC §4.5 "A grant or revoke must be on the aggregate the transaction changes". Test E08-11 (unit).

**R12 · Grant: outbox command always, direct call after commit.** Given `trx.grant` in a transaction, then a `cmd.permissions` command carrying the aggregate's version is always written in that transaction; after commit (`trx.afterCommit`), a direct `POST /v1/grants` is made with a service-context token; the response waits for the direct call up to its own short timeout, so the creator can read at once; if the direct call fails the response is still 2xx and the command applies the grant later as a no-op if already applied. Source: DC §6 Done when "a lost grant call arrives through the outbox"; SC S2 E-5; C0008 W-2, W-7. Test E08-12 (on Compose: the direct call completes before the 201 is sent, and a check straight after is allowed; then block the direct call → still 201, grant visible after the command is consumed).

**R13 · Declaring `authz()` wires the command target and `calls`.** Given `authz()` registered in `defineService`, when declarations are exported, then `permissions` appears in the exported command targets and in `calls`. Source: DC §6 Done when (parenthesis). Test E08-13 (unit on `chassis declarations export`).

**R14 · Lint rules.** (a) A call to an OpenFGA write API in any code outside `permissions` fails lint (DC §6 Done when "a write call outside `permissions` fails lint"; R-8 interim). (b) A role, scope or group check (`.roles`, `.includes('admin')`) in any service's code, `permissions` included, fails lint (M0022 "No role or group checks in service code"; C0008 Z-4). (c) A direct `@openfga/sdk` import outside the chassis packages fails lint (C0008 Z-4). The rule has no exception; how `permissions` calls OpenFGA's write API without a direct import is a plan detail, settled in stage 3. Test E08-14 (one failing lint fixture per rule).

**R15 · The actor on the outbox path.** In a message context on `cmd.<me>`, the chassis sets `authclaims` to `{"via": ce_source}`; events keep the producer's `authclaims`. Source: P-5 (step 8); DC §4.6 actor bullet. Test E08-15 (integration on the consumer).

### `acceptsOnBehalfOf`

**R16 · `onBehalfOf` changes only the envelope's actor.** Given a route declaring `acceptsOnBehalfOf`, when a service-context caller sends `onBehalfOf`, then the envelope's `authid` = the person and `authclaims` = exactly `{"via": "<service>"}`; checks still use the token's `sub`; the field is refused from any other caller or route; and the generator refuses `acceptsOnBehalfOf` in any service but `permissions`. The direct path and the outbox path produce the same envelope. Source: DC §4.6 "The actor on a service's call made for a person" ("Step 8 compares the two"); M0022 Decision bullet 2. Test E08-16 (integration comparing both envelopes; generator fixture).

### `permissions` service

**R17 · Only the owner of a type may write it.** Given a grant or revoke for an object type, when the calling service (identified by its service-context token's `sub`, or by the stamped `ce_source` on the outbox path) does not own that type according to declarations (`declarations.json` names its model module), then it is refused. Source: M0022 Decision bullet 4 ("for its own kinds of thing only"); C0008 W-3; P-9; SC S2 E-4. Test E08-17 (integration: `sample` writes a type it doesn't own → refused), which is C0008 "Confirm in the walking skeleton": "A service that asks the permissions service to write another service's type is refused".

**R18 · Versioned writes: a late grant cannot undo a revoke.** Every grant and revoke carries a version; `permissions` stores the last version per relationship and drops an older write. Source: M0022 Ordering row; C0008 W-7; §5 row 42. Test E08-18.

**R19 · The 4.5b write path and its gate.** `permissions` implements DC §4.5b store-first, converge (steps 1–6), with `tenant_id` and RLS on `relationship_version` and the tenant in the lock key, and passes the gate: (a) a grant and a revoke racing on one relationship, a thousand times; (b) a lock session killed mid-write, in the round 9 interleaving; (c) a crash after the OpenFGA call — none leaving a revoke undone except the stated crash case before repair. Source: DC §6 Done when "the 4.5b gate passes, once R-16 is ruled"; DC §4.5b; R-16. Test E08-19a/b/c. **Blocked: OUT-5 acceptance of 4.5b (§2).**

**R20 · An event for every write.** `permissions` writes `ev.permissions.relationship` for every grant and revoke it applies, only when the upsert changed a row, with the actor. Source: M0022 Audit row; C0008 W-8; DC §4.5b step 2. Test E08-20.

**R21 · `cmd.permissions` handler.** The handler runs in the consumer's `outsideTransaction` mode, in the 4.5b order, with its delivery count and inbox check first. Source: DC §4.5b notes. Test E08-21.

**R21a · A refusal in any message handler is final.** Given a handler in a message context in any service, when `ctx.can` refuses, then the message is dropped with an audit record; it is not parked and not reported as a failure. Source: C0008 W-9 (I16). Test E08-21a (integration: a refused check in `sample`'s handler → no parked row, one audit record, no exception report).

### Tokens and `edge-auth`

**R22 · Service-context tokens.** Given a service in any context, a request included, when it calls a platform service such as `permissions`, then it gets a token from `edge-auth` `/v1/service-tokens` using HTTP Basic (`<service name>`, its own client-secret file written by `scripts/secrets-init`), body `{ audience, tenant }`; `edge-auth` checks the audience against the caller's declared `calls` and the tenant against `deploy/tenants.yaml`; the token has `sub = svc:<name>` and a claim marking it a service, and is cached per target and tenant for its 60 seconds. The person who caused the write is never in the token; it goes in the request bodies and the command payload. Source: R-5; C0022 22.2 (I13) and 22.3 P-7 ("in any context including a request. The token is cached for its 60 seconds"); DC §4.6 "Service-context tokens" and "`/v1/service-tokens` contract". Test E08-22 (undeclared audience refused; unknown tenant refused; a request-context revoke from `sample` carries `sub = svc:sample`; a second call within 60 s makes no second token request).

**R23 · `calls` in `clients.json`.** The generator writes the `calls` part of `edge-auth/clients.json` from declarations. Source: DC §6 step 8 "What". Test E08-23 (generated file matches in CI).

### Model and `fga-init`

**R24 · Base model and module composition.** The base module holds the shared platform types `tenant`, `floor`, `user` and `app`, and lives in Setpiece; each service's module ships with it; the generator writes `fga/fga.mod` listing the base module and every service's module. Source: DC §6 Done when (parenthesis); C0008 M-1, M-2; P-9. Test E08-24 (generator snapshot).

**R25 · `fga-init` is safe to repeat.** `fga-init` finds the store by its fixed name or creates it, never makes a second; writes a model only when the composed model differs from the latest; writes the store id and model id to `./generated/fga.env`; services pin that model id. Source: DC §6 Done when "a second `scripts/up` reuses the OpenFGA store"; DC §4.10 step 2; C0008 M-3. Test E08-25 (on Compose: two `scripts/up` → one store, same model id).

**R26 · Template v5 adds the model.** Template adds `src/authz/model.fga` and `model.test.fga.yaml`, with an `fga model test` cross-tenant denial, run in CI. Source: DC §3.4; C0008 M-4. Test E08-26 (generated `sample` passes `fga model test`).

**R27 · Platform init image carries the `fga` CLI.** Step 8 adds the `fga` CLI and the `fga-init` scripts to the platform init image. Source: DC §4.10 (R9-R1). Test E08-27 (image build in CI).

## 4. Traceability matrix

Every item that DC §5 and §6 give step 8, mapped. Nothing from another step is included.

| Item | What | Requirement(s) |
|---|---|---|
| M0022 | Authorization with OpenFGA | R1–R4, R8, R12, R14, R17, R18, R20 |
| C0008 | Authorization interface and engine | R1–R6, R6a, R7c, R7e, R8–R12, R14, R17, R18, R20, R21, R21a, R24–R26 |
| C0022 22.2 | Service-context tokens | R22 |
| R-5 | Service proves itself with a client-secret file | R22 |
| R-8 | Interim: services hold the key; lint forbids writes | R14 |
| R-12 | One refusal audit record per minute | R2 |
| R-15 | Keycloak user id is the permanent person id; "must be ruled before step 8 stores the first tuple" | ruled 25 Nov (DC §1.3); subject in R1, R18 |
| R-16 | 4.5b write path, to OUT-5 | R19 (blocked: OUT-5 acceptance of 4.5b, §2) |
| P-5 | `authclaims` `{"via": ce_source}` on `cmd.<me>` | R15 |
| P-9 | `declarations.json` names the model module | R17, R24 |
| §5 row 6 | Check, fail closed, direct to OpenFGA | R1, R3, R7 |
| §5 row 7 | Only `permissions` writes; lint interim | R14, R17 |
| §5 row 8 | Revoke before tx; grant after commit with outbox | R8–R12 |
| §5 row 19 | Service-context tokens | R22, R23 |
| §5 row 21 | Deadline travels with the request; 504 when it runs out (outbound half) | R7d |
| §5 row 22 | Retries, budget, bulkhead, breaker (outbound client) | R7, R7a, R7b |
| §6 "What": the outbound client (undici and cockatiel) | sources M0020, C0016 16.4 | R7, R7a, R7b, R7d |
| §5 row 32 | A refused check is audited | R2 |
| §5 row 42 | A late grant cannot undo a revoke | R18, R19 |
| §6 "What": `acceptsOnBehalfOf` | | R16 |
| §6 "What": base model, `fga-init`, template v5 | | R24–R27 |
| §6 "What": `calls` in `clients.json` | | R23 |

K-items: none are given to step 8 (K-1 to K-6 are step 1). M-items (C0008 M-1 to M-5): M-1, M-2 → R24; M-3 → R25; M-4 → R26; M-5 (one store per deployment) → R25.

Excluded by a higher source: C0008's interface text has the chassis add "the caller's tenant and floor" as contextual tuples. The tenant is in R4. The floor is left out of the chassis, because M0021 (which outranks C0008) says "The floor is business logic, a level above the chassis". The `floor` type still sits in Setpiece's base module (R24).

Out of step, and deliberately not here: "a service's own credential cannot write" (step 9, known failing under R-8); onward tokens (R-4, after the skeleton); reconciliation W-5 (proposed, not ruled); `actsFor` (R-2, after the skeleton).

## 5. Open questions

- **Q-3 · Breaker thresholds.** M0020 requires the permission check's breaker settings to be stated explicitly (R7b), but no source gives the values: failure threshold, window, half-open probe and open duration, for OpenFGA and for `permissions`.

- **Q-5 · How `permissions` writes.** R14(a) allows OpenFGA writes only in `permissions`, and R14(c) bans a direct `@openfga/sdk` import outside the chassis with no exception (C0008 Z-4; M0022 "services never import it"). No source says how `permissions` reaches the write API: a `chassis-authz` write entry point that lint allows only in `permissions`, or an exception to Z-4. The testable consequence either way: the lint fixtures in E08-14 fail in every service but `permissions`.

Settled in review: Q-1 and Q-2 are blockers, stated in §2. Q-4: `floor` is in the base module, by C0008 M-1.
