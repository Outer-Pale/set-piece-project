# Phase 5: Permissions - Pattern Map

**Mapped:** 2026-12-01
**Files analyzed:** 38 new or modified (files, or file groups with one analog)
**Analogs found:** 33 / 38 (5 have no real analog; see the last section)

Paths prefixed `chassis:` are in `/home/user/chassis` (main `d19ee71`, 0.1.6 plus template v4). Unprefixed paths are in `/home/user/set-piece-project` (branch `claude/out-198-phase-5`). Every analog below was listed by `git ls-files`, so none is a gitignored mirror. Line numbers are from the files as read on 1 Dec 2026. Code excerpts are short; read the analog for the rest.

## File Classification

### Chassis track

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `chassis:packages/chassis-events/src/consumer/outside-tx.ts` (modify: parked-head option, drop `OUTSIDE_NOT_RETRIABLE`) | service | event-driven | itself, plus `consumer/retry.ts`, `consumer/redrive.ts` | exact |
| `chassis:packages/chassis-events/src/consumer/{retry,redrive}.ts` (modify: branch to `runOutside`) | service | event-driven | their own transaction branch | exact |
| `chassis:packages/chassis-events/src/{runtime.ts,consumer/redrive.ts}` (D-25: accept `Db<any>`) | utility | request-response | `chassis:template/.../src/db.ts` `forEvents` cast (what to remove) | exact |
| `chassis:packages/chassis-events/src/consumer/message-context.ts` (P-5 `authclaims` `{via: ce_source}`) | utility | transform | itself | exact |
| `chassis:packages/chassis-core/src/outbound/{client,policy,budget,config,token-source}.ts` | service | request-response | none in repo for the breaker; `chassis-core/src/config/load.ts` for config shape; `chassis-http/src/auth/verify.ts` for 503 Problem shape | partial |
| `chassis:packages/chassis-core/schema/declarations.v1.json` and `src/declarations/schema.ts` (`calls`, relations, model module, `acceptsOnBehalfOf`) | config | transform | itself (`calls` `maxItems: 0`) | exact |
| `chassis:packages/chassis-core/src/define-service.ts` (authz adds `calls`, command target) | config | transform | `events` option handling, lines 24-51, 97-101 | role-match |
| `chassis:packages/chassis-http/src/{http.ts,routes.ts,auth/verify.ts}` (caller-kind hook, `onBehalfOf`, `acceptsOnBehalfOf`) | middleware | request-response | `internalTokenHook` in `auth/verify.ts`; `checkRoutes` in `routes.ts` | exact |
| `chassis:packages/chassis-authz/src/{authz,check,openfga-http,refusal,grant,revoke,write,declarations}.ts` | service | request-response | `chassis-events/src/events.ts` (`events()` returning `{extension, declaration}`) | role-match |
| `chassis:packages/chassis-authz/schemas/permissions.grant.v1/1.json` and body schemas | model | transform | `chassis:template/contracts/{{name}}/schemas/{{name}}.example.created.v1/1.json`; `sample-sink` `recordCommand` | role-match |
| `chassis:packages/chassis-authz/package.json` (deps, `exports`, `files: [dist, schemas]`) | config | n/a | `chassis:packages/chassis-authz/package.json` (current) | exact |
| `chassis:packages/chassis-testing/src/{openfga,fake-openfga}.ts` | utility | request-response | `chassis-testing/src/kafka.ts` (`GenericContainer`) | exact for container; none for fake |
| `chassis:packages/chassis-testing/src/conformance-authz.ts` | test | request-response | `chassis-testing/src/conformance-events.ts` | exact |
| `chassis:packages/chassis-eslint-config/index.js` + 3 rule tests and fixtures | config | n/a | `no-kafka-import.test.mjs`, `index.js`, `test/fixtures/imports-kafka.ts` | exact |
| `chassis:template/services/{{name}}/src/authz/{model.fga,model.test.fga.yaml}` | config | n/a | none | none |
| `chassis:template/services/{{name}}/src/{db.ts,main.ts.jinja,routes/example.ts}` (v5) | controller | CRUD | the v4 files themselves | exact |
| `chassis:template/services/{{name}}/src/events/example.ts.jinja` (add refusal audit, grant target) | model | event-driven | itself (`events({...})`) | exact |
| `chassis:template/services/{{name}}/test/*.jinja` (authz tests) | test | request-response | `test/example.test.ts.jinja`, `test/conformance.test.ts.jinja` | exact |
| `chassis:.github/workflows/template-check.yml` (`fga model test` step) | config | batch | itself | exact |
| `chassis:packages/*/CHANGELOG.md` and `.changeset` (0.1.7) | config | n/a | `chassis:.github/workflows/publish.yml`; release PR `7f48c71` | exact |

