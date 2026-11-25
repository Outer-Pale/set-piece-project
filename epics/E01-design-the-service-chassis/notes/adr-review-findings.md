# E01 · ADR review · findings

18 Nov 2026. Review of the 18 decision records in `docs/chassis/adr/` and the reference review `docs/chassis/adr/reference/0000-…`. No decision was changed. The register that summarises this file is `adr-register.md`.

## Status of these findings

Updated 18 Nov 2026 after Harry's rulings. ~~Struck through~~ means solved in the records. "Proposed in" means a proposed record now covers it, and it stays open until Harry accepts that record. Everything else is open.

The collaboration standard was reviewed against the records on 18 Nov 2026. Those findings (S1 to S22) are in `collaboration-standard-review.md`.

## How the review was done

- **Read:** every record in full, plus 0000.
- **Method:** Decision-Centric Architecture Review. For each decision: the forces the record states, whether the chosen option still wins, what it assumes, what would make it wrong. Then every record checked against the others for contradictions, and a pre-mortem on each decision with high reversal cost.
- **Evidence checks:** code citations opened at the pinned commits; quoted passages searched for at their links; every link requested.
- **Independent review:** a second reviewer read the same files without seeing these findings. Its result is in the last section.

**Limits.** Many records cite versions and release dates from the second half of 2026 (for example Node 26 LTS dates, OTel JS SDK 3.x, pnpm 12, Vitest 5, CNCF status changes). These were not verified: the agent meant to check them against npm and release pages was refused permission, and I can't judge them from memory. The collaboration standard and the research brief are cited throughout by section number but are not in this repo; I found both at `dev/setpiece-design/service designs/patterns/` and did not review them.

## 1. Contradictions between records

Ordered by how much they would hurt the spec.

