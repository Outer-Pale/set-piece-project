# E01 · Design checkpoint · Scenario walkthroughs

Version 15, 24 Nov 2026. Revised after review rounds 1 to 14. Companion to `design-checkpoint.md`.

Each scenario is traced through the design using only the effective decisions in its section 1.2 and the settled points in its section 4. Where a step could not complete, the finding is named. Finding ids are in `checkpoint-review-log.md`.

The walking skeleton covers S1, S2, S5, S6 and S7. **S3 and S4 trace work that comes after the skeleton** (design section 6). They stay here because their design must still hold.

- S4 needs a second sample service, `sample-peer`, for a hop between two non-platform services.
- Calls to the permissions service are not that kind of hop. C0022 P-7 gives them a service-context token instead.

Header names use the `chassis` prefix that ruling R-1 assumes.

---

## S1 · A person calls a service through the gateway

A client already holds a Keycloak access token. How the browser holds it is out of scope (M0024).

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant K as Kong
  participant E as edge-auth
  participant S as sample (chassis)
  participant F as OpenFGA (direct, M0022)
  C->>K: GET /v1/examples/42, Bearer (Keycloak at+jwt)
  K->>K: pre-function: take Authorization, then strip Authorization, Cookie, x-chassis-* and forwarded-identity headers
  K->>K: rate-limiting
  K->>E: post-function: POST /v1/authorize {authorization, route: GET /v1/examples/{id}, method, path}
  E->>E: jwtVerify against Keycloak JWKS (cached): typ, iss, aud, alg, exp
  E->>E: organisation's tenant_id attribute, checked against deploy/tenants.yaml; refuse the reserved tenant
  E->>E: mint internal token aud=sample, 60 s; correlation id; budget = route timeout (onward tokens after the skeleton)
  E-->>K: 200 + headers
  K->>S: GET /v1/examples/42, Bearer internal, x-chassis-correlation-id, x-chassis-budget-ms
  S->>S: verify internal token (edge-auth JWKS, cached); ctx.kind=request, frozen req.caller
  S->>S: db.tx: set chassis.tenant_id; SELECT under RLS (another tenant's row -> 404)
  S->>F: Check(user, view, sample_example:42) MINIMIZE_LATENCY
  alt allowed
    F-->>S: allowed
    S-->>K: 200 + ETag "version"
  else refused
    F-->>S: denied
    S->>S: own short tx: trx.audit refusal (deduplicated per actor, action, object per minute)
    S-->>K: 403 Problem Details
  end
  K-->>C: response
```

**Completes.** Points found on the way:

- **K-1, proved in step 1.** Kong 3.9's open-source edition has no external-auth plugin. Steps 3 to 5 of this scenario rely on `pre-function` (stripping headers, passing the token in `kong.ctx.shared`), `rate-limiting`, then a `post-function` call to `edge-auth` through `resty.http` (design 4.6). Kong runs from step 1's base file. Its generated routes arrive in build step 5.
- **Finding N-2, settled.** `/v1/authorize` needs no shared secret. It mints nothing unless it receives a valid Keycloak access token addressed to the edge, and services never hold one. Kong never routes outside traffic to it.
- **The refusal audit** records the first refusal in each one-minute window. Later refusals in that window are counted in a metric (R-12). The mechanism is a build detail for step 8.
- The skeleton has no public service routes (design 4.6). `edge-auth` takes the target, timeout and callers from its own `clients.json`, keyed by the route template, never from the request body.

---

## S2 · A service writes data, publishes an event and grants a permission

`POST /v1/examples` creates an example, and its creator becomes its owner.

```mermaid
sequenceDiagram
  autonumber
  participant K as Kong
  participant S as sample
  participant DB as sample DB
  participant P as permissions
  participant F as OpenFGA
  participant D as Debezium (cdc-sample)
  participant KF as Kafka
  participant A as audit / any consumer
  K->>S: POST /v1/examples, Idempotency-Key, internal token
  S->>DB: short read: key (tenant, caller, client, route) already completed? -> replay
  S->>DB: BEGIN; lock_timeout 100 ms; insert key row (a running twin -> 409)
  S->>DB: trx.change(example, new) -> version 1
  S->>DB: trx.publish(exampleCreated, state) -> outbox row, topic ev.sample.example, ce_* from ctx
  S->>DB: trx.grant(owner) -> outbox row, kind command, topic cmd.permissions, version 1
  S->>DB: store 201 response under the key; COMMIT
  S->>P: (trx.afterCommit) POST /v1/grants (service-context token, version 1; no chassis idempotency on permissions routes)
  P->>P: W-3: sample owns type sample_example? (declarations)
  P->>P: lock; on the lock connection: upsert version and op, write ev.permissions.relationship (design 4.5b, proposed for OUT-5)
  P->>F: apply the stored op (ignore duplicate)
  P->>P: lock still held? if not, start again; else commit (inbox row on the outbox path)
  P-->>S: 200
  S-->>K: 201 + ETag "1"
  DB-->>D: WAL: outbox rows
  D->>D: EventRouter: key = aggregateid, topic from the chassis-set column, ce_* as headers; stamp ce_source=sample
  D->>KF: produce as 'connect-producer' (write only on ev., audit., cmd.); records outside sample's namespace already dropped by the filter
  KF->>P: cmd.permissions (version 1), read as svc-permissions
  P->>P: sender check: ce_source=sample is a declared sender; inbox: new; version 1 already applied -> no-op
  KF->>A: ev.sample.example
  A->>A: sender check: topic ev.sample.*, ce_source=sample, ce_type starts sample.
  A->>A: db.tx(message ctx: tenant from ce_tenantid, actor from ce_auth*); parked key? (if so, park, no inbox row); inbox already has it? skip; handle; inbox insert; COMMIT; commit offset
```

**Completes**, after two fixes made while tracing it.

- **Finding E-4 (critical, settled).** A command's sender was identified by its `ce_source` header, which the sending service writes into its own outbox. The permissions service decides whether a grant is allowed by asking whether the sender owns the object type (W-3). A service that bypassed the chassis could write `ce_source=other-service` and grant on another service's types through the outbox fallback. **Settled:** each generated connector stamps `ce_source` itself, using Kafka Connect's `DropHeaders` and `InsertHeader`.
- **Finding E-3 (settled in version 2).** Only `connect-producer`, which every connector uses, can produce, and only on `ev.`, `audit.` and `cmd.`, and the consumer checks that each topic's namespace matches the stamped `ce_source`. An outbox row aimed at another service's topic is dropped with an alert. The actor stays trusted from the producer, as C0025 accepts.
- **Revoke retries (R1 design 4, settled).** A revoke takes its idempotency key from the request's key, and its version from the row's stored version + 1, after `If-Match` has been checked against that version (design 4.5). A retried unshare therefore sends an identical revoke, after the short idempotency read has already replayed a completed request.
- **Finding E-5.** C0008 W-2 says the grant "falls back to a command in the outbox". A transaction cannot know before it commits whether a later call will fail. **Settled:** the command is **always** written in the transaction. The direct call after commit is a latency shortcut so the creator can read at once. W-7's version check makes the second arrival a no-op. The response waits for the direct call, up to its own short timeout. If the call fails the response is still 201, and the creator may see 403 for a moment until the command is applied. That is the documented, safe direction.
- **Finding A-2 (for OUT-5, not chassis-blocking).** A revoke is sent **before** the transaction opens, carrying the version the change will take, *n+1*. If the transaction then fails, for example on a 412, the permissions service has stored *n+1* for that relationship. A later real change at *n+1* that grants is then dropped as "not newer". The effect is less access than the data says, which is the safe direction, and reconciliation (W-5, proposed) repairs it. It needs a tie rule in OUT-5. One candidate: a revoke's version is marked provisional, and a grant at the same version wins.
- Duplicate delivery after a Debezium restart: the inbox absorbs it (N-1), and so does a view's version check (Q-2).

---

## S3 · A scheduled job runs with no request (after the skeleton)

`sample` expires examples older than their retention, once a day, for each tenant, and removes their shares.

```mermaid
sequenceDiagram
  autonumber
  participant J as sample job (defineJob)
  participant DB as sample DB
  participant E as edge-auth
  participant P as permissions
  participant KF as Kafka
  J->>DB: session advisory lock (direct connection); only one instance runs it
  loop each tenant in deployment config (I9 helper)
    J->>J: ctx.kind=job, tenant=T, actor=service sample, new correlation id
    J->>DB: db.tx(ctx): select expired examples (RLS: tenant T only)
    loop each expired example
      J->>E: service-context token for permissions, tenant T (client secret file)
      E->>E: permissions in sample's declared calls? tenant exists? log issue
      E-->>J: token aud=permissions, sub=svc:sample, tenant=T, 60 s, cached
      J->>P: revoke shares, version n+1 (before the transaction)
      J->>DB: db.tx: trx.change -> n+1; trx.publish(exampleExpired) actor = service
    end
  end
  DB-->>KF: via Debezium
```

**Completes,** given rulings R-2, R-3 and R-5. Points found:

- The actor on a job's event is the service, because nobody started it. A job created by a person's request stores that person as its actor (C0021 21.2), and its events carry them.
- **Finding J-1.** With no lock, two instances of `sample` would both run the job. **Settled:** a session advisory lock on a direct connection (design 4.8). This works because there is no transaction pooler (4.3). If a pooler is added, the job keeps its own direct connection.
- A message handler that `actsFor: 'actor'` and is refused drops the message with an audit record (W-9). This is checked in the post-skeleton jobs step.

---

## S4 · A service calls another service while handling a request (after the skeleton)

`sample` declares `calls: ['sample-peer']`. A request to `sample` reads a summary from `sample-peer`.

```mermaid
sequenceDiagram
  autonumber
  participant K as Kong
  participant S as sample
  participant SP as sample-peer
  K->>S: request + internal token (aud=sample) + x-chassis-onward (token aud=sample-peer, act=sample)
  S->>S: chassis strips x-chassis-onward from the handler's view; holds it for this request only
  S->>SP: ctx.http('sample-peer').get(...): Bearer onward token, deadline = remaining - 50 ms, correlation id
  Note over S,SP: breaker closed; bulkhead 32; at most 2 retries for GET within the retry budget
  SP->>SP: verify aud=sample-peer; caller = same person, act = sample; route accepts callers person
  SP-->>S: 200
  S-->>K: 200
```

**Completes.** Points found:

- A call to a service not in `calls` has no token, and the chassis client refuses it before sending. If the client is bypassed, the target refuses it for `aud`.
- `edge-auth` can be stopped during this call and it still succeeds, which is the purpose of C0022 22.1 B.
- **Finding H-1.** Onward tokens live 60 s and the request timeout is at most 18 s (R-7), so a token cannot expire mid-request. If a route ever needs longer than 60 s, it must use `202 Accepted` and a job.
- POST to `sample-peer` is retried only with an `Idempotency-Key`. The client generates the key once per logical call (C0009 R-4).

---

## S5 · A dependency fails while services run

| Failure | What happens | Records | Result |
|---|---|---|---|
| OpenFGA down | `can()` fails with 503 and `retryable: true`. It is reported once per breaker opening. `/readyz` stays green (R-6), so Kong keeps routing requests that need no check | M0022 Z-5, M0020, C0024 E-3 | Fails closed. Correct |
| Kafka down | Writes still commit; the outbox fills. Debezium retries. Consumers pause and resume from their committed offsets. Alerts: consumer lag, then slot lag | M0010, M0029 | No loss. Correct |
| Debezium down | Same, plus the replication slot holds WAL up to `max_slot_wal_keep_size`. The alert from the Collector's slot query fires well before the cap. The heartbeat stops a quiet database's slot from falling behind while Debezium is up | M0010, 4.3 | No loss, provided the cap is not reached. If it is, the slot is invalidated. Recovery: stop the connector, drop the slot, delete its offsets, start it again. The snapshot resends the retained rows in `seq` order, and consumers absorb the duplicates. Pruning is skipped while the slot is unhealthy |
| Postgres down | Every `/readyz` fails. Kong marks every upstream unhealthy and answers 503. Compose does not restart anything, because processes are alive. When Postgres returns, services recover by themselves | M0028 | Correct, if K-2 holds |
| `edge-auth` down | Kong's call fails, and Kong answers 503 for every route. Service-context tokens already issued stay valid until they expire, 60 s at most; then calls to `permissions` fail closed (onward tokens come after the skeleton) | M0012, C0022 | Correct |
| Keycloak down | `edge-auth` keeps verifying with its cached JWKS. Nobody new can sign in | M0014 | Correct |
| A service's handler throws | 500 Problem with no detail. One exception record. Error rate counted | C0024 | Correct |
| A message keeps failing | Parked on its first failure. Reported on the first failure and when retries run out. Later messages for that key queue behind it. Other keys flow | C0011 R8, C0024 R-1 | Correct |

**Finding S-1.** The breaker in front of the permission check (M0020: "has its breaker settings stated explicitly") needs numbers. **Settled for the first build:** it opens after 50% failures over at least 20 calls in 10 s, and stays open for 5 s. These are starting values, to be tuned in step 9.

---

## S6 · The chassis is upgraded across services, and an alert reaches Harry

1. Chassis 0.2.0 is released from the chassis repo, with packages and a template tag.
2. Renovate opens one PR in Setpiece. The pnpm catalog moves every service at once (C0004 V-4). The reusable workflow runs `pnpm check`, tests and the conformance suite for every affected service (Turbo).
3. A template change arrives through `copier update`, run per service folder by a script in the same PR. It produces a three-way merge.
4. Green CI. Harry merges it, because only minors may merge on green automatically. A platform release is cut, and `scripts/deploy` rolls each service.
5. Alert path: the Collector feeds the store, Grafana's alert rules are committed files, and a notification goes to the channel that is still to be chosen (M0029). The outside check probes Kong's public URL.

**Completes, except for one open item.** The notification channel and the outside check are open in M0029. Neither blocks the skeleton, but S6's last step cannot be ticked until Harry picks them.

---

## S7 · From a clean checkout to a running platform

```mermaid
sequenceDiagram
  autonumber
  participant H as Harry
  participant G as platform generator
  participant DC as docker compose
  H->>G: pnpm platform:generate
  G->>G: read contracts/*/declarations.json
  G-->>H: compose.services.yaml, kong.yaml, kafka/init.sh, connect/*.json, fga/fga.mod, pg/init.sql, pg/hba.d/services.conf, keycloak/realm.json, edge-auth/clients.json, platform/index.json
  Note over H: step 9: on a fresh host this is scripts/deploy, which checks out the signed release and then runs scripts/up
  H->>H: scripts/up
  H->>H: scripts/secrets-init (host): every missing secret file written
  H->>DC: base file only: up --wait postgres openfga (pg-init, openfga-migrate run as dependencies); run --rm fga-init (writes generated/fga.env)
  H->>DC: up -d --wait (COMPOSE_FILE = base + services)
  DC->>DC: kafka formatted with SCRAM seeds, healthy; pg-init-services, kafka-init completed
  DC->>DC: keycloak, connect healthy; keycloak-init completed
  DC->>DC: edge-auth starts (stateless: no migrate, no connector)
  loop each service with a database: permissions, sample
    DC->>DC: svc-migrate (table, publication, grant) completed
    DC->>DC: svc-connector (PUT config, wait RUNNING) completed
    DC->>DC: svc starts, healthy
  end
  DC->>DC: kong healthy (upstream checks), otel and lgtm
```

**Completes.** Points found:

- **R1-1 (critical in round 1, settled).** In version 1 the connectors were created before the migrations that make their table and publication. Version 2 orders each service as migrate, then connector, then service, all in the generated Compose file. A plain `up` gets it right.
- **Finding B-1, settled.** `fga-init` writes the store id and model id to `fga.env`, which is a non-secret environment override (M0013) that `permissions` and the services read.
- **R2-D2 (critical in round 2, settled).** Secrets and `fga.env` must exist before Compose creates any container that uses them. `scripts/up` writes them first, on the host, and only then brings up the rest. A bare `docker compose up` on a clean checkout is not supported.
- **Finding B-2.** Secrets on Compose are bind-mounted files. Replacing a file through an editor gives it a new inode, which a running container does not see. **Settled:** live rotation (C0014 X-3) is not offered on Compose. A rotated secret is followed by a container restart, which the deploy script does. This is recorded as a deviation from C0014 X-3.
- Local development uses the same generated file, plus `compose.dev.yaml`. That file mounts the source and runs `node --watch`, which is the same Node and the same type stripping, so nothing extra needs proving.

---

## Summary

| Scenario | Completes? | Fixes made while tracing |
|---|---|---|
| S1 | Yes, given K-1 | N-2 |
| S2 | Yes | E-3, E-4 (critical), E-5, revoke retries; A-2 sent to OUT-5 |
| S3 (after the skeleton) | Yes, given R-2, R-3 and R-5 | J-1 |
| S4 (after the skeleton) | Yes, given R-4 | H-1 |
| S5 | Yes, given K-2 | S-1, slot recovery |
| S6 | Yes, except the alert channel | |
| S7 | Yes | R1-1 (critical), B-1, B-2 |