### Setpiece track

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `services/edge-auth/src/routes/service-tokens.ts` | controller | request-response | `services/edge-auth/src/routes/authorize.ts` | exact |
| `services/edge-auth/src/service-token.ts` (pure function) | service | request-response | `services/edge-auth/src/authorize.ts`, `src/mint.ts` | exact |
| `services/edge-auth/src/inputs.ts` (`ClientsSchema` gains `calls`; client secrets read) | config | file-I/O | itself, lines 33-53 | exact |
| `services/edge-auth/src/routes/index.ts` (register route) | route | request-response | itself | exact |
| `platform/generate/clients.ts` (`calls` part) | utility | transform | itself | exact |
| `platform/generate/platform-index.ts` (`ownedTypes`, `senders.permissions`) | utility | transform | itself | exact |
| `platform/generate/fga.ts` (`fga/fga.mod`) | utility | transform | `platform/generate/kafka-init.ts` (generated text from declarations) | role-match |
| `platform/generate/{inputs.ts,schema/declarations.v1.json,compose.ts,main.ts}` | config | transform | themselves | exact |
| `platform/generate/test/{fga,platform-index,clients}.test.ts` + golden | test | transform | `platform/generate/test/platform-index.test.ts` | exact |
| `scripts/service-secrets.mjs` + test | utility | file-I/O | `scripts/kafka-secrets.mjs`, `scripts/test/kafka-secrets.test.mjs` | exact |
| `platform/images/init/{Dockerfile,fga-init.sh}` + test | utility | batch | `platform/images/init/{Dockerfile,connector-up.sh}`, `test/connector-up.test.mjs`, `test/stub-connect.mjs` | role-match |
| `services/permissions/**` (from template v5) | controller | CRUD + event-driven | `services/sample-sink/**` (command subscriber), `services/sample/**` (routes) | role-match |
| `services/permissions/src/subscriptions.ts` (outsideTransaction on `cmd.permissions`) | service | event-driven | `services/sample-sink/src/subscriptions.ts` | exact |
| `services/permissions/migrations/0002_*.sql` (`relationship_version`) | migration | CRUD | `services/sample/migrations/0001_init.sql` | role-match |
| `services/sample/**` on template v5 (share, unshare, owner grant, check) | controller | CRUD | `services/sample/src/routes/example.ts` | exact |
| `contracts/permissions/**` + CI diff check | model | file-I/O | `chassis:template/contracts/...` layout | role-match |
| `fga/base.fga`, `fga/fga.mod` | config | n/a | none | none |
| `platform/chain/ci/compose.chain.yaml` (openfga, fga-init) | config | batch | itself | exact |
| `.github/workflows/authz.yml` | config | batch | `.github/workflows/chain.yml` | exact |
| `platform/e2e/authz.test.ts` or `platform/chain/test/authz/*.test.ts` | test | request-response | `platform/e2e/edge-to-sample.test.ts` (process pattern); `platform/chain/test/*.test.ts` | role-match |
| `scripts/authz-check` (host) | utility | batch | `scripts/chain-check`, `scripts/data-check` | exact |

## Pattern Assignments

### Outbound client (`chassis-core/src/outbound/*`)

**Analog:** no breaker exists in either repo. Use RESEARCH Pattern 1 and the code example (cockatiel `SamplingBreaker({ threshold: 0.5, duration: 10_000, minimumRps: 2 })`, `halfOpenAfter: 5000`, `wrap(retry, breaker, bulkhead(32, 0))`). Take the surrounding conventions from these:

**503 Problem shape for "cannot be made"** (`chassis:packages/chassis-http/src/auth/verify.ts` lines 61-63, 76-77). `chassis-core` cannot import `chassis-http`, so throw a plain `UpstreamError` and let `chassis-authz` or `chassis-http` map it:
```typescript
throw new ProblemException(problem("unavailable", 503, { detail: "token keys cannot be fetched" }));
```
**Config with fixed keys and env overrides** (`chassis:packages/chassis-core/src/config/load.ts` lines 44-48, 52-56). `leaves()` walks `properties`, so name `openfga` and `permissions` as fixed properties (RESEARCH Pitfall 9):
```typescript
const envName = (path: string[]): string =>
  path.map((p) => p.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/-/g, "_").toUpperCase()).join("__");
function leaves(schema: TSchema, path: string[] = []) { const props = (schema as { properties?: Record<string, TSchema> }).properties; ... }
```
**Test style for a Docker-free unit test:** local `node:http` server, as RESEARCH proposes for the fake OpenFGA. No existing fake HTTP server in chassis; the closest is `chassis-testing/src/jwks.ts` (`startTestJwks`, a local server helper).

---