| # | Records | What disagrees | Severity |
|---|---|---|---|
| X1 | 0008 W-2 and 0012 O-5, against 0008 "Consistency" and Z-5 | Tuple writes go through the outbox and reach OpenFGA only when the relay delivers them (polling every 100 ms to 1 s, with retry and parking). The consistency rule says checks "in the same request after the service has written tuples" use `HIGHER_CONSISTENCY`, but in that request the tuples are not in OpenFGA yet, so the stronger read mode cannot help. Two effects: a user who creates something may be denied access to it until the relay runs; and **a revoke is also delayed, and a revoke that is refused and parked is never applied until someone redrives it**. The record's own skeleton check ("a revoke followed by a check on newly added content is denied") can only pass after the relay has run. Authorization otherwise fails closed (Z-5); this path fails open. | High **Answered 18 Nov: a permissions service is the only writer; ADR 0008 rewritten. Under interrogation in OUT-5.** |
| X2 | ~~0001 runtime contract, against 0014 K-1~~ | ~~0001 says "Non-secret config comes from environment variables". 0014, as revised by Harry, says a mounted ConfigMap file, with environment variables for `OTEL_*` and `NODE_OPTIONS` only. 0001 was amended for egress but not for this.~~ | ~~Medium (easy fix)~~ **Solved: 0001 amended to follow 0014 K-1.** |
| X3 | 0011 Security, against 0011 Commands and 0012 O-5 | Each service "may publish only on `ev.<own-svc>.>`", and each stream covers `ev.<svc>.>`. Commands are published on `cmd.<target-svc>.<command>`. As written, a service has no permission to send a command and no stream captures one. | Medium |
| X4 | 0009 R-2, against R-3 | The idempotency record is stored "inside the handler's transaction". A second request with the same key cannot see an uncommitted row, so "first request still running: 409" cannot be detected that way. And if the handler fails and its transaction rolls back, the stored error response rolls back with it, so "replay the stored response, including errors" cannot hold for errors. | Medium |
| X5 | 0006 I-3, against 0009 9.6 | I-3: the chassis strips every inbound `x-augur-*` header before routing. 9.6: the chassis reads `x-augur-timeout-ms` from the previous hop. | Low to medium |
| X6 | 0005 H-5, against 0019 19.1 | Contract packages are named `@setpiece/<service>-contract`. 19.1 states that GitHub Packages requires the scope to be the owning account, which is `@outer-pale`. A `@setpiece` scope cannot be published there. | Medium |
| X7 | ~~0003 T-7, 0004 4.2, 0008 "Running OpenFGA", 0009 R-2, against 0010 10.3~~ | ~~These still say a schema per service. 0010 decided a database per service.~~ | ~~Low~~ **Solved: 0003, 0004, 0008 and 0009 amended to say database.** |
| X8 | ~~0004 4.2 (amended), against 0019 19.1, and every later record~~ | ~~0004 says `@augur-chassis/<x>` "is published as" `@outer-pale/chassis-<x>`, which reads as the renaming 19.1 rejects. Records 0005 to 0018 still use `@augur-chassis/…` in code samples, lint rules and CLI names, and 0019 19.2 gives the workflow path as `augur-chassis/.github/workflows/service.yml`.~~ | ~~Low (wording), but the spec needs one name~~ **Solved: every record now uses `@outer-pale/chassis-*`, and the workflow path names its owner. The contract-package scope is still open under X6.** |
| X9 | 0016 16.1, against 0012 | `/readyz` fails when NATS is unreachable, which takes the pod out of rotation. The outbox exists so that a service can keep serving requests while the broker is down. | Medium |
| X10 | 0005 5.1, against 0016 16.2 | `requestTimeout` is 30 s by default. Shutdown gives in-flight requests up to 20 s. A long request can be cut during a rolling deploy, against "rolling deploys drop no requests". | Low |
| X11 | 0010 D-1, against D-4 | "Additive-only within an API major" and "a destructive change ships in a later release" only agree if the later release is always the next API major. Not stated. | Low |
| X12 | 0012 12.3, against 0001 runtime contract | The relay holds a Kubernetes `Lease`, so every service pod needs a service account with access to the Kubernetes API. The contract says services depend on the contract, "never on Kubernetes objects". | Low to medium |
| X13 | 0007 conformance checks, against 0012 12.2 and 12.4 | "Every table has `tenant_id` leading its keys and an enabled RLS policy, or is marked global." `augur_outbox` has `tenant_id` but its key is `seq`; `augur_inbox` and `augur_parked` have no `tenant_id`. The relay must read rows of every tenant as `<svc>_app`, which RLS forbids. The chassis's own tables need a stated status. | Medium **Proposed in ADR 0021, 21.4.** |
| X14 | 0009 9.6, against 0016 16.4 | An exhausted deadline returns 503 with `retryable: false`. The outbound client retries on 503 and the rule doesn't say it honours `retryable`. | Low |
| X15 | 0007 log attribute, against 0015 15.1 | 0007: attribute `augur.tenant.id` "on every span and log line". 0015: the log field is `tenant`. | Low |
| X16 | 0004 4.3, against 0015 15.1 | "A missing required dependency or setting stops startup. It never logs a warning and carries on." With no OTLP endpoint, the chassis drops traces and metrics "with a single startup warning". Only a conflict if telemetry counts as required. | Low |

Also: rule ids repeat across records (`W-1` to `W-4` in both 0008 and 0013; `C-1` and `C-2` in both 0004 and 0009). The requirements file avoids this by numbering per record. In 0014, K-6 is listed before K-5.

## 2. Factual slips inside single records

- ~~**0014 X-3:** "the pod restarts through a readiness failure". A readiness failure removes the pod from the Service; only a liveness failure restarts it, as 0016 16.1 itself says.~~ **Solved: X-3 amended.**
- **0019 19.5:** "Flux's CNCF status is to be confirmed." As far as I know Flux has been a CNCF Graduated project since November 2022.
- **0010 D-3 with 0019 19.5:** migrations run as a Helm pre-upgrade hook, and the same chart creates the `Database` and `DatabaseRole` objects. On a first install, hooks run before the chart's own resources exist, so there is no database to migrate. The ordering needs a design.
- **0018 context:** "Every ADR so far has listed checks for the walking skeleton." 0003 lists none, and 0005 has only one inline note.

## 3. Status wording

~~All 18 records are Accepted, but the text still says "proposed": the headings `Decision (proposed): …` in 0005, 0007, 0008, 0011 and 0013, and "**Proposed:** …" lines throughout 0002, 0004, 0005, 0006, 0010, 0012, 0014, 0015, 0016 and 0018. The conversion kept every word, so these remain.~~ **Solved: wording replaced in all 16 records, with an amendment note in each.** 0000 says the records are "in MADR format" and in `chassis-adr/`; both are now out of date. (Still open: 0000 is left as written.)