### `chassis-events/src/consumer/outside-tx.ts`, `retry.ts`, `redrive.ts` (D-24)

**Analog:** the files themselves. The seam is already there.

**The seam to reuse** (`outside-tx.ts` lines 66-80): `Finish` has `raw(conn)` and `tx(trx)`; `finishDelivery(at)` is the model for a `parkedFinish(head)` that deletes one `chassis_parked` row.
```typescript
export interface Finish { raw(conn: SessionClient): Promise<void>; tx(trx: Trx): Promise<void>; }
```
**What to change** (`outside-tx.ts`):
- Lines 49-50 and 53-63: remove `OUTSIDE_NOT_RETRIABLE` and the rejecting `handle` in `resolveRegistration`.
- Line 85-93 `OutsideRun`: add an optional parked-head field.
- Line 152: this is the `behind` query that always hits for a parked head:
```typescript
} else if ((await conn.query("select 1 from chassis_parked where subscriber = $1 and partition_key = $2 limit 1", lockArgs)).rows.length > 0) {
```
Make it "a parked row exists that is not this record's position" when the head option is set (RESEARCH Pitfall 1).

**Call sites to branch** (copy their structure, replace the `db.tx` body):
- `retry.ts` `attemptHead` lines 169-217: `readHead`, `readHeaders`, `messageContext(envelope)`, `handlers.get(handlerKey(...))`, `handler.problems(head.body)`, then `handler.handle(trx, message); recordHandled; deleteParked`. For a handler with `.outside`, call `runOutside({... finish: parkedFinish(head)})` before opening `db.tx`. A `failed` result goes through the existing `countFailure` (lines 157-166) and exhaustion report (lines 209-215).
- `redrive.ts` `redrive` lines 84-124: same loop, `Step` union lines 75; map `runOutside` kinds onto `handled`, `refused`, `changed`.

**Test pattern** (`chassis:packages/chassis-events/test/outside-tx.test.ts` lines 1-50): real Postgres and Kafka through `startTestPostgres`, `startTestKafka`; `events({...})` with a declared audit type; a `tripwire` `TxExtension` to force a failure at commit; `manualClock` and `makeEnvelope`/`produce` from `test/helpers`. Add the fixture subscriber (fail, retry succeeds, inbox row, parked row gone; redrive in order) here.

---

### `chassis-authz/src/authz.ts` (and `declarations.ts`)

**Analog:** `chassis:packages/chassis-events/src/events.ts`: one factory returning an extension for `createDb` and a declaration for `defineService`.

**Return shape** (lines 162-166, 276-285):
```typescript
export interface Events { readonly extension: TxExtension; readonly declaration: EventsInput; }
export function events(options: EventsOptions): Events { ... }
const declaration: EventsInput = { schemaBase, aggregates, types, commands, audits, subscriptions, commandTargets: Object.keys(options.commandTargets ?? {}), acceptsCommandsFrom: [...] };
```
`authz()` must hand its `permissions` command target and refusal audit type to `events(...)` before it is built (RESEARCH OQ-11), because `commandSchemas` is computed once at line 186.

**Extension attach, how `trx.grant` is added** (lines 188-268): `attach(trx, ctx, state)` returns `{ publish, audit, command }`; `state.resultOf(result)` returns `{ aggregate, id, version, published }` or `undefined` (throw `NotAResultOfThisTransactionError`). `trx.grant` follows `publish`:
```typescript
const entry = state.resultOf(current);
if (entry === undefined) throw new NotAResultOfThisTransactionError();
```
then call the `command` closure. `beforeCommit` (lines 270-273) is the model for "the revoke's aggregate was not touched" (D-14).

**Audit type declaration** (`chassis-events/src/audit-types.ts` lines 10-35): model `RefusalAuditSchema` and `chassisAuditTypes`. The type is built by `auditType(service, action, major)` from `identities.ts`, giving `<svc>.audit.refusal.v1`:
```typescript
export const DISCARD_ACTION = "discard";
export function chassisAuditTypes(service: string): DeclaredAudit[] {
  const { schema } = compilePayloadSchema(DiscardAuditSchema);
  return [{ type: auditType(service, DISCARD_ACTION, 1), major: 1, rev: 1, schema }];
}
```
Pass the refusal type through `EventsOptions.audits` (lines 154-155, 178-183; it must start with `<svc>.audit.`).

**Command target schemas dir** (`events.ts` lines 100-121): `CommandTarget { schemasDir }`, `loadCommandSchemas` reads `<dir>/<type>/<rev>.json` and keeps types whose `parseType(type).target === target`. `chassis-authz` exports `PERMISSIONS_SCHEMAS_DIR` resolved from `import.meta.url`, and adds `schemas` to `files` in its `package.json` (currently `"files": ["dist"]`).