## 4. Decisions the spec will need that no record makes

| # | Missing decision | Where it shows | Weight |
|---|---|---|---|
| M1 | **The `defineService` declarations.** Records 0008, 0011, 0012, 0015, 0016 and 0018 rely on declared relations, sensitivity, events, subscriptions, retention, egress hosts and dependencies. The removed 0017 was to hold these; 0000 says they "move into `defineService`", but 0004 4.3 shows only `name`, `config`, `uses` and `http`. This is the central object of the spec and has no record. | 0004 4.3; 0000 batch 4 | High **Direction ruled 18 Nov: a service registry with self registration. Proposed in ADR 0020, which also fixes the contents of the declarations.** |
| M2 | **Identity and authorization outside a request.** `ctx.can` always uses `req.caller` (Z-1) and internal tokens live 60 s. Event handlers, the relay, sagas and jobs have no request and no user token. Whose authority they act under, and how `db.tx(ctx)` gets a tenant for system work, is not decided. | 0006, 0008, 0012, 0013 | High **Proposed in ADR 0021.** |
| M3 | **The token service on onward hops.** I-6 says outbound calls get "a refreshed internal token" from the token source, which is part of the edge. That puts `edge-auth` on every service-to-service call, the same coupling used to reject option B. How a service proves it may ask for a token on a user's behalf is not stated. | 0006 6.2, I-6 | High **Proposed in ADR 0022.** |
| M4 | **How the edge verifies the floor.** The internal token carries `floor` "once verified". The source of floor membership at the edge is not named (0000 lists the reference code's cached HTTP lookup as a thing to avoid). | 0006, 0007 | Medium |
| M5 | **Lists with both pagination and permission filtering.** Z-7 says lists use `which()` (ListObjects) or `BatchCheck`; 9.5 says cursor pagination. ListObjects returns an unordered, capped set of ids (1,000 by default, as far as I know), which does not page. | 0008, 0009 | Medium |
| M6 | **Names baked into permanent identifiers.** The header `x-augur-timeout-ms`, the setting `augur.tenant_id`, `/run/secrets/augur/`, problem URIs under `https://augur.dev/…`, the `augur-service` chart and the `augur.tenant.id` attribute all carry "augur", while the repo, org and platform are Setpiece and Outer-Pale. These are costly to rename once services exist. Where `dataschema` and problem `type` URIs resolve is also undecided. | 0007, 0009, 0012, 0014, 0019 | Medium, high once shipped |
| M7 | **A cache.** 0007 prefixes cache keys "through the chassis cache helper". No record chooses a cache or lists the helper in a package. | 0007 | Low |
| M8 | **Routing at the edge.** Envoy sets `x-augur-timeout-ms` "from the route's declared timeout" and applies per-route limits. How service routes and timeouts become Gateway API objects is not stated. | 0006, 0009, 0016 | Medium |
| M9 | **Object storage and backups beyond Postgres.** Backups go "to object storage" and object keys go "through the resources service", but no object store is chosen, and NATS streams and OpenFGA have no backup or restore check. | 0010, 0007 | Medium |
| M10 | **Already recorded as open:** app manifest and run-time app install (0017), egress by hostname (0001), Tilt or Skaffold (0001). | | Known |

Two assumptions worth testing early because several decisions lean on them:

- **Workspace packages under type stripping (0002).** Node refuses `.ts` files under `node_modules`. In Setpiece, a contract package used by another service arrives there through `pnpm deploy`, so contract packages need a build even though "services have no build step".
- **DBOS creating its own tables (0013).** The `dbos` schema is "owned by `<svc>_owner` and used by `<svc>_app`", and `_app` has no DDL. If DBOS creates or migrates its system tables at start, it cannot run as `_app`.

## 5. Per-record findings

Verdicts: **Sound**, **Sound with reservations**, **Questionable** (a stated part does not hold as written), **Underspecified**.

| ADR | Verdict | Forces and whether the choice still wins | Rests on | Would be wrong if |
|---|---|---|---|---|
| 0001 | Sound with reservations | For: least-privilege app install, enforceable egress, native probes. Against: operating cost for one builder, heavier local loop. Harry's ruling; the record argues it honestly. Still wins if apps from others are really coming. | Operators can run k3s; hostname egress gets solved. | Operators can't run Kubernetes, or no third-party apps arrive for a long time. Stale config row (X2). |
| 0002 | Sound with reservations | For: no build step, tested source is what runs. Against: erasable syntax only, tests run through a different TypeScript path. The smoke test covers the second. | Type stripping stays stable; workspace packages work (see above). | A needed library requires decorators or a transform. |
| 0003 | Sound with reservations | For: security boundary around apps, small working sets for agents. Against: distributed-system cost with one operator. Monorepo plus enforced boundaries is a reasonable middle. | T-7 enforcement actually holds; domains are identified well. | Platform services always deploy together (the record's own revisit trigger). Stale "schema" (X7). |
| 0004 | Sound with reservations | For: fixes arrive by version bump; small template. Against: Copier is a second toolchain; strict `defineService`. | `defineService` can express what services need. | Declarations stay unspecified (M1); Copier merges conflict often. |
| 0005 | Sound | Fastify, TypeBox and code-first all follow from 0002's constraints and one schema language. | Fastify validates TypeBox 2020-12 output (flagged in the record). | The built-in validator can't, and the fallback costs performance. `keepAliveTimeout` has no number; H-5 scope (X6). |
| 0006 | Sound with reservations | The token model is the strongest record: per-audience, short-lived, typed, verified at every hop, with the standards quoted. | A small token service is acceptable as a high-value component. | The token service becomes a bottleneck on every hop (M3); async work has no identity (M2). X5. |
| 0007 | Sound with reservations | For: retrofit cost of a tenant id is the highest there is; RLS protects against agent-written queries. Against: a single-valued column everywhere. | Every query goes through `db.tx`. | Chassis tables and system work have no RLS story (X13, M2). Cache helper undefined (M7). |
| 0008 | Questionable in one part | Engine and "no facade" are Harry's ruling and are argued fairly (weaker consistency is stated). The interface is sound. **The tuple-write path contradicts the consistency and fail-closed claims (X1).** | Relay lag is small and tuple writes never park. | A parked revoke leaves access in place. Lists can't page (M5). Z-3 needs the resource's tenant but `can()` isn't given it. |
| 0009 | Sound with reservations | Each convention cites a published standard; the one invention (deadline header) is labelled. | Idempotency-Key draft stays stable. | Idempotency storage as written can't do 409 or error replay (X4). |
| 0010 | Sound with reservations | Database per service removes shared channels and locks by construction; SQL-first migrations. | CloudNativePG stays healthy as a project; the pooler suits every client. | First-install ordering (section 2); migrations need a direct connection for their advisory lock, not the pooler (not stated). X11. |
| 0011 | Sound with reservations | NATS for a retained log and broker-enforced namespaces; parking built in the chassis. The record is frank that parking is its own design. | Consumer-side parking is correct under failure. | During the retry window (up to about 2.5 minutes) a poison message blocks its whole partition, since `MaxAckPending` is 1; only after parking is isolation per key. X3. |
| 0012 | Sound with reservations | One outbox for events, commands and tuples is economical; the fence is specified. Largest custom code in the chassis, as the record says. | The relay is correct; one relay per service. | X12, X13. Tuple delivery through the same relay drives X1. |
| 0013 | Sound | Opt-in, behind a seam, with its unknowns listed and a fallback named. | DBOS works on Node 26, through the pooler, as `_app`. | Any of those three fails (the record already says what happens then). |
| 0014 | Sound with reservations | Typed config, files for secrets, rotation hooks. | Operators turn on secrets encryption (preflight checks). | X2; the readiness slip in X-3. |
| 0015 | Sound | OTLP everywhere, permissive default stack, no baggage. | The experimental loader keeps working on Node 26. | OTel drops the loader before `module.register()` support lands. X15, X16. |
| 0016 | Sound with reservations | Numbers given for every default; one retry layer; budgets. | Defaults are roughly right before load tests. | Readiness on shared dependencies takes every service out at once (X9). X10, X14. |
| 0018 | Sound | Every rule gets a check, and every check a broken fixture. | The conformance suite is kept up as rules are added. | The suite lags the rules; 104 of 223 derived requirements have no check named yet. |
| 0019 | Sound with reservations | Signed, attested, verified at admission; one reusable workflow. | GitHub Packages limits are acceptable (Harry's ruling). | X6, X8; hosted Renovate token type unconfirmed (the record says so). |

## 6. Pre-mortems on the high-reversal-cost decisions

Each imagines the decision has failed a year from now and names the most likely cause.

- **0003 boundaries.** Domains were drawn before any service existed, two "services" always changed together, and the split was paid for without any benefit. Guard: the record's revisit trigger; make it a measured check, not a memory.
- **0004 library and template split.** `defineService` could not express a real need, a service worked around it, and others copied the workaround. Guard: specify the declarations (M1) before the first service.
- **0006 token model.** The token service went down or slowed and every hop failed with it; or a job needed to act for a user after the 60 s token expired and someone added a long-lived exception. Guard: decide M2 and M3 now.
- **0007 tenant id and RLS.** A chassis table or a background path ran outside `db.tx` or as a role that bypasses RLS "just for the relay", and that path became the leak. Guard: decide X13 explicitly and test it in conformance.
- **0008 `can()` and tuple writes.** A revoke sat parked in an outbox while the user kept access, and nobody saw the alert. Guard: X1.
- **0009 conventions.** The idempotency table was implemented differently in two places because the record's rule could not be built as written. Guard: X4.
- **0010 store and isolation.** Connection counts grew with a pool per service per pod through one pooler and one cluster, and the cluster became the shared failure point the database split was meant to avoid. Guard: a connection budget in the spec.
- **0011 delivery semantics.** Parking had a bug under redelivery and handover, and events were applied out of order for a key. Guard: this is where mutation and fault tests (0018) matter most.
- **0012 envelope and schemas.** The envelope carried a name or attribute that later had to change (M6), and history could not be rewritten.

## 7. Evidence checks

**Code citations (pinned commits `ea5817cd` and `ee171cb`, fetched by full hash; checked by an agent, three results re-checked by me).** 23 citations: 11 confirmed, 6 confirmed with wrong line numbers, 5 partly, 1 not found, 0 contradicted. All file-and-line citations are in 0000. What matters:

- The central claims hold: the hook copies the verified caller back into headers (`signed-caller.ts:287`), no token returns no caller instead of 401 (`:282`), the gateway forwards plain headers beside the signed one, the edge verification pins no algorithm, and publish takes a global table lock (`events/src/writes.ts:93`).
- **Five line ranges point past the end of their files** (`apps.ts`, `serve.ts`, `shadow.ts` twice, `floors.ts`). The code is there at other lines; the offsets suggest the numbers came from a concatenated read.
- **Overstated:** "`AUGUR_INSECURE_DEV_CALLERS` turns checking off" (it is ignored in production). "`callService` retries 5xx, POST included" (retries are opt-in; one caller retries a POST without a key). 0009 R-4 repeats this as "this fixes augur's `callService`".
- **Numbers that don't match the pinned commit:** 0004's kit size (34 / 2,041 / 317 is from an earlier commit; pinned is 35 / 2,098 / 322). "About 40 bespoke scripts" (69 `.mjs` files, 20 named `check-*`).
- **Not found:** 0008's `kernel-resources.fga` and its questions file are not in either repo at the pinned commits.
- **Misattributed:** `mfe-sdk/src/sdk3/fetch.ts` is in augur, not augur-kit; `storage/src/postgres.ts:27-54` is the per-app code, the per-service code is at 133-151.

**Links.** 155 distinct links requested: 153 answered. `npmjs.com/package/@asyncapi/specs` returned 403 and the HashiCorp licence post returned 429; both look like blocks on automated requests, not dead links.

**Quoted passages.** A script found 72 quoted passages next to a link. 59 were found at the link (three of those by hand, where table or quote formatting hid them). 4 were parsing mistakes of mine, not quotes of the link. 5 could not be checked by fetching (a PDF, pages built by scripts, one quote with an edited word). 1 link was unreachable. **3 were not at the cited source:** in 0004, "glorified copy and paste", "maintenance nightmare" and "a versioned library" do not appear on the two microservices.io pattern pages they cite, or on the Hodgson post cited beside them.

## 8. Independent review

A second reviewer read the 18 records and 0000 without seeing anything above. It reported the same limits (the standard and brief missing; late-2026 versions unverifiable).

**Where the two reviews agree.** It reached every High and Medium item in section 1 on its own: X1 (and ranked it first), X2, X3, X4, X5, X6, X7, X8, X9, X10, X11, X12, X13, X14, X15 and X16, plus the readiness slip in 0014, the first-install hook ordering, the workspace-package build gap, the DBOS role problem, M1, M2, M3, M4, M5, M7, M8 and M9. Its top three issues are X1, M1 and M2 with M3, the same as mine.

**Where the verdicts differ.** I have moved to its verdict in each case, because it gave a concrete reason I can see in the text.

| ADR | Mine | Reviewer's | Its reason |
|---|---|---|---|
| 0003 | Sound with reservations | Sound | It treats the stale lines as editing, not a flaw in the decision. I keep "with reservations": T-6's hop count is ambiguous ("one hop deep (edge, then service, then at most one more)"). |
| 0011 | Sound with reservations | Broker sound; consumer settings Underspecified | See additions below. Accepted. |
| 0013 | Sound | Sound with reservations | DBOS's own pool sits outside `db.tx`, RLS and the pooler rule. Accepted. |
| 0015 | Sound | Sound with reservations | No alerting path; local and production backends differ. Accepted. |
| 0018 | Sound | Sound with reservations | No in-cluster test layer. Accepted. |

**What it found that I missed, and I confirm from the text:**

- **0008 W-1 and W-4 against 0003 (High).** Apps "may come from others", each service holds its own OpenFGA credential, OpenFGA has "no per-client write scoping", and W-1 is "enforced by the chassis", which runs inside the app's own process. A third-party app could read or write any tuple. This belongs with X1.
- **0001 "MUST use only portable APIs"** is breached by the CRDs later records rely on: CloudNativePG `Database`, `DatabaseRole` and `Pooler` (0010), `BackendTrafficPolicy` (0016), Kyverno policies, `ServiceMonitor` and Flux `HelmRelease` (0019), the Collector CRD (0015).
- **0014 K-6 contradicts itself:** reloadable settings are re-read on file change, but the chart's ConfigMap checksum rolls the pods on any change, so a live reload never happens.
- **0016 `/startupz` against 0010 D-3:** startup passes when the schema version "matches the code's". Migrations run before the rollout, so an old pod that restarts, or a rollback, sees a newer schema and never starts.
- **0008 M-3 against its own skeleton check:** services pin the model id from config, so a new app's model changes every service's config, yet the check says "without touching other services".
- **0019 19.5 `ServiceMonitor` against 0015:** metrics leave by OTLP push and the stack has no Prometheus Operator.
- **0002 2.7 against 0019 19.3:** `.node-version` and the base image are each called the single source of the Node version.
- **0004 V-1 against 0016:** a changed default is a chassis major, and 0016 expects defaults to be tuned under load.
- **0019 19.7:** the 3-day `minimumReleaseAge` also delays the chassis's own packages unless they are excluded.
- **0016 16.2 against 0011:** shutdown naks unfinished messages, and each redelivery counts toward `MaxDeliver` 5, so rolling deploys push healthy messages toward parking.
- **0011 Consumers:** "one consumer per subscribing service and stream" with `MaxAckPending` 1 would serialise the whole stream, not each partition.
- **0014 14.3:** platform secrets use SOPS "with Flux's built-in decryption", but 0019 keeps plain `helm install` as a supported path.
- **0000 against 0004:** 0000 says the Outer-Pale owner was set "on 18 Nov"; 0004's amendment naming Outer-Pale is dated 17 Nov.
- **More missing decisions:** alerting (many rules "raise an alert", nothing evaluates or routes one); the plugin contract behind `uses:` (readiness checks, `rotate` hooks, `ctx` extensions); an aggregate and version API behind 0009 C-1 and 0012 O-3; how generated clients run through `ctx.http`; TLS and who may call a service under default-deny; nothing fails a route that never calls `can()`; audit logging; repo visibility and operator access to images and charts; the platform's total footprint, about fifteen components, never weighed against "operating cost for one builder".

**Its claims I have not checked** (they depend on tool behaviour, not on the records): that a NATS server-side backoff list overrides `AckWait`; that `partition(N, 5)` counts wildcard positions, not tokens; that a reusable workflow in a private repo can't be called from another account; that Copier keeps one answers file per run.

**What I found that it did not:** the names baked into permanent identifiers (M6), the three 0004 quotes that are not at their cited sources, and the code-citation results in section 7 (it had no access to the code).