**Refusal audit with its own context** (RESEARCH Pattern 5, Pitfall 2): `db.tx(freshCtx, trx => trx.audit("refusal", 1, payload))`, where `freshCtx` is a new object, not the request. Analog for a fresh context: `messageContext` in `chassis-events/src/consumer/message-context.ts` lines 12-21 builds `{ caller: { tenant }, [MESSAGE_CONTEXT]: {...} }` without the idempotency hooks.

**After-commit direct call** (`chassis:packages/chassis-db/src/tx.ts` lines 107-109, 123): `afterCommit: (f) => { after.push(f); }` and `for (const f of after) await f();` run after commit and are not caught. The direct grant function must catch everything (RESEARCH Pitfall 3).

---

### `chassis-http` caller-kind hook and `onBehalfOf`

**Analog:** `chassis:packages/chassis-http/src/auth/verify.ts` `internalTokenHook` lines 66-86 and its registration in `http.ts` lines 144-155.

**Registration point** (`http.ts` lines 149-155): add a second `onRequest` hook after `verifyToken`, reading `request.routeOptions.config`:
```typescript
app.addHook("onRequest", async (request, reply) => {
  const path = request.url.split("?")[0] ?? "";
  if (HEALTH_PATHS.includes(path) || request.is404) return;
  if ((request.routeOptions.config as { auth?: string } | undefined)?.auth === "none-internal") return;
  await verifyToken(request, reply);
});
```
**Pass `callers` into route config** (`http.ts` line 169): today `config: { timeoutMs: r.timeoutMs ?? DEFAULT_TIMEOUT_MS, auth: r.auth }`; add `callers: r.callers` (and `acceptsOnBehalfOf`).

**Refusal style:** `new ProblemException(problem("forbidden", 403, {...}))` as in `verify.ts` line 30-31 `refused`.

**Start-up refusal** (`routes.ts` `checkRoutes`, lines 65-97): add the `acceptsOnBehalfOf` rule here, in the same `errors.push(\`${id}: ...\`)` style. The `permissions`-only exception is handled the way `PERMISSIONS_SERVICE` is (lines 58-59, 77-79):
```typescript
} else if (r.idempotent === "none" && r.auth !== "none-internal" && service !== PERMISSIONS_SERVICE) {
  errors.push(`${id}: 'none' is only allowed on none-internal routes or in ${PERMISSIONS_SERVICE}`);
}
```
`routeMeta` (lines 100-109) already exports `callers`; extend it with `acceptsOnBehalfOf`.

---

### `chassis-testing/src/openfga.ts` (GenericContainer)

**Analog:** `chassis:packages/chassis-testing/src/kafka.ts` (whole file, 75 lines). Copy: dynamic `import("testcontainers")` inside the function (line 36), `freePort()` (lines 15-24), `GenericContainer(...).withExposedPorts().withEnvironment().withWaitStrategy(...).withStartupTimeout().start()` (lines 38-57), and the returned `{ ..., stop }` object (lines 65-74). For OpenFGA: image `openfga/openfga@sha256:2a1b4ef9...` (RESEARCH), `command: ["run"]`, `OPENFGA_DATASTORE_ENGINE=memory`, `OPENFGA_AUTHN_METHOD=preshared`, `OPENFGA_AUTHN_PRESHARED_KEYS`, wait on `/healthz`. The header comment on "no container runtime: the suites fail, never skipped (C0010 10.8)" applies.

---

### `chassis-testing/src/conformance-authz.ts`

**Analog:** `chassis:packages/chassis-testing/src/conformance-events.ts`, which reads the outbox and checks table shapes. Copy: `import { readOutbox, type OutboxRecord } from "./outbox-assert.js"` and `ConformanceConnection` from `conformance-tenancy.js` (lines 1-3) so a refusal-audit check reads the audit row the same way; declared-data tables written out in the test on purpose (`EXPECTED_EVENT_TABLES`, lines 9-30). Each check needs a passing and a broken fixture (D-32), as in Phase 4 plan 04-16.

---

### `chassis-eslint-config` (three rules)

**Analog:** `chassis:packages/chassis-eslint-config/index.js` and `test/no-kafka-import.test.mjs`.

**Rule shape** (`index.js` lines 6-30): a message constant plus entries in `no-restricted-imports.paths` and `no-restricted-syntax`:
```javascript
const kafkaClient = "only @outer-pale/chassis-events talks to Kafka (M0007, E7-C-12)";
...["@platformatic/kafka", "kafkajs", "node-rdkafka"].map((name) => ({ name, message: kafkaClient })),
{ selector: "NewExpression[callee.name='Pool']", message: `new Pool is a raw database path: ${rawDb}` },
```
Add `@openfga/sdk` to `paths`, and `no-restricted-syntax` selectors for role checks (`.roles`, `.includes('admin')`). The "write entry point only in `permissions`" rule needs a path-scoped override: use a second config object with `files` and `ignores`, or a per-service `eslint.config.js` that the `permissions` service relaxes (the service config analog is `services/sample/eslint.config.js`).

**Test shape** (`no-kafka-import.test.mjs` lines 7-38): `new ESLint({ cwd, overrideConfigFile: true, overrideConfig: config })`, `lint(file)` and `lintSource(code)`, `assert.deepEqual(messages.map((m) => m.ruleId), ["no-restricted-imports"])`, `assert.match(messages[0].message, /chassis-events/)`. Add fixtures beside `test/fixtures/imports-kafka.ts`.

---

### `chassis:template/services/{{name}}/...` (template v5)

**Analog:** the v4 template files.

- `src/db.ts` (lines 1-47): drop `forEvents` (lines 44-47, D-25); `extensions: [ev.extension]` (line 28) becomes `[ev.extension, authz.extension]` (or the merged one from `authz()`).
- `src/main.ts.jinja` (lines 12-32): `defineService({ ..., events: ev.declaration })` gains the authz declaration; `startEvents({ ..., db: forEvents(db), ... })` loses the cast.
- `src/routes/example.ts`: the create handler (lines 100-117) is the owner-grant site:
```typescript
return db().tx(request, async (plain) => {
  const trx = plain as EventsTrx<DB>;
  const created = await trx.create(examples, { name });
  const body = show(created.row as {...});
  await trx.publish(created, exampleCreated.type, body);
  ...
```
Add `await trx.grant(created, { relation: "owner" })` after the publish. The read route (lines 27-40) gets a `can(request, "can_read", ...)` check before the select. `changeExample` (lines 56-72) is the model for share (grant a viewer inside `trx.change`); `deleteExample` (lines 78-92) with its `ifMatch(request)` is the model for unshare with `ctx.revoke` called before `db().tx`. A revoke route needs `idempotent: "required"`.
- `src/events/example.ts.jinja` (lines 14-22): `events({ service, schemaBase, aggregates, types })` gains `audits` (the refusal type) and `commandTargets: { permissions: { schemasDir: PERMISSIONS_SCHEMAS_DIR } }`.
- `src/authz/model.fga`: no analog (see last section). Shape in RESEARCH "A model file" and `extend type tenant`.
- Tests: copy `test/example.test.ts.jinja` and `test/conformance.test.ts.jinja` structure; a stand-in base module under `test/` per RESEARCH Pitfall 10.

---

### `services/edge-auth/src/routes/service-tokens.ts` and `service-token.ts`

**Analog:** `services/edge-auth/src/routes/authorize.ts` plus `src/authorize.ts` (pure function) plus `src/mint.ts`.

**Route declaration** (`routes/authorize.ts` lines 14-41): `none-internal`, `callers: "service"`, `idempotent: "none"`, `timeoutMs: 2000`, `bodyLimit`, `additionalProperties: false`, handler is a thin adapter:
```typescript
export const authorizeRoute = (runtime: Runtime): RouteDeclaration => ({
  method: "POST", path: "/v1/authorize", auth: "none-internal", callers: "service", idempotent: "none", timeoutMs: 2000, bodyLimit: AUTHORIZE_BODY_LIMIT,
  schema: { body: Type.Object({...}, { additionalProperties: false }), response: { 200: Type.Null() } },
  handler: async (request, reply) => { const result = await authorize(..., runtime.deps); if (!result.ok) throw new ProblemException(result.problem); ... }
```
The new route's response is a token body, not headers.

**Token log line** (`routes/authorize.ts` lines 47-60): one line per token with claims, never the token; copy for `event: "token.issued"` with `sub: svc:<name>`.

**Refusal helper and result union** (`authorize.ts` lines 8-15): `refuse(status, code, detail, retryable?)` returning `{ ok: false, status, problem }`. Use the same for unknown service, bad secret (one indistinguishable 401, RESEARCH Pitfall 12), audience not in `calls`, unknown tenant.

**Minting** (`mint.ts` lines 6-47): `mintInternalToken({ service, sub, clientId, tenant, scope }, signer, cfg, nowMs)` checks `Value.Check(InternalTokenClaims, claims)` before signing, 60 s lifetime. Call it with `sub = "svc:<name>"`, `clientId = "svc:<name>"`; "a claim marking it a service" is RESEARCH OQ-2 (the chassis claims schema decides what is allowed).

**Registration** (`routes/index.ts` line 17):
```typescript
export const createRoutes = (runtime: Runtime): RouteDeclaration[] => [authorizeRoute(runtime), jwksRoute(runtime)];
```
Add the new route; note the `routes` export at lines 24-31 with getter stubs that throw, which `declarations export` reads.

**`clients.json` schema** (`inputs.ts` lines 33-53): `ClientsSchema` is `additionalProperties: false` at the top and per route; add `calls: Type.Record(service, Type.Array(Type.String()))` at the top level (RESEARCH Pitfall 7: three schemas change together). `parseClients` (line 80 onward) returns every error at once: keep that style.

---

### `platform/generate/*` changes

**`clients.ts`** (whole file, 14 lines): extend `buildClients(declarations)` to add `calls` per service; keep `emitJson({ schemaVersion: 1, routes, calls })` so output stays deterministic.

**`platform-index.ts`** (lines 14-31): `buildPlatformIndex` currently ends `emitJson({ tenants, senders, ownedTypes: {} })`. Fill `ownedTypes` from model modules; the sender-validation loop (lines 18-27) is the model for refusing a duplicate or foreign type, and for deriving `senders.permissions` from every declaration whose `events.commandTargets` includes `permissions` (RESEARCH Pitfall 14):
```typescript
if (!known.has(s)) { throw new Error(`${d.service.name} accepts commands from "${s}", which is not a declared service (D-23); fix acceptsCommandsFrom`); }
```
Ownership must be an exact lookup with a longest-prefix check for `sample` vs `sample-sink` (RESEARCH Pitfall 6).

**`fga.ts`** (new): copy the shape of `kafka-init.ts` and `connect.ts` (declarations in, text out via `emit.ts`); register it in `main.ts` `generate()` beside the others (the platform-index test at line 38-44 shows `generate()` returns a `Map` of file name to text, and that ordering matters).

**`compose.ts`** line 196: `uses` becomes `depends_on: service_healthy`. Do not add OpenFGA to `uses` (RESEARCH Pitfall 8). New entries: `env_file: generated/fga.env` with `required: false`, client-secret mounts, `permissions` service.

**Golden-file test** (`platform/generate/test/platform-index.test.ts` lines 11-45): `golden(name, out)` with `UPDATE_GOLDEN`, `loadDeclarations(eventsPair())` from `test/events-pair.ts`, and `generate({ tenantsYaml, declarations })`. Copy for `fga.test.ts` and updated `clients.test.ts`.

---

### `scripts/service-secrets.mjs`

**Analog:** `scripts/kafka-secrets.mjs` (lines 1-45). Copy whole structure: alphanumeric `password()` from `randomInt` (lines 10-12), `readDeclarationFiles(root)` loop (line 20), skip-if-exists (line 25) so reruns change nothing, `writeFileSync(path, password(), { mode: 0o444 })`, the `parseArgs` CLI guard (lines 33-44). Differences: one file per service that declares `calls` (and one for `edge-auth` that mounts all); no trailing newline. Test copies `scripts/test/kafka-secrets.test.mjs`.

---

### `platform/images/init/` (`fga` CLI and `fga-init`)

**Analog:** `platform/images/init/Dockerfile` (13 lines) and `connector-up.sh`.

**Dockerfile** (lines 5-12): alpine pinned by digest, `apk add --no-cache bash curl jq`, `COPY --chmod=0555 connector-up.sh /usr/local/bin/`, `USER 65532:65532`. Add the `fga` v0.9.0 tarball with its sha256 (`c09b7e84...`, RESEARCH) verified in a `RUN`, and `COPY fga-init.sh`. `ENTRYPOINT` is currently `connector-up.sh`; the new script needs a second entrypoint via `command:` in Compose.
**Script test:** `platform/images/init/test/connector-up.test.mjs` with `test/stub-connect.mjs`: a stub HTTP server stands in for the real service. Make a `stub-openfga.mjs` the same way for "run twice gives one store".
**Pin file:** `platform/images/init/pin.env` (`IMAGE_INIT`) is bumped by the init-image workflow; `.github/workflows/init-image.yml` builds and signs.

---

### `services/permissions/src/subscriptions.ts` (outsideTransaction handler)

**Analog:** `services/sample-sink/src/subscriptions.ts` (whole file, 39 lines).

**Core pattern** (lines 15-39):
```typescript
const inImage = new URL("../contracts/sample-sink/schemas", import.meta.url).pathname;
const schemas = existsSync(inImage) ? inImage : new URL("../../../contracts/sample-sink/schemas", import.meta.url).pathname;
const TOPIC = "cmd.sample-sink";
const record: OutsideHandler = async ({ commit }) => { await commit(); };
export function subscriptionsFor(platformIndex?: PlatformIndex): EventsSubscription[] {
  return [{ subscriber: "sample-sink.commands", topics: [TOPIC],
    ...(platformIndex === undefined ? {} : { platformIndex }),
    handlers: [{ mode: "outsideTransaction", topic: TOPIC, type: recordCommand.type, schemas, handle: record }] }];
}
```
For `permissions`: `subscriber: "permissions.commands"`, topic `cmd.permissions`, type `permissions.grant.v1`, schemas from `chassis-authz`'s folder. The handler body: ownership check against `platformIndex.ownedTypes[envelope.source]`; refusal calls `commit(connection, { audit })` and returns with no apply (`CommitAudit` is `{ action, major?, payload }`, `outside-tx.ts` lines 9-14); otherwise the D-21 write and apply, then `commit(connection)`.

**Command type declaration** (`sample-sink/src/events/commands.ts` lines 5-21): `recordCommand` object with `type`, `major`, `rev`, `schema`, and `COMMAND_SENDERS` constant read by the generator. Copy for `permissions.grant.v1` and `acceptsCommandsFrom`.

**`main.ts` wiring** (`sample-sink/src/main.ts` lines 20-30): `service.start()` returns `platformIndex`; `startEvents({ service, db: forEvents(db), lifecycle, subscriptions: subscriptionsFor(platformIndex()) })`. After D-25, drop `forEvents`.

---

### `services/permissions` routes (`/v1/grants`, `/v1/revokes`)

**Analog:** `chassis:template/services/{{name}}/src/routes/example.ts` for the declaration style; `services/edge-auth/src/routes/authorize.ts` lines 14-23 for `idempotent: "none"` and `callers: "service"`. Set `auth: "internal"` (not `none-internal`), `callers: "service"`, `idempotent: "none"` (allowed because the service is named `permissions`, `routes.ts` line 59), and the new `acceptsOnBehalfOf: true`. Never add them to `kong.yaml`: the generator's `servedRoutes` (`platform/generate/inputs.ts`) decides which routes reach Kong; check it excludes `callers: "service"`.

**Store write** (D-21): `db().tx(ctx, async (plain) => { const trx = plain as EventsTrx<DB>; ... trx.change(aggregate, id, version, ...) ; await trx.publish(...) })` as `changeExample`. Migration analog for `relationship_version`: `services/sample/migrations/0001_init.sql` (tenant_id leading key, RLS); read it before writing the SQL.

---

### `services/sample` on v5

**Analog:** `services/sample/src/routes/example.ts` (same as the template). Keep local files per 03-20 and 04-23 (`src/events/fixture.ts`, `src/testing/faults.ts`, `migrations/0002_testing_effects.sql`) as the Phase 4 move did; `copier recopy` is the mechanism. `services/sample/test/auth-config.test.ts` is the existing example of a sample-only test.

---

### CI authz job (`platform/chain/ci/compose.chain.yaml`, `.github/workflows/authz.yml`)

**Analog:** `platform/chain/ci/compose.chain.yaml` and `.github/workflows/chain.yml`.

**Compose entry style** (compose.chain.yaml lines 14-38, 66-80): image pinned by digest, `healthcheck`, `mem_limit`, one-shot with `restart: "no"` and `depends_on: { x: { condition: service_completed_successfully } }`, secrets as `{ source, target }`. Add `openfga` (digest from RESEARCH) with `command: ["run"]`, a healthcheck, and a `fga-init` one-shot using the init image (pattern: how `sample-connector` runs the init image).
**Workflow** (`chain.yml` lines 14-60): `permissions: contents: read, packages: read`, action SHAs pinned with version comments, `docker login ghcr.io` with `GITHUB_TOKEN`, `. platform/images/init/pin.env`, `bash platform/chain/ci/secrets-init.sh`, `platform/chain/ci/compose up -d ...`, `docker stats --no-stream` before and after, `if: failure()` logs. Copy it and change names, adding the service-secrets step.
**Process pattern for the authz test** (`platform/e2e/edge-to-sample.test.ts` lines 12-68): `startService(dir, args, env)` spawns `node --import @outer-pale/chassis-core/register src/main.ts`, polls `/readyz` for 30 s, `stop()` sends SIGKILL; `freePort()`; `mintAccessToken`/`startTestJwks` from `@outer-pale/chassis-testing`; neither service's source is imported (ADR 0002). Extend with `permissions` and an OpenFGA URL.
**Secrets stand-in:** `platform/chain/ci/secrets-init.sh` gets the OpenFGA preshared key and service client secrets (file names are Claude's discretion; Phase 1's wins).

---

### `scripts/authz-check` (host)

**Analog:** `scripts/chain-check` and `scripts/data-check` (executable scripts without extension); lint workflows `.github/workflows/data-check-lint.yml` and `edge-check-lint.yml` are the model for a `shellcheck` workflow. Read `scripts/data-check` before writing; I did not open it.

## Shared Patterns

### One `db.tx` per request, context is the request
**Source:** `chassis:template/services/{{name}}/src/routes/example.ts` lines 100-117 and `chassis:packages/chassis-db/src/tx.ts` lines 93-94, 107-124 (`SecondTransactionError`, `afterCommit`).
**Apply to:** `trx.grant`, `ctx.revoke`, refusal audit, `permissions` write path.
A route has one `db.tx(request, ...)`; anything else (audit write, version read for a revoke) needs its own context object. `afterCommit` functions run after commit and their throws escape.

### Problem responses
**Source:** `chassis:packages/chassis-http/src/problem.ts`; use `ProblemException(problem(code, status, { detail, retryable? }))` as in `services/edge-auth/src/authorize.ts` lines 8-15.
**Apply to:** 403 refusal, 503 fail-closed (`retryable: true`), 412/428 on revoke, 403 on foreign type.

### Tenant and actor in the message context
**Source:** `chassis-events/src/consumer/message-context.ts` lines 12-21.
**Apply to:** every outsideTransaction handler and the chassis-side audit writes. `authclaims` becomes `{ via: ce_source }` here for P-5.

### Additive declarations change
**Source:** `chassis:packages/chassis-core/schema/declarations.v1.json` plus Setpiece's vendored `platform/generate/schema/declarations.v1.json` and `platform/generate/inputs.ts` line 38 (`calls: unknown[]`); `services/edge-auth/src/inputs.ts` line 33 `ClientsSchema`.
**Apply to:** `calls`, relations with sensitivity, model module, `acceptsOnBehalfOf`. `schemaVersion` stays 1. All copies change in one plan, golden files regenerated with `UPDATE_GOLDEN=1`.

### Gate proven red on a broken fixture
**Source:** `chassis:packages/chassis-eslint-config/test/*.test.mjs`; `chassis-testing/src/conformance-*.ts`.
**Apply to:** the three lint rules, authz conformance checks, the contract-diff CI check.

### Test-only behaviour off by default
**Source:** `services/sample/src/testing/faults.ts` and `platform/chain/overrides/faults.yaml` (Phase 4 D-29).
**Apply to:** the blocked direct grant used to prove the outbox fallback in the CI authz job.

### Delivery
**Source:** `chassis:.github/workflows/publish.yml` and release PR `7f48c71` (`chore(04): release chassis 0.1.6 (OUT-197) (#49)`); commit titles `<type>(05): ... (OUT-198)`.
**Apply to:** the 0.1.7 release plan and every PR.

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `chassis:packages/chassis-core/src/outbound/policy.ts` and `budget.ts` (breaker, bulkhead, 10% retry budget) | service | request-response | No outbound HTTP client or breaker exists yet. Use RESEARCH Pattern 1 and its verified cockatiel numbers; the retry budget is a hand-written ~30 line token bucket. |
| `chassis-testing/src/fake-openfga.ts` | utility | request-response | No fake HTTP service helper beyond `startTestJwks` (`chassis-testing/src/jwks.ts`, read it for the local-server shape). |
| `chassis:template/.../src/authz/model.fga` and `model.test.fga.yaml`; `fga/base.fga` | config | n/a | No `.fga` file exists in either repo. Use RESEARCH "A model file" and the syntax-transformer example; test-file keys are unverified until the CLI runs in CI. |
| `fga/fga.mod` generator test against the real transformer | test | transform | New devDependency `@openfga/syntax-transformer` (flagged SUS in RESEARCH; `checkpoint:human-verify` before install). |
| The 4.5b lock plans (AUTHZ-05, blocked) | service | CRUD | `db.session` exists (`chassis-db/src/session.ts`, used by `runOutside` line 135) but no `db.tx`-on-a-session seam and no `pg_locks` check. Write only if Harry accepts D-27. |

## Metadata

**Analog search scope:** `/home/user/chassis` (`packages/chassis-{authz,core,db,events,http,testing,eslint-config}`, `template/`, `.github/workflows/`), `/home/user/set-piece-project` (`platform/generate`, `platform/chain`, `platform/e2e`, `platform/images/init`, `services/{edge-auth,sample,sample-sink}`, `scripts/`, `.github/workflows/`).
**Files read in full or in part:** about 30; the listing came from `git ls-files` in both repos, so every analog path is tracked.
**Not opened (read before planning):** `scripts/data-check`, `scripts/chain-check`, `platform/generate/{kafka-init,connect,inputs}.ts`, `chassis-http/src/{idempotency,etag,problem}.ts`, `chassis-db/src/{session,migrate}`, `services/sample/migrations/0001_init.sql`, `platform/chain/ci/secrets-init.sh`.
**Pattern extraction date:** 2026-12-01
