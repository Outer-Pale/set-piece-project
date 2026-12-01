# Phase 1: Host and gateway proven - Research

**Researched:** 2026-12-01
**Domain:** Docker Compose platform bring-up on one host; Kong 3.9 OSS DB-less edge (Lua); Debezium/Kafka/Keycloak risk probes; container hardening; bash-driven exit check
**Confidence:** MEDIUM-HIGH (facts read from official source and registries this session; nothing could be run, because there is no Docker daemon here)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

Every requirement in the spec is locked. IDs below are the spec's; its section 2 holds the exact Given/When/Then and the named test for each.

#### Bring-up (A-1 to A-8)
- `scripts/up` on a clean checkout brings every long-running container to `healthy`; a second run recreates nothing and duplicates no database, role, topic, user, ACL, connector or realm object (A-1).
- `scripts/up` uses `compose.base.yaml` only when `compose.services.yaml` and `fga/fga.mod` don't exist, and skips `fga-init` (A-2).
- Order: `scripts/secrets-init`, then `up -d --wait postgres openfga` (base only), then `up -d --wait` naming every service in the committed `platform/services.txt`; never a one-shot container after `--wait` (A-3, A-4).
- `scripts/up` refuses any Docker Compose version other than the one proved (A-5). Memory: `docker stats --no-stream` for every container plus host `free -m` before and after (A-6). Every long-running container has a health check (exec form or `node -e` where there is no shell) and `restart: unless-stopped` (A-7, A-8).

#### Secrets (B-1 to B-6)
- `secrets-init` writes every file in `platform/secrets.base.yaml` (the authority) once and changes none on a second run; creates an empty `generated/fga.env`; `./secrets` is git-ignored (B-1).
- Passwords alphanumeric with no trailing newline; `edge-auth` signing key Ed25519 PKCS#8 PEM; Kong gets a self-signed certificate whose subject says so (B-2, B-3).
- `./secrets` mode 0700, files 0444, each container mounts only its declared files (B-4). Keycloak, OpenFGA and Kong's key read secrets from files (OpenFGA through a rendered config file); a non-root container can read its mounted secrets (B-5). No secret value in any container's env, command, entrypoint or healthcheck (B-6).

#### Postgres (C-1 to C-4)
- One `postgres:18` by digest with `wal_level=logical`, 16 slots and senders, `max_slot_wal_keep_size=10GB` (C-1).
- `pg-init` runs `pg/init.base.sql` every time: Keycloak, OpenFGA and `monitor` databases and roles, passwords from files, `monitor` in `pg_monitor`, `CONNECT` revoked from `PUBLIC` (C-2). Hand-written `pg_hba.conf` allowlist ending `include_dir 'hba.d'`, no `host replication all` (C-3). `openfga` depends on `openfga-migrate`, which depends on `pg-init` (C-4).

#### Kafka and Connect (D-1 to D-4)
- `apache/kafka` 4.4 by digest via `kafka/start.sh`: secrets read at run time, KRaft combined, controller on `127.0.0.1:9093`, SASL_PLAINTEXT 9092, SCRAM-SHA-512, `StandardAuthorizer`, no auto-create; format with `--ignore-formatted` (D-1).
- `kafka-init` as `admin` creates the §4.10 ACL set, the test topic `ev.spike.example` (3 partitions) and the read-only principal `svc-spike`, plus `svc-collector` (D-2). `connect` depends on `kafka-init` completing (D-3, punch list P-1).
- Debezium Connect 3.7 by digest on `data` only, `DirectoryConfigProvider`, worker as `connect`, producer as `connect-producer`, override policy `None`, health check on `GET /connectors` (D-4).

#### Keycloak (E-1, E-2)
- A hand-written realm with the five §4.6 settings, one organisation with a fixed `tenant_id`, one test user whose password `spike-check` sets from a secret file (E-1). Keycloak on `idp` only, per punch list P-6 (E-2).

#### Kong and the stub edge-auth (F-1, F-2, K-1, K-2)
- Kong 3.9.x open source by digest, DB-less from hand-written `kong/kong.yaml`, admin API off, TLS from the mounted certificate, `untrusted_lua=sandbox` with `resty.http`, 443 the only published port (F-1; ruling R-0 option A).
- Stub `edge-auth`: plain Node script on `node:26` by digest (no build), on `services` and `idp`, answers `POST /v1/authorize` with the three `x-chassis-*` headers or a 401 Problem, and records bodies (F-2).
- K-1 (a) to (e): `pre-function` strips `Authorization`, `Cookie`, `x-chassis-*` and forwarded-identity headers and keeps the token; `rate-limiting` limits by the real client address, tested from off-host sources through 443; `post-function` calls the stub with a 2 s timeout (503 on timeout or failure); upstream sees only the stub's values; over-limit requests never reach the stub. **A K-1 failure triggers the stop rule.**
- K-2: active `/readyz` and passive 5xx checks take an unhealthy target out and bring it back.

#### Outbox and Connect (K-3 to K-3d), reading events (K-5, K-5b)
- K-3: a hand-made `spike` database with the §4.2 tables, publication and grants, and a connector rendered from the §4.2 JSON, delivers a row with a plain-string key, plain JSON value, every `ce_*` header, `ce_specversion: 1.0`, `content-type`, and exactly one connector-stamped `ce_source`.
- K-3b: rows naming `ev.other.example` or `connect-configs` are dropped; the next valid row still arrives. K-3c: the heartbeat moves `cdc_spike`'s `confirmed_flush_lsn` on a quiet database. K-3d: after offsets are deleted, the re-snapshot comes out in `seq` order.
- K-5: `@platformatic/kafka` 2.19 on Node 26 reads the record with key and headers as `svc-spike`, and producing is refused. K-5b: `kafka:9093` is unreachable from `services` while 9092 is reachable.

#### Telemetry (I-1 to I-4)
- One OTel Collector (non-root, no capabilities, no host mounts but its config, OTLP and fluent-forward on `127.0.0.1:24224`) feeding one `grafana/otel-lgtm`; a host-metrics Collector on `ops` without host `/proc`, Docker socket, logs or secrets (I-1).
- Other containers log through the `fluentd` driver, async and non-blocking; a container started while the Collector is down still starts and its lines arrive later (I-2). otel-lgtm on a named volume, metrics 35 days, logs and traces 7 days, data survives a recreate (I-3). Grafana on `127.0.0.1` only, anonymous off, admin password from a secret (I-4).

#### Networks and hardening (J-1, K-6 to K-6d)
- Five networks `edge`, `idp`, `services`, `data`, `ops` with §4.12 membership; `idp` and `data` internal; Postgres and Kafka on `services` and `data`; Connect on `data` only (J-1).
- K-6: no container on `services` or `ops` and not on `data` (plus a stand-in and Keycloak) reaches Connect's 8083, probed by name and by IP, with a positive control from `data`. K-6b: Collectors mount no Docker socket, container logs or secrets, and add no capability. K-6c: `cap_drop: [ALL]` with a commented `cap_add` per product; no long-running container holds `NET_RAW`. K-6d: every image pinned by `@sha256:` digest.

#### Tokens (K-4)
- The test user's access token has `typ: at+jwt` and holds the edge client in `aud`, `client_id`, and the organisation's `tenant_id`.

#### The check itself (Q-1, section 2a)
- One command, `scripts/spike-check`, runs every test in order, prints PASS or FAIL per requirement id with raw evidence, and exits non-zero on any failure; its output becomes `exit-evidence.md` in the phase folder.
- Test fixtures beyond `ev.spike.example` and `svc-spike` live in a test-only overlay (`spike/compose.spike.yaml`, `spike/hba-spike.conf`, `spike/connect-spike.json`), never loaded by `scripts/up`. `spike-check` runs A-1 on the base first, then applies the overlay.

#### Stop rule and gate
- If the host can't carry the containers (lack of memory, or `docker stats` with the host's existing load), or K-1 fails, stop and bring it to Harry. If K-1 fails, the option to bring is R-0 option B (Caddy `forward_auth`), not more Lua.
- When `spike-check` passes, record the evidence and stop at G1 for Harry's go or no-go.

#### Harry's answers to the spec's open questions (2026-12-01)
- **Ports (Q4):** if 443 or `127.0.0.1:24224` is taken on the shared host, publish Kong and the fluent-forward receiver on configurable free ports, and record the ports used in the evidence.
- **Cannot carry (Q2):** no automatic memory ceiling. Record `docker stats` and `free -m`; Harry judges it at G1.
- **Second off-host source (Q5):** run K-1 (b) with one off-host source (`HarrySurface`); the two-bucket part is marked **not run** in the evidence and is a recorded gap at G1, never a pass.
- **Hash labels (Q1):** not in Phase 1. Hash labels and `scripts/compose` are built by the first phase that changes a mounted file.

### Claude's Discretion
- How the work splits into plans and tasks, file layout inside `spike/` and `scripts/`, the probe image, and the shell used for `spike-check`, within the rules above.
- Lowering the heartbeat interval in the test copy of the connector (K-3c), if the evidence says so.

### Deferred Ideas (OUT OF SCOPE)
- Out of this phase on purpose (spec §3): punch list P-2 to P-5 and P-8 to P-15; the generator; `keycloak-init`, `deploy/tenants.yaml` and `edge-auth/clients.json`; `fga-init` running; `pg-init-services` and services' `hba.d`; generated Kong routes; the slot alert receiver and alert rules; hash labels and `scripts/compose`; the systemd unit for reboots.
- Open question 3 (systemd unit for `scripts/up` after a reboot: which phase?) is still open and is not for this phase.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PLAT-02 | The host carries the full stack, with memory per container recorded by `docker stats` | Spec A-1 to A-8, I-3, I-4; JVM heap caps, Kong worker count, Docker address-pool and `--wait` semantics (Pitfalls 4, 5, 10, 11); Validation map |
| PLAT-04 | Secrets are files on the host before any container starts; each container reads only its own | Spec B-1 to B-6; Compose ignores `uid/gid/mode` for file secrets (verified); Keycloak has no `_FILE` support, so use a rendered `keycloak.conf` or a wrapper (Pitfall 6); OpenFGA reads `/etc/openfga/config.yaml` for `migrate` too |
| PLAT-05 | No service/ops container reaches Connect REST or Kafka's admin listener; no Collector reaches Docker socket, logs or secrets; every image pinned by digest | Spec J-1, K-5b, K-6 to K-6d, I-1; Collector image is `FROM scratch` (health check problem); netns-sharing probe caveat; pinned digests table below |
| PLAT-06 | Hand-made outbox row reaches Kafka via Debezium with every `ce_*` header and stamped sender; Keycloak token has expected claims; Node 26 reads Kafka as a read-only principal | Spec K-3 to K-3d, K-4, K-5; Debezium syntax verified in 3.x docs; token claim shape is nested (Pitfall 7); `@platformatic/kafka` SASL option shape verified |
| IDN-03 | Kong rate-limits by the real client address and takes an unhealthy upstream out of service | Spec F-1, F-2, K-1, K-2; plugin priorities and XFF behaviour verified in Kong source (Pitfall 1 and 2); health-check defaults are all disabled (Pitfall 9) |
</phase_requirements>

## Summary

All five requirements are one thing: a hand-written `compose.base.yaml` of nine off-the-shelf products on five networks, plus a bash exit check. There is no application code beyond the stub `edge-auth`, an echo upstream, a Node 26 Kafka reader and about 60 lines of Lua. The work is configuration against products whose behaviour only shows on the host, so the risk is in details the spec cannot know. I read the real source of Kong 3.9.5, Keycloak 26.8.2, Kafka 4.4.0, Debezium's docs, OpenFGA, otel-lgtm 0.41.2, the Postgres 18 image and Compose `main`, and found nine places where the spec or design needs a correction or an extra step. The most important are in the Pitfalls section and the table "Corrections the planner must carry" below.

K-1 (the stop-rule item) is likely to pass if two things are done. First, Kong computes `X-Forwarded-For` before any plugin runs and appends the client's forged value regardless of trust, so `pre-function` must overwrite the nginx variable `$upstream_x_forwarded_for`, not clear the header (a header clear has no effect on what is sent). Second, the real client address depends on Docker's NAT path: IPv4 DNAT keeps the source, but a userland proxy (IPv6 or loopback) shows the bridge gateway, so the off-host test must connect by IPv4 literal. Plugin order is confirmed from source: `pre-function` 1000000, `rate-limiting` 910, `post-function` -1000.

**Primary recommendation:** Build in three tiers so most of the phase can be checked without the host. Tier S (static, runs in this cloud session: `docker compose config`, `jq`, `shellcheck`, `openssl`, Node 26 for the stub and `secrets-init`) gates every commit. Tier H (host) is `scripts/spike-check <group>` per wave. The full `scripts/spike-check` from a clean checkout is the phase gate. Do K-1 first on the host (earliest possible stop-rule signal), before the telemetry and Keycloak work.

## Corrections the planner must carry (spec/design vs what I verified)

| # | Spec or design says | Verified fact | Effect on plan |
|---|---|---|---|
| C1 | K-1 (d): forged `X-Forwarded-For` must not reach upstream; implied `pre-function` strips it | Kong's access setup sets `var.upstream_x_forwarded_for = http_x_forwarded_for .. ", " .. realip_remote_addr` whenever a client XFF exists, **before** plugins; nginx sends `proxy_set_header X-Forwarded-For $upstream_x_forwarded_for` [VERIFIED: Kong 3.9.5 `kong/runloop/handler.lua:1342-1346`; `kong/templates/nginx_kong.lua:195`] | `pre-function` must assign `ngx.var.upstream_x_forwarded_for = ngx.var.remote_addr`. Clearing the header does nothing. Test with a forged XFF. |
| C2 | K-4: claims "hold ... `tenant_id`" | The Organization Membership mapper emits `organization: { "<alias>": { "tenant_id": ["<uuid>"] } }` (attributes are lists; keyed by alias) [VERIFIED: `OrganizationMembershipMapper.java` 26.8.2 `resolveValue`, `claims.putAll(o.getAttributes())`, `value.put(o.getAlias(), claims)`; `OrganizationRepresentation.java:36` `Map<String, List<String>> attributes`] | K-4 test asserts `.organization[<alias>].tenant_id[0] == fixed uuid`. Tell Phase 2 `edge-auth` the claim path. |
| C3 | J-1: "Postgres and Kafka are on both `services` and `data`" | §4.12 `idp` row lists Postgres; Keycloak is on `idp` only (E-2), so it can only reach Postgres via `idp` [VERIFIED: design-checkpoint.md:791 "`idp` \| Keycloak, `edge-auth`, `keycloak-init`, Kong (for the sign-in routes), Postgres"] | Postgres joins `idp`, `services` and `data`. Expected-members table in `spike-check net` must include it. |
| C4 | A-8: Collector "exec form with a binary it has" | `otel/opentelemetry-collector-contrib` is `FROM scratch`, `USER 10001`, `ENTRYPOINT ["/otelcol-contrib"]`, no shell, no HTTP client [VERIFIED: opentelemetry-collector-releases `distributions/otelcol-contrib/Dockerfile`] | No built-in way to probe. See Pitfall 3 and Open Question 1. |
| C5 | I-3: "override the bundled Prometheus's start flag" | The image documents `PROMETHEUS_EXTRA_ARGS`, `LOKI_EXTRA_ARGS`, `TEMPO_EXTRA_ARGS` env vars [VERIFIED: docker-otel-lgtm v0.41.2 README "Customize backend configuration"] | Use env, no script override. Anonymous Grafana is **on** by default (`GF_AUTH_ANONYMOUS_ENABLED` default true, role Admin) [VERIFIED: `docker/run-grafana.sh`]. |
| C6 | D-2 lists topics and ACLs | §4.2 erratum: `connect-producer` also needs WRITE and DESCRIBE on `__debezium-heartbeat.cdc.spike` (1 partition), or K-3c fails (the slot never moves) [VERIFIED: design-checkpoint.md:333]. K-3b needs the topic `ev.other.example` to exist to measure end offsets. | Add both to the spike overlay's init (not to the base `kafka-init`). `connect` also needs CREATE (or pre-created compacted topics) for `connect-configs`, `connect-offsets`, `connect-status`. |
| C7 | F-1: `untrusted_lua_sandbox_requires=resty.http` | Sandbox env has no JSON encoder; `require` only works for listed modules; `cjson` is not a global [VERIFIED: `kong/tools/sandbox.lua` and `kong-lua-sandbox.lua`, 3.9.1] | Build the 4-field JSON body by hand with an escaping helper (keeps the spec). Fallback if Harry allows: `untrusted_lua_sandbox_requires=resty.http,cjson.safe`. |
| C8 | B-5: Keycloak "reads secrets from files" | Keycloak has no `*_FILE` env convention. Documented routes are `--config-keystore`, `--config-file`/`keycloak.conf`, and the vault (for realm-level secrets, not the DB password) [CITED: keycloak.org/server/configuration] | Render a `keycloak.conf` (`kind: config`, like OpenFGA's `config.yaml`) with `db-password` and the bootstrap admin password, mount it as a secret; or mount a wrapper entrypoint that reads files at run time. Pick one in the plan; B-6 allows either. |
| C9 | A-3: "never names a one-shot after `--wait`" | Compose's `--wait` waits on every service in the (pruned) project, including dependencies. A service gets the `completed_successfully` condition only if another service in the project depends on it with that condition; otherwise a one-shot that exits 0 makes `up --wait` fail [VERIFIED: docker/compose `main` `pkg/compose/start.go` `getDependencyCondition`; CITED: forums.docker.com thread 147699 and compose issue 10596] | Every one-shot in the base (`pg-init`, `openfga-migrate`, `kafka-init`) must have a dependent with `condition: service_completed_successfully` in the same `up` set. Keep `fga-init` under a profile. Host Compose may differ from `main`: confirm on the host's version. |
| C10 | Spec cites `@platformatic/kafka` 2.19 | 2.20.0 was published 2026-11-25; 2.19.0 was published 2026-11-24 and exists [VERIFIED: `npm view`] | Pin exactly `2.19.0` with a lockfile and `--ignore-scripts`. Package check returned SUS (too-new), see Package Legitimacy Audit. |

## Architectural Responsibility Map

Infrastructure phase: tiers here are network zones from design-checkpoint §4.12, not web tiers.

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| TLS termination, header strip, rate limit, identity call | `edge` (Kong) | `services` (stub edge-auth) | Kong is the only published container (443); it calls the stub on `services` |
| Token issue and claims | `idp` (Keycloak) | `idp` (Postgres) | Keycloak on `idp` only (E-2) so it needs Postgres on `idp` (C3) |
| Outbox capture and publish | `data` (Connect, Kafka, Postgres) | none | Connect REST is unauthenticated, so `data` only (§4.12) |
| Reading events | `services` (Node 26 reader) | `data` (Kafka 9092 via `services`) | Kafka is on `services` and `data`; controller on loopback only |
| Telemetry intake and storage | `ops` (Collectors, otel-lgtm) | host loopback (fluent-forward 24224, Grafana) | Docker daemon pushes logs to loopback; no host file reads |
| Secrets distribution | host filesystem (`./secrets`, 0700/0444) | per-container bind mounts | File-based Compose secrets are bind mounts |
| Bring-up ordering and idempotency | `scripts/up` (host bash) | Compose `depends_on` | Order is in design §4.10 |
| Exit evidence | `scripts/spike-check` (host bash) | probe containers | Probes use `--network container:<x>` |

## Standard Stack

### Core (all pinned by digest per K-6d; re-resolve at pin time)

Index (multi-arch) digests resolved from the registries' own APIs on 2026-12-01. Tag in the first column is what to write beside the digest as a comment.

| Image | Tag | Digest (index) | Notes |
|-------|-----|----------------|-------|
| `kong` | 3.9.5 | `sha256:e9b87ddd0e6087792586e2cbba5ce91eadcbdd3d3673249aa4606f7207408c0d` | Latest 3.9.x, 2026-11-20 [VERIFIED: Docker Hub API] |
| `apache/kafka` | 4.4.0 | `sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f` | Alpine, `bash` present, user `appuser`, `VOLUME /var/lib/kafka/data` [VERIFIED: Dockerfile 4.4.0] |
| `postgres` | 18.7-trixie | `sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328` | VOLUME is `/var/lib/postgresql` in 18 (Pitfall 8) |
| `quay.io/debezium/connect` | 3.7.0.Final | `sha256:b9b983eda59570c526ddffa86ff73e56c53180d2676158ba5a5184cfd1b59a79` | Prefer over 3.7.1 (`sha256:235ccba1…`, built 2026-12-01, hours old). Image bundles Kafka libs 4.3.1 [VERIFIED: container-images `kafka/3.7/Dockerfile`] |
| `quay.io/keycloak/keycloak` | 26.8.2 | `sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3` | 2026-11-19 |
| `openfga/openfga` | v1.23.0 | `sha256:2a1b4ef95f2f27e6d420f11cf14390b4f537e699de8d18b6a07d8b355e11cf02` | Matches design §4.13 "v1.23". Image has built-in `grpc_health_probe` |
| `grafana/otel-lgtm` | 0.41.2 | `sha256:79dbbe04d810bfe93fd0310610a1643ba4ed420e7432143a810e71e9cba2541e` | Has its own HEALTHCHECK and `curl` |
| `otel/opentelemetry-collector-contrib` | 0.166.0 | `sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f` | `FROM scratch`, uid 10001 |
| `node` | 26.13.1 | `sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996` | Stub edge-auth, echo, K-2 targets, Kafka reader, probe |
| `busybox` (optional, probe or Collector health helper) | 1.37.0-musl | `sha256:f6a95d611e0a8780fabdb2aec43e31275b2720dfefa3e41b16835bfc42454478` | Static binary; see Open Question 1 |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@platformatic/kafka` | 2.19.0 exact (engines `>= 22.22.0 \|\| >= 24.6.0`, so Node 26 is allowed) | K-5 reader and refused producer | Committed `spike/k5/package.json` + `package-lock.json`; `npm ci --ignore-scripts` inside a `node:26` container |
| Docker Compose | pin the host's proved version (host reported v5.5.1 on 25 Nov; this cloud session has v5.7.1, so re-read on the host) | Bring-up | A-5 pin is read from the host, never from the cloud |
| bash, openssl, jq, curl | host | `scripts/up`, `secrets-init`, `spike-check` | CLAUDE.md says "nothing to install" for the repo's Node 22 scripts; whether the host has `jq` is **unknown** (Open Question 6) |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Hand-built JSON in Lua | `cjson.safe` in `untrusted_lua_sandbox_requires` | Less code, but changes locked F-1 text; needs Harry's yes |
| Rendered `keycloak.conf` for secrets | Wrapper entrypoint exporting env from files | Wrapper is generic but puts the value in `/proc/1/environ`; the conf file keeps it on a 0444 mount |
| Sidecar probe for the Collector (Open Q1) | Helper binary volume (busybox) | Sidecar is zero-copy but leaves the Collector's own health state "none" |

**Installation:**
```bash
# K-5 reader (run in a node:26 container, or here in the cloud session to make the lockfile)
npm install --save-exact --ignore-scripts @platformatic/kafka@2.19.0
```

**Version verification:** `npm view @platformatic/kafka@2.19.0` returned `version = '2.19.0'`, `dist.integrity = sha512-XhPm9zXLNdhSPqX3+g3h4f1j1Qr1tShLTiJRsUZyDTpWprZcMn60yrF882f3zuTE91XxxyppzqjQrFGnVN+QQw==`, a registry signature and an SLSA provenance attestation, no `postinstall`, repository `github.com/platformatic/kafka`, package created 2025-04-24, about 680k weekly downloads [VERIFIED: npm registry, this session].

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| `@platformatic/kafka` | npm | 7 months (2025-04-24); 2.19.0 is 7 days old | ~680k/wk | github.com/platformatic/kafka | SUS (`too-new`, from the seam's check of the latest publish, 2.20.0 on 2026-11-25) | Flagged. Planner must add a `checkpoint:human-verify` before the first install. Evidence for approving: named in the locked design §4.13, long-lived package, maintainers include Matteo Collina, signed, with provenance |
| `@platformatic/dynamic-buffer` (transitive) | npm | n/a | ~679k/wk | n/a | SUS (`too-new`) | Same checkpoint; install with `--ignore-scripts` and a committed lockfile |
| `@platformatic/wasm-utils` (transitive) | npm | n/a | ~665k/wk | n/a | SUS (`too-new`) | Same |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** `@platformatic/kafka` and two Platformatic transitive dependencies. The other transitive dependencies (`ajv`, `ajv-draft-04`, `avsc`, `debug`, `fastq`, `mnemonist`, `scule`) are long-standing and were not run through the seam [ASSUMED].

Container images are not covered by the package gate. They come from the registries named in the locked design and their digests were read from those registries [VERIFIED: Docker Hub and quay.io APIs, 2026-12-01]. Re-resolve each digest on the host with `docker buildx imagetools inspect <tag>` at pin time and compare.

## Architecture Patterns

### System Architecture Diagram

```
 off-host client (HarrySurface, IPv4 literal)
        | TLS 443 (published; configurable port)
        v
 +------------------ edge/idp/services/ops ------------------+
 |  Kong 3.9.5 (DB-less, listens 8443 inside)                |
 |   access phase, in order:                                 |
 |   pre-function(1000000): save token to kong.ctx.shared,   |
 |      strip headers, overwrite $upstream_x_forwarded_for   |
 |   -> rate-limiting(910, local, limit_by ip) --429--> end  |
 |   -> post-function(-1000): resty.http POST edge-auth 2s   |
 |        |--200--> set Authorization/x-chassis-* --> proxy  |
 |        |--non-200--> return stub status+Problem           |
 |        '--fail/timeout--> 503                             |
 +-----+--------------------------+--------------------------+
       | services                 | services (K-2 upstream, 2 targets, active+passive checks)
       v                          v
  stub edge-auth (node:26)    echo upstream / targets (overlay)

 idp (internal):  Keycloak 26.8.2 --- Postgres (db keycloak)   [token via idp container, K-4]
 services:        OpenFGA <-- openfga-migrate <-- pg-init --> Postgres
 data (internal): Postgres <-- Connect 3.7 --> Kafka 4.4 (SASL 9092; controller 127.0.0.1:9093)
                    ^ slot cdc_spike          |  topics ev.spike.example, heartbeat, ev.other.example
              spike DB (overlay)              '--> K-5 reader (services) as svc-spike: read ok, produce refused
 ops (+ loopback): Collector(otel, services+ops) <-fluentd driver (daemon, 127.0.0.1:24224)- all containers
                   Collector --OTLP--> otel-lgtm (/data volume, Grafana 127.0.0.1:3000)
                   host-metrics Collector (ops only, uid unique)
 host: scripts/secrets-init -> ./secrets (0700/0444) ; scripts/up ; scripts/spike-check -> exit-evidence.md
```

### Recommended Project Structure
```
compose.base.yaml        # hand-written, committed; x-logging anchor; one-shots have restart: "no"
.env.example             # KONG_PUBLISH_PORT, FLUENT_PORT (Harry Q4); real .env git-ignored
platform/secrets.base.yaml  # keep to a flat subset parseable with awk (host has no yq)
platform/services.txt    # long-running names only
pg/init.base.sql  pg/pg_hba.conf  pg/hba.d/.gitkeep
kafka/start.sh  kafka/server.properties.tpl
connect/ (worker start script)  keycloak/realm.json  (+ keycloak.conf template)
kong/kong.yaml           # Lua in YAML literal blocks; K-1/K-2 test routes
edge-auth-stub/server.mjs
otel/collector.yaml  otel/hostmetrics.yaml
scripts/up  scripts/secrets-init  scripts/spike-check
spike/compose.spike.yaml  spike/hba-spike.conf  spike/connect-spike.json
spike/lib.sh  spike/tests/*.sh  spike/k5/{package.json,package-lock.json,consume.mjs,produce.mjs}
.planning/phases/01-.../exit-evidence.md
```

### Pattern 1: Three-tier checks (so the cloud session can gate most commits)
**What:** Tier S needs no daemon. It runs here: `docker compose -f compose.base.yaml config --format json | jq`, `config --images`, `config --services`, `shellcheck`, `bash -n`, `openssl`, `node --check`, the stub and `secrets-init` against a temp dir. Tier H runs on the host. Tier G is the full clean-checkout run.
**When to use:** every task. Confirmed this session: `docker compose config` works with no daemon and no secret files present; `jq`, `shellcheck`, `openssl`, `yq` exist; Node is v26.13.1 [VERIFIED: run in this session].

### Pattern 2: x-logging anchor, ports from `.env`
**Example (pattern, [ASSUMED] untested; option names VERIFIED against the Docker fluentd driver docs):**
```yaml
x-logging: &fluent
  driver: fluentd
  options:
    fluentd-address: "tcp://127.0.0.1:${FLUENT_PORT:-24224}"
    fluentd-async: "true"
    fluentd-buffer-limit: "65536"
    fluentd-sub-second-precision: "true"
    mode: non-blocking
    max-buffer-size: 4m
    tag: "{{.Name}}"
```
`fluentd-address` is the daemon's view of the host, so the Collector must publish `127.0.0.1:${FLUENT_PORT:-24224}:24224` [CITED: docs.docker.com fluentd driver page: "If container cannot connect to the Fluentd daemon, the container stops immediately unless the `fluentd-async` option is used"]. The two Collector-side containers use `driver: local`.

### Pattern 3: Kong K-1 Lua (pattern, [ASSUMED] untested)
```lua
-- pre-function config.access[1]
return function()
  kong.ctx.shared.authorization = kong.request.get_header("authorization")
  for name in pairs(kong.request.get_headers()) do
    local n = string.lower(name)
    if n == "authorization" or n == "cookie" or n == "forwarded"
       or n == "x-forwarded-user" or n == "x-remote-user"
       or string.sub(n, 1, 10) == "x-chassis-" then
      kong.service.request.clear_header(name)
    end
  end
  -- Kong already built X-Forwarded-For from the client's value; overwrite the variable (C1)
  ngx.var.upstream_x_forwarded_for = ngx.var.remote_addr
end

-- post-function config.access[1]
return function()
  local http = require "resty.http"           -- allowed by untrusted_lua_sandbox_requires
  local function js(s)                        -- hand JSON string escape (C7)
    s = tostring(s or "")
    s = string.gsub(s, '[%c"\\]', function(c) return string.format("\\u%04x", string.byte(c)) end)
    return '"' .. s .. '"'
  end
  local c = http.new(); c:set_timeout(2000)
  local res = c:request_uri("http://edge-auth:8080/v1/authorize", {
    method = "POST", headers = { ["Content-Type"] = "application/json" },
    body = '{"authorization":' .. js(kong.ctx.shared.authorization) ..
           ',"route":' .. js("GET /spike/echo") ..
           ',"method":' .. js(kong.request.get_method()) ..
           ',"path":' .. js(kong.request.get_path()) .. '}' })
  if not res then return kong.response.exit(503, { message = "edge-auth unreachable" }) end
  if res.status ~= 200 then
    return kong.response.exit(res.status, res.body, { ["Content-Type"] = res.headers["Content-Type"] })
  end
  kong.service.request.set_header("Authorization", "Bearer " .. res.headers["x-chassis-internal-token"])
  kong.service.request.set_header("x-chassis-correlation-id", res.headers["x-chassis-correlation-id"])
  kong.service.request.set_header("x-chassis-budget-ms", res.headers["x-chassis-budget-ms"])
end
```
Facts behind it: sandbox env exposes `kong`, `ngx`, base Lua (`string`, `table`, `pcall`, `tostring`, `tonumber`, `os.time`) and a guarded `require` [VERIFIED: `kong/tools/sandbox.lua` and `kong-lua-sandbox.lua` 3.9.1]; Kong patches `ngx.socket.tcp().connect` so hostnames such as `edge-auth` resolve through Kong's own DNS client [VERIFIED: `kong/globalpatches.lua:522-579` 3.9.5]; the first run of a `config.access` string may return a function (0.2.0+ style) [VERIFIED: `pre-function/_handler.lua`]. `kong.request.get_headers()` returns lowercased keys [ASSUMED]. Test the hostile-value case (`Authorization: a"b\c`) and a 3 s stub.

### Pattern 4: `scripts/up` skeleton (pattern, [ASSUMED])
```bash
#!/usr/bin/env bash
set -Eeuo pipefail
PROVED_COMPOSE="$(cat platform/compose.version)"            # written once from the host in Wave 0
have="$(docker compose version --short)"
[ "$have" = "$PROVED_COMPOSE" ] || { echo "compose $have != $PROVED_COMPOSE" >&2; exit 2; }
scripts/secrets-init
files=(-f compose.base.yaml); [ -f compose.services.yaml ] && files+=(-f compose.services.yaml)
docker compose -f compose.base.yaml up -d --wait --wait-timeout 300 postgres openfga
[ -f fga/fga.mod ] && docker compose -f compose.base.yaml run --rm fga-init
mapfile -t svc < platform/services.txt
docker compose "${files[@]}" up -d --wait --wait-timeout 600 "${svc[@]}"
```
`--short` exists in Compose v2+ [ASSUMED for v5.5.1; check on host]. The A-5 test shim only needs `docker compose version --short` to differ.

### Pattern 5: `secrets-init` primitives (pattern, [ASSUMED])
```bash
pw()   { LC_ALL=C tr -dc 'A-Za-z0-9' < <(openssl rand -base64 96) | head -c 40; }   # no trailing newline
put()  { [ -e "secrets/$1" ] || { umask 077; printf '%s' "$2" > "secrets/$1"; chmod 0444 "secrets/$1"; }; }
openssl genpkey -algorithm ed25519 -out secrets/edge_auth_signing_key.pem            # PKCS#8 PEM
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=kong self-signed" \
  -keyout secrets/kong.key -out secrets/kong.crt
install -d -m 0700 secrets generated; : > generated/fga.env
```
`head -c` closing the pipe can raise SIGPIPE under `pipefail`; read from a process substitution or generate a fixed length first. `openssl genpkey` writes mode 0600: `chmod 0444` after (B-4). Compose file secrets are bind mounts, and `uid`, `gid` and `mode` are silently ignored for them [VERIFIED: Docker docs `container-spec.md` "Long syntax" note], so the host file's 0444 is the contract.

### Pattern 6: Keycloak realm, attribute names that are verified
- `at+jwt`: client attribute `"access.token.header.type.rfc9068": "true"` [VERIFIED: `OIDCConfigAttributes.java:83`]; the header type is chosen from the requesting client [VERIFIED: `DefaultTokenManager.java:253-258`].
- Audience: protocol mapper `oidc-audience-mapper`, config `included.client.audience`, `access.token.claim` [VERIFIED: `AudienceProtocolMapper.java`].
- `client_id`: `oidc-hardcoded-claim-mapper` with `claim.name`, `claim.value` (that client's id), `jsonType.label`, `access.token.claim` [VERIFIED: `HardcodedClaim.java`; the mapper being the right tool is ASSUMED, K-4 settles it].
- Organization: provider `oidc-organization-membership-mapper`, config `addOrganizationAttributes`, `addOrganizationId`, `claim.name: organization`, `jsonType.label: JSON`, `multivalued: "true"` [VERIFIED: `OrganizationMembershipMapper.java:59-62`, `resolveValue`]. The built-in `organization` client scope is **optional**, not default, in a fresh realm (`addDefaultClientScope(organizationScope, false)`) [VERIFIED: `OIDCLoginProtocolFactory.java:511-518`], so the realm must list it in the client's `defaultClientScopes` (§4.6 item 2) and the token request should also send `scope=openid organization`.
- Realm JSON has `organizationsEnabled` and `organizations[]` with `name`, `alias`, `attributes` (map of lists), `domains`, `members` [VERIFIED: `RealmRepresentation.java:225-226`, `OrganizationRepresentation.java`]. Whether import creates members and whether a domain is required is [ASSUMED]; test it first (Pitfall 7).
- For K-4 the edge client needs `directAccessGrantsEnabled: true` and `publicClient: true` (no client secret in the committed realm). Spike-only; goes away in Phase 2.

### Anti-Patterns to Avoid
- **Probing the target through its own netns.** `docker run --network container:kafka ... nc kafka 9093` sees loopback and "passes" the closed controller port. K-5b and K-6 probes must come from a different container (K-6's `--network container:<source>` is right, since the *source* is the thing under test).
- **Clearing `X-Forwarded-For` as the fix** (C1).
- **One shared `restart: unless-stopped` on one-shots.** They would re-run forever and flap `--wait`. Use `restart: "no"` for `pg-init`, `openfga-migrate`, `kafka-init`.
- **Putting a secret in a healthcheck, entrypoint or `command`** (B-6 greps `Config.Healthcheck`, `Config.Entrypoint`, `Config.Cmd`, `Config.Env`).
- **Writing raw `docker inspect` output into `exit-evidence.md` unfiltered.** The file is committed (`commit_docs: true`); print `sha256` prefixes and presence, never secret values or raw JWTs.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Random passwords, Ed25519 keys, certs | Custom generators | `openssl rand`, `openssl genpkey -algorithm ed25519`, `openssl req -x509` | Spec B-2/B-3 name these; PKCS#8 is the default for `genpkey` |
| Kafka user credentials | Pre-salted SCRAM hashes | `kafka-storage.sh format --add-scram 'SCRAM-SHA-512=[name="admin",password="..."]'` and `kafka-configs.sh --alter --add-config 'SCRAM-SHA-512=[password=...]'` | Official syntax [VERIFIED: Kafka 4.4.0 `docs/security/authentication-using-sasl.md:292-303`] |
| Secrets inside connector configs | Env substitution | `DirectoryConfigProvider` with `${dir:/run/secrets:<file>}`; set `config.providers.dir.param.allowed.paths=/run/secrets` [VERIFIED: `DirectoryConfigProvider.java:48-50`, "If not set, all paths are allowed"] | Locked D-4 |
| Outbox routing, topic filter, header stamping | Custom SMT | Debezium `EventRouter` + Kafka `Filter`/`TopicNameMatches`, `DropHeaders`, `InsertHeader` | Design §4.2 JSON |
| Health probing of distroless products | Writing a Go probe | OpenFGA's bundled `grpc_health_probe`; Keycloak's bash `/dev/tcp` example; otel-lgtm's own HEALTHCHECK | See Pitfall 3 for the Collector |
| Rate limiting and upstream health | Lua counters | Kong `rate-limiting` (local) and upstream `healthchecks` | K-1/K-2 test the plugins, not custom code |
| JSON body in the sandbox | A parser | A 6-line escape helper (Pattern 3) | Only the four request fields are sent |
| Realm import | A seeding script | Keycloak `--import-realm` with a committed JSON | Phase 2 replaces it with `keycloak-init` |

**Key insight:** this phase proves that off-the-shelf products behave as designed. Any custom code beyond the stub, the Lua and the check script is a sign that a product is being worked around, which is itself a finding for G1.

## Runtime State Inventory

Not a rename or migration phase. Omitted. (Greenfield: nothing exists yet. The only state to manage is this phase's own volumes, which `spike-check` clears with a project-scoped `docker compose down -v`.)

## Common Pitfalls

### Pitfall 1: Forged `X-Forwarded-For` survives (K-1 d)
**What goes wrong:** upstream receives `1.2.3.4, <real ip>`.
**Why:** see C1. Kong builds the variable from the incoming header before plugin access handlers.
**How to avoid:** overwrite `$upstream_x_forwarded_for` in `pre-function`; the echo upstream returns both `X-Forwarded-For` and `X-Real-IP` and the test sends a forged value. `X-Real-IP` is always `$remote_addr` [VERIFIED: `nginx_kong.lua:201`].
**Warning signs:** echo shows a comma in `X-Forwarded-For`.

### Pitfall 2: Rate limit keyed on a Docker gateway address, or on the wrong address
**What goes wrong:** all off-host clients share one bucket (`172.x.0.1`), or the echo shows a bridge IP.
**Why:** the userland proxy replaces the source address; it is used for IPv6-to-IPv4 mapping and host-local traffic, whereas IPv4 DNAT from the LAN keeps the source [CITED: docs.docker.com port-publishing ("Ports on the host's IPv6 addresses will map to the container's IPv4 address ... and `--userland-proxy=true`"); ipspace.net notes; the exact behaviour on `harry-msi-server` is [ASSUMED] until K-1 runs]. `rate-limiting` `limit_by: ip` uses the forwarded IP, which equals the peer address while `trusted_ips` is empty [VERIFIED: `rate-limiting/handler.lua` `get_identifier`; default `trusted_ips` empty is [ASSUMED]].
**How to avoid:** do not set `real_ip_header` or `trusted_ips`; publish IPv4 only (`"0.0.0.0:${KONG_PUBLISH_PORT:-443}:8443"`); run `spike-check k1 --from HarrySurface` against the host's IPv4 literal; record `daemon.json` (`userland-proxy`, `iptables`, `default-address-pools`) in the evidence. A test from the host itself or from a container always shows a bridge address, so it is not evidence.
**Warning signs:** echo `X-Real-IP` is `172.*`.

### Pitfall 3: The Collector has no way to run a health check
**What goes wrong:** A-1 "every long-running container healthy" and A-8 cannot be met for `otel-collector` and `otel-hostmetrics` with the stock image.
**Why:** C4. `health_check` extension serves HTTP 13133, but nothing in the image can call it.
**How to avoid:** choose in the plan (Open Question 1). Options: (a) probe sidecar sharing the Collector's network namespace (`network_mode: service:<collector>`), running `node:26 -e fetch('http://127.0.0.1:13133')`, with its own healthcheck; dependents use the sidecar; (b) mount a static busybox into the Collector via a named volume filled by a one-shot, then exec form `["/probe/busybox","wget","-q","-O","/dev/null","http://127.0.0.1:13133/"]`. (a) is simpler; (b) gives the Collector a real Docker health state. Either way the evidence names it (spec A-8 allows this).
**Warning signs:** `docker inspect --format '{{.State.Health}}'` is `<nil>`.

### Pitfall 4: `docker compose up --wait` fails on a one-shot that exits 0 (C9)
**How to avoid:** every one-shot has a long-running dependent using `service_completed_successfully` in the same invocation; `up -d --wait postgres openfga` pulls in `pg-init` and `openfga-migrate`, which are depended on by `openfga-migrate` and `openfga`. `kafka-init` is depended on by `connect`. `keycloak` must depend on `pg-init`. Never make `postgres` depend on `pg-init` (cycle).
**Second-run behaviour:** whether Compose re-runs an exited one-shot on the second `up` (needed for C-2 "runs every time") is [ASSUMED]; A-1's test compares container ids and should also compare each one-shot's `State.StartedAt`.

### Pitfall 5: Postgres `pg_hba.conf` blocks the image's own init
**What goes wrong:** first start dies during the entrypoint's temporary server.
**Why:** the entrypoint starts a temp server with the same `-c hba_file=...` arguments and runs `psql` over the Unix socket [VERIFIED: `docker-entrypoint.sh:290-306`]. A file with only `host` lines rejects it.
**How to avoid:** put `local all postgres peer` (or `scram-sha-256`; `PGPASSWORD` is exported from `POSTGRES_PASSWORD`) first. Healthcheck `pg_isready -U postgres -d postgres` needs no auth. `include_dir 'hba.d'` is relative to the file's directory (PG 16+, [ASSUMED] for relative resolution; `pg_hba_file_rules` shows the result). Add `spike_cdc` line `host spike spike_cdc samenet scram-sha-256` via `hba.d` and `select pg_reload_conf()`. Also set `-c hba_file=` explicitly in `command`, since the image's generated `pg_hba.conf` otherwise lives in PGDATA.

### Pitfall 6: Keycloak slow first start, no `_FILE`, no curl, hostname
**Facts:** health on management port 9000 `/health/ready` needs `KC_HEALTH_ENABLED=true`; the image has no HTTP client, so the documented check is a bash `/dev/tcp` one-liner: `{ printf 'HEAD /health/ready HTTP/1.0\r\n\r\n' >&0; grep 'HTTP/1.0 200'; } 0<>/dev/tcp/localhost/9000` [CITED: keycloak.org/observability/health]. Use `["CMD","bash","-c", "..."]` form.
**Other points:** stock `start` re-augments on first start (build options such as `db`), so set a long `start_period` (60 to 120 s) [ASSUMED]; set `KC_HOSTNAME` (v2 hostname option) and `KC_HTTP_ENABLED=true` for plain HTTP inside `idp` [ASSUMED]; cap the heap (`JAVA_OPTS_KC_HEAP`) or the JVM sizes to 70% of host RAM and distorts `docker stats` [ASSUMED]. DB password and bootstrap admin password via rendered `keycloak.conf` (C8); `bootstrap-admin-client-secret` is documented as non-CLI (conf or env) [VERIFIED: `BootstrapAdminOptions.java`]. `--import-realm` skips an existing realm [ASSUMED], which is what makes the second `up` a no-op; a recreated container with the DB intact must not duplicate objects (A-1 lists realms, organisations and users via `kcadm.sh`).

### Pitfall 7: Organisation import and claim shape
See C2 and Pattern 6. Plan an early **Keycloak-only mini check** (start Keycloak + Postgres, import the realm, ROPC token, decode) before building the rest around it. If the import cannot create the organisation, member or attribute, fall back to `kcadm.sh` calls run by `spike-check` or a one-shot (this is the design's own fallback, §4.6, "a `kcadm.sh` script in the same container") [ASSUMED]. Setting the test user's password from a secret file: pass it on stdin to `docker exec -i`, or mount the file in the spike overlay (this recreates Keycloak once, before the overlay-time checks).

### Pitfall 8: Postgres 18 volume path
**What goes wrong:** data is lost on recreate, or the container refuses to start, if the volume is mounted at `/var/lib/postgresql/data`.
**Why:** in 18+ `PGDATA=/var/lib/postgresql/18/docker` and `VOLUME /var/lib/postgresql` [VERIFIED: docker-library/postgres `18/trixie/Dockerfile:197-200`].
**How to avoid:** mount the named volume at `/var/lib/postgresql`. Stop signal is SIGINT by image default (`STOPSIGNAL SIGINT`); keep it.

### Pitfall 9: Kong health checks are all off until configured; passive cannot recover a target
**What goes wrong:** K-2 sees no target removed, or a removed target never returns.
**Why:** `interval`, `successes`, `http_failures`, `tcp_failures`, `timeouts` default to 0 = disabled [VERIFIED: `kong/db/schema/entities/upstreams.lua:95-125`]; "Passive health checks can only disable unhealthy Targets, they never re-enable Targets automatically" [CITED: developer.konghq.com health checks]. Health is per node and per worker group, with no cluster sync [CITED: same].
**How to avoid:** in `kong.yaml` set, per upstream: `active.http_path: /readyz`, `active.healthy.interval: 1`, `active.healthy.successes: 2`, `active.unhealthy.interval: 1`, `active.unhealthy.http_failures: 2` (or `http_statuses` including 503), `passive.unhealthy.http_failures: 2`, `passive.unhealthy.http_statuses: [500,502,503]`. K-2 must sleep long enough (about 5 s) for interval and thresholds, and the passive path needs its own sub-test where `/readyz` stays 200 but the target returns 500 on traffic (spec note 12 asks for it). Whether health checks run in DB-less mode is not stated on the page I read; K-2 is the proof [ASSUMED].

### Pitfall 10: Network address pool exhaustion on a shared host
**What goes wrong:** `all predefined address pools have been fully subnetted` when creating five more networks beside 42 other containers' networks.
**Why:** Docker's default pools yield a limited number of user networks (about 31 with stock settings) [ASSUMED; general Docker behaviour].
**How to avoid:** Wave 0 on the host: `docker network ls | wc -l` and read `daemon.json`; if tight, give each network an explicit `ipam.config.subnet` from a documented free range (Harry decides; do not edit `daemon.json` without asking).

### Pitfall 11: Memory is the likeliest G1 "cannot carry" trigger, and JVMs hide it
**Facts:** host had about 7.4 GB free with 42 other containers on 25 Nov. Rough steady-state guess for this stack: Postgres 0.1-0.3 GB, Kafka 0.6-1 GB, Connect 0.6-1 GB, Keycloak 0.7-1 GB, otel-lgtm 1.5-2 GB, Kong 0.2-0.5 GB with many workers, Collectors 0.1-0.2 GB: about 4 to 6 GB [ASSUMED; all measured values come from A-6].
**How to avoid:** cap JVMs deliberately and record the caps in evidence: Kafka `KAFKA_HEAP_OPTS`, Connect `HEAP_OPTS` (the Debezium entrypoint maps it to `KAFKA_HEAP_OPTS` [VERIFIED: `connect-base/3.7/docker-entrypoint.sh`]), Keycloak `JAVA_OPTS_KC_HEAP`, Kong `KONG_NGINX_WORKER_PROCESSES` (default `auto` equals CPU count). Run `docker stats --no-stream` after the stack has been idle a few minutes **and** after K-3 and K-1 load, so G1 sees working numbers. Harry decides at G1 (Q2); no automatic threshold.

### Pitfall 12: Debezium connector corner cases
- **Heartbeat topic and ACL** (C6). `topic = topic.heartbeat.prefix.topic.prefix` = `__debezium-heartbeat.cdc.spike` [VERIFIED: Debezium postgresql.adoc `topic.heartbeat.prefix`].
- **Connect backing stores use the worker's own principal**, so only source-task producers use `connect-producer` (design §4.2). Give `connect` CREATE on its three topics, or pre-create them compacted in the overlay; set their replication factor 1 in the worker.
- **Header value rendering** (K-3 note 4): `ce_time` is `timestamptz` and `ce_aggregateversion` is `bigint`; their header text depends on Connect's header converter and Debezium's temporal mapping. [ASSUMED]: ISO-8601 string with variable fractional digits, and a decimal string. Compare `ce_time` as a parsed instant, `ce_aggregateversion` numerically, and record both renderings in evidence.
- **Console consumer parsing:** `print.headers=true` separates headers with `,` and a JSON header such as `ce_authclaims` can contain commas; prefer an exact-bytes read from the K-5 Node reader (or `--property headers.separator=...`) [ASSUMED] for the header-by-header comparison.
- **K-3d:** with offsets deleted and the slot still present, the connector re-snapshots with `snapshot.mode=initial` and then also streams from the slot's `confirmed_flush_lsn`; extra duplicates are possible. Assert order within the contiguous re-snapshot segment (by offset range after the stop point), not over the whole topic. Offsets can be deleted only on a **stopped** connector (design §4.2 steps 1 to 4).
- **K-3c:** `slot.lsn.flush.mode` exists with `manual`, `connector` (default) and `connector_and_driver` [VERIFIED: postgresql.adoc lines ~4570-4592]. The design already relies on heartbeat plus the `isMine` match for the heartbeat topic; leave the default. Lower `heartbeat.interval.ms` in the test copy only if evidence says so (Discretion).
- **`EventRouter`:** `table.expand.json.payload=true` needs `JsonConverter` and a `jsonb` source column; `table.fields.additional.placement` is `column:header[:alias]` comma list [VERIFIED: debezium.io outbox-event-router docs].
- **Worker config:** Debezium's entrypoint maps `CONNECT_*` env to properties and masks `*_SASL_JAAS_CONFIG` in logs. A JAAS string containing `${dir:/run/secrets:connect}` as an env literal is not a secret value, so B-6 passes, but quoting through the entrypoint is untested [ASSUMED]; the fallback is a mounted start script that renders the properties file and `exec`s `connect-distributed.sh` (same pattern as `kafka/start.sh`).
- **Image tools:** whether `curl` and `bash` exist in the Debezium image for the `GET /connectors` health check is [ASSUMED]; check first (Wave 0 capability probe, below).

### Pitfall 13: Kafka details that bite
- Static quorum: do not pass `--standalone`; `StorageTool` rejects it with static voters [VERIFIED: `StorageTool.scala:149-171`]. Use `controller.quorum.voters=1@127.0.0.1:9093` [ASSUMED name for 4.4].
- `--add-scram` puts the password on the **process command line inside the container** for the format call (not visible in `docker inspect`, B-6 still passes). Alphanumeric passwords only (design). SCRAM seeding only happens at first format; later password changes need `kafka-configs --alter`. A-1's second run must not reformat (cluster id file on the data volume).
- The health check spawns a JVM every interval; use a 20 to 30 s interval with a generous `start_period` so it does not itself drive load.
- K-5 producer refusal: `@platformatic/kafka` producers may default to idempotent mode, which asks for a cluster-level permission first; accept either `TOPIC_AUTHORIZATION_FAILED` or `CLUSTER_AUTHORIZATION_FAILED` as "refused" and record which [ASSUMED]. Give `svc-spike` READ on topic `ev.spike.example` and READ on group prefix `svc-spike`.
- The `@platformatic/kafka` SASL option is `sasl: { mechanism: 'SCRAM-SHA-512', username, password }` where `username` and `password` may be strings or functions [VERIFIED: package `dist/clients/base/options.js` 2.19.0], so read the password from `/run/secrets` in the function. Default deserializers return Buffers; use `stringDeserializers` to print headers [VERIFIED: README].

### Pitfall 14: `--network container:<name>` probes
They need a probe image with a TCP client. `node:26` has Node (use `net.connect` with a 2 s timeout, deterministic) and avoids relying on `nc` flavours [ASSUMED for `nc`]. For `CapBnd`, read `/proc/1/status` via `--pid container:<name>` and test bit 13: `(( (0x$cap >> 13) & 1 ))` for NET_RAW (CAP_NET_RAW = 13 [ASSUMED, standard Linux number]).

## Code Examples

### Kafka format and start (design §4.10, verified option names)
```bash
# kafka/start.sh excerpt (pattern, [ASSUMED] untested)
set -Eeuo pipefail
read_secret() { cat "/run/secrets/$1"; }                   # files have no trailing newline (B-2)
CID_FILE=/var/lib/kafka/data/cluster.id
[ -s "$CID_FILE" ] || /opt/kafka/bin/kafka-storage.sh random-uuid > "$CID_FILE"
/opt/kafka/bin/kafka-storage.sh format --ignore-formatted -t "$(cat "$CID_FILE")" -c /tmp/server.properties \
  --add-scram "SCRAM-SHA-512=[name=\"admin\",password=\"$(read_secret kafka_admin)\"]" \
  --add-scram "SCRAM-SHA-512=[name=\"connect\",password=\"$(read_secret kafka_connect)\"]" \
  --add-scram "SCRAM-SHA-512=[name=\"connect-producer\",password=\"$(read_secret kafka_connect_producer)\"]"
exec /opt/kafka/bin/kafka-server-start.sh /tmp/server.properties
```
`--add-scram` quoting [VERIFIED: Kafka 4.4.0 docs]. `server.properties` is rendered to `/tmp` (tmpfs) from the committed template with `sed`, including `listener.name.sasl_plaintext.scram-sha-512.sasl.jaas.config`.

### spike-check result helper (pattern)
```bash
# spike/lib.sh
declare -a RESULTS=(); FAILS=0
check() {  # check <id> <description> <command...>
  local id=$1 desc=$2; shift 2; local out rc
  out=$("$@" 2>&1); rc=$?
  if [ $rc -eq 0 ]; then printf 'PASS %s %s\n' "$id" "$desc"; else printf 'FAIL %s %s\n' "$id" "$desc"; FAILS=$((FAILS+1)); fi
  printf '%s\n' "$out" | sed 's/^/    | /'
}
not_run() { printf 'NOT-RUN %s %s (%s)\n' "$1" "$2" "$3"; }   # K-1b two-bucket part; never a PASS
```
Use `set -u` and `-o pipefail` but not `-e` in the runner (a failed check must not abort the run); `trap` prints the final tally and exits `FAILS>0`. Run groups in spec order: up-twice, secrets, pg, k3 ..., with the overlay applied after A-1. Tee the whole output to the phase folder's `exit-evidence.md`, with secret values redacted.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `fluentd-async-connect` | `fluentd-async` | renamed in Docker's fluentd driver | Use `fluentd-async` [CITED: Docker docs] |
| OTel receiver `fluentforward` | `fluent_forward` (old name is a deprecated alias that logs a warning) | recent contrib | Use `fluent_forward`; it does not support TLS, and the receiver also opens a UDP heartbeat on the same port [CITED: receiver README] |
| Postgres image VOLUME `/var/lib/postgresql/data` | `/var/lib/postgresql` | PG 18 | Pitfall 8 |
| Keycloak `KEYCLOAK_ADMIN` env | `KC_BOOTSTRAP_ADMIN_*` | 26 | Bootstrap options exist in `BootstrapAdminOptions` [VERIFIED] |
| Kong docs list `sandbox` as deprecated, `strict` default | 3.9.x `kong.conf` default is `untrusted_lua = sandbox`, accepted `off`, `sandbox`, `on` [VERIFIED: 3.9.1 `kong.conf.default:1868-1890`] | newer docs describe a later line | Spec's `sandbox` is correct for 3.9; do not copy settings from current Kong docs |
| Kong Gateway OSS | 3.9 appears to be the last OSS line seen (3.9.5 on 2026-11-20); Enterprise 3.9 sunset ends Jan 2027 [CITED: Kong support policy via search results]; no official "OSS ends" statement found | 2025-2026 | Not a Phase 1 blocker; worth one line for Harry at G1 (support horizon of R-0 option A) |

**Deprecated/outdated:** none that change the locked design.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | The pre/post-function Lua in Pattern 3 works as written (`ngx.var` writable, `kong.request.get_headers()` lowercased) | Pattern 3 | K-1 fails or needs edits; first thing to test on host |
| A2 | IPv4 LAN traffic keeps its source through Docker NAT on this host; `userland-proxy` and firewall settings not hostile | Pitfall 2 | Real address not seen; K-1(b) fails (a gap, not a Kong failure) |
| A3 | `trusted_ips` default empty so `limit_by: ip` equals the TCP peer | Pitfall 2 | Wrong bucket key |
| A4 | Compose on the host re-runs exited one-shots on the second `up` and the host's Compose v5.5.1 behaves like `main` for `--wait` | Pitfall 4 | A-1/A-3 need rework |
| A5 | `docker compose version --short` exists in the host's Compose | Pattern 4 | A-5 check needs another parse |
| A6 | Kong health checks work in DB-less mode with these settings | Pitfall 9 | K-2 fails; fallback unclear (Open Q) |
| A7 | Keycloak `--import-realm` creates the organisation, attributes and members; `client_id` via a hardcoded mapper; hostname and HTTP settings | Pitfalls 6, 7 | Use `kcadm.sh` fallback |
| A8 | Debezium image has `curl`/`bash`; entrypoint passes `${dir:...}` in JAAS unmodified | Pitfall 12 | Use a start script; change health check |
| A9 | Debezium header text for `ce_time`/`ce_aggregateversion`; console consumer header separator behaviour | Pitfall 12 | K-3 comparator needs adjusting |
| A10 | `@platformatic/kafka` producer error codes (topic vs cluster authorization) | Pitfall 13 | K-5 assertion too narrow |
| A11 | Memory estimates and JVM cap env names (`JAVA_OPTS_KC_HEAP`, `KAFKA_HEAP_OPTS`, `KONG_NGINX_WORKER_PROCESSES`) | Pitfall 11 | Misleading stats |
| A12 | Docker default address-pool exhaustion risk | Pitfall 10 | None if pools are fine |
| A13 | OpenFGA playground (port 3000) default and its disable env `OPENFGA_PLAYGROUND_ENABLED` | Open Q | Extra listener (harmless on `services`) |
| A14 | `include_dir` relative resolution; `controller.quorum.voters` property name on 4.4; CAP_NET_RAW = 13 | Pitfalls 5, 13, 14 | Quick fixes |
| A15 | Tempo's `-compactor.compaction.block-retention` flag overrides the bundled config file (`TEMPO_EXTRA_ARGS` itself is verified in `run-tempo.sh`) | Open Q 5 (resolved) | Read-back fails; fallback is a mounted config file; I-3 tests it either way |

## Open Questions (RESOLVED)

All eight were resolved at planning (2026-12-01, plan revision 1). Each line names where the resolution is carried out.

1. **How does the Collector become `healthy` (A-8)?**
   - Known: image is scratch, no client; `health_check` extension (13133) exists.
   - RESOLVED: probe sidecar per Collector (`<name>-health`, `network_mode: service:<name>`, `node -e` health check on 127.0.0.1:13133), named in the evidence; the Collector itself shows no Docker health state, which the evidence prints. Reversible. Plan 01-09; static A-8 rule in plan 01-02.
2. **Add `cjson.safe` to the sandbox requires?**
   - RESOLVED: no. The post-function builds its JSON body with a hand-written escaper (C7); the hostile `a"b\c` header is recorded byte-exact by the stub in K-1. Plan 01-01.
3. **Debezium 3.7.0.Final or 3.7.1?**
   - RESOLVED: 3.7.0.Final by digest; the compose comment notes the `3.7` tag moved to 3.7.1 on 30 Nov. Plan 01-05.
4. **Keycloak secrets route (C8):**
   - RESOLVED: rendered `keycloak.conf` of kind `config`, mounted as a secret (same route as OpenFGA); no wrapper entrypoint. Plan 01-08.
5. **Tempo 7-day retention flag:**
   - Earlier note corrected: spec I-3 (line 233) requires logs **and traces** kept 7 days, so trace retention is in scope and tested.
   - RESOLVED: the image's `docker/run-tempo.sh` appends `TEMPO_EXTRA_ARGS` (split on whitespace) to the Tempo command line [VERIFIED: grafana/docker-otel-lgtm `docker/run-tempo.sh`, read 2026-12-01]. Set `TEMPO_EXTRA_ARGS=-compactor.compaction.block-retention=168h` and read it back from Tempo's `/status/config` (`block_retention`) in the `telemetry` group (`I-3-traces-retention`). Whether Tempo's flag overrides the image's bundled config file is [ASSUMED]; if the read-back does not show 168h, the fallback is a committed copy of the image's `tempo-config.yaml` with `compactor.compaction.block_retention: 168h` mounted over it, and if neither works it goes to Harry. Loki uses `LOKI_EXTRA_ARGS='-store.retention=168h -compactor.retention-enabled=true -compactor.delete-request-store=filesystem'` and is read back from Loki's `/config` (`I-3-logs-retention`). Plan 01-09.
6. **Host tools:** does `harry-msi-server` have `jq`, `openssl`, `curl`, `awk`?
   - RESOLVED: `scripts/spike-check` checks `bash`, `curl`, `openssl`, `awk`, `jq` and `docker` before any host group and fails with `FAIL HOST-TOOLS missing: <names>` without running anything (plan 01-01), so the first host run (K-1) answers the question; `--from` mode on an off-host device needs only bash and curl. Installing a missing tool on the host is Harry's call. `scripts/secrets-init` and `scripts/up` need only bash, openssl, awk and docker.
7. **Kong OSS support horizon:**
   - RESOLVED: one informational line in the G1 summary (plan 01-11). Not a Phase 1 stop.
8. **Docker address pools and `daemon.json`:**
   - RESOLVED: no separate pool count. The first host run (plan 01-01) creates the five networks; an exhausted pool shows as Compose's `could not find an available, non-overlapping IPv4 address pool` in `k1-host-run1.txt`, which is a named stop condition there. The probe (plan 01-02) prints the network count and `daemon.json` as facts. Explicit subnets or a `daemon.json` change only with Harry's say.

## Environment Availability

Probed in **this cloud session** (not the target host): the host cannot be reached from here.

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Docker CLI (no daemon) | Tier S `compose config` | yes | 29.9.3 | none needed |
| Docker Compose | Tier S | yes | v5.7.1 (host reported v5.5.1 on 25 Nov) | A-5 reads the host's version |
| Docker daemon | Everything in Tier H | **no (cloud)**; yes on host | host unknown | run on `harry-msi-server` |
| Node | Stub, echo, secrets tests, lockfile | yes | v26.13.1 (repo scripts need Node 22 per CLAUDE.md) | none |
| jq, shellcheck, openssl, yq, bash | Tier S | yes | not recorded | host may lack jq/yq (Open Q6) |
| npm registry | lockfile creation | yes (reachable) | n/a | none |
| Image registries (Docker Hub, quay) | digest resolution | yes (API reachable from here) | n/a | `docker buildx imagetools inspect` on host |
| Off-host client `HarrySurface` | K-1(b) | unknown; Harry-driven | n/a | mark **not run** (decided, Q5) |

**Missing dependencies with no fallback:** the Docker daemon in this session (by design); the off-host client only Harry can provide.

**Wave 0 capability probe (host, first task):** `docker version`, `docker compose version --short`, `free -m`, `docker stats --no-stream | wc -l`, `docker network ls | wc -l`, `cat /etc/docker/daemon.json`, `ss -ltn | grep -E ':(443|24224|3000)\b'`, `command -v jq openssl curl awk`, and for each pinned image `docker run --rm --entrypoint sh <image> -c 'command -v bash curl nc wget'` (record which exist), plus `docker buildx imagetools inspect` of each tag against the digests above.

## Validation Architecture

(`workflow.nyquist_validation` is `true` in `.planning/config.json`.)

### Test Framework
| Property | Value |
|----------|-------|
| Framework | bash runner `scripts/spike-check` + `spike/lib.sh` (`check`, `not_run`), no external test framework; Node 26 scripts for K-5 |
| Config file | none; groups are `spike/tests/<group>.sh`; Tier S commands listed below |
| Quick run command (Tier S, cloud-runnable) | `scripts/spike-check static` (runs `shellcheck`, `docker compose -f compose.base.yaml config -q`, the jq assertions, `secrets-init` twice into a temp dir, `node --check`, stub unit run) |
| Full suite command (Tier G, host) | `scripts/spike-check all \| tee .planning/phases/01-host-and-gateway-proven/exit-evidence.md` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| PLAT-02 | Every long-running container healthy twice; memory recorded | host | `scripts/spike-check up-twice` (A-1, A-2, A-3 via `bash -x`, A-5 shim), `scripts/spike-check stats` (A-6) | Wave 0 |
| PLAT-02 | health check and restart present, services.txt matches | static | `scripts/spike-check static` (A-4, A-7, A-8 via `docker compose config --format json \| jq`) | Wave 0 |
| PLAT-04 | secrets files, formats, modes, mounts, no secret in inspect | static + host | static: `secrets` group B-1 to B-4 on a temp dir, mounts via compose config; host: B-5 (stand-in uid 65532 reads), B-6 grep of `docker inspect` incl. exited containers | Wave 0 |
| PLAT-05 | networks, 8083 and 9093 closed, Collector mounts and caps, NET_RAW absent, digests | static + host | static: J-1 declared members, K-6d (`config --images`), K-6b mounts/`cap_add`; host: `scripts/spike-check net`, `k6`, `k5` (K-5b) | Wave 0 |
| PLAT-06 | outbox row to Kafka with all headers, foreign topics dropped, heartbeat, re-snapshot; token claims; read-only reader | host | `scripts/spike-check k3`, `k4`, `k5` | Wave 0 |
| IDN-03 | strip, rate limit by real address, 2 s call, 503, over-limit never reaches stub; unhealthy target out and back | host (+ static Lua syntax) | `scripts/spike-check k1` (a to e), `k1 --from HarrySurface` (b), `k2`; Lua syntax: `luac -p` if installed in the cloud session [ASSUMED, not checked], otherwise a single-container host smoke `scripts/spike-check kong-smoke` that starts Kong alone with the YAML | Wave 0 |

### Sampling Rate
- **Per task commit:** `scripts/spike-check static` (cloud, seconds). Tasks that touch `secrets-init`, the stub or compose files must show their own Tier S assertion green.
- **Per wave merge:** the host groups that wave touched (one `scripts/spike-check <group>` per group), run on `harry-msi-server`.
- **Phase gate:** clean checkout on the host (`down -v`, remove `./secrets`, `./generated`, `pg/hba.d/*.conf`), full `scripts/spike-check all`, output saved as `exit-evidence.md`, then park at G1.
- **Ordering advice (risk-first):** wave 1 = base skeleton + secrets + Postgres + Kong + stub + echo + K-1/K-2 (earliest stop-rule signal, small memory footprint); then Kafka/Connect/K-3/K-5; then Keycloak/K-4; then telemetry and hardening K-6; finally `up-twice` over everything and `stats`.

### Wave 0 Gaps
- [ ] `scripts/spike-check`, `spike/lib.sh`, `spike/tests/*.sh`, `spike/k5/` (package.json + lockfile made here)
- [ ] `platform/compose.version` (value read on the host), `.env.example`
- [ ] host capability probe output saved to evidence
- [ ] stub `edge-auth`, echo upstream with a `/readyz` that can be flipped, K-2 target script (Node, runnable locally for Tier S)
- [ ] `expected-acls.txt`, `expected-networks.json` for the D-2 and J-1 comparisons

## Security Domain

`security_enforcement` is not set to false in config, so this section applies.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Kafka SCRAM-SHA-512, Postgres `scram-sha-256` hba lines, Keycloak password and bootstrap admin from files |
| V3 Session Management | no | no sessions in scope |
| V4 Access Control | yes | Kafka `StandardAuthorizer` ACLs, per-database roles and `CONNECT` revoked from PUBLIC, network segmentation (`internal: true`), Connect on `data` only |
| V5 Input Validation | yes | `pre-function` strips and overwrites untrusted headers; hand JSON escaping for the authorize body; Debezium `Filter` drops foreign topics |
| V6 Cryptography | yes | `openssl` only (Ed25519 PKCS#8, self-signed TLS); no custom crypto; 0444 files in 0700 directory |
| V7 Logging | partial | fluentd driver with no host log mounts; evidence must not contain secrets |
| V14 Configuration | yes | `cap_drop: [ALL]` plus commented `cap_add`, digest pins, non-root, no Docker socket |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Forged identity or `x-chassis-*` / XFF headers | Spoofing | `pre-function` strip and `$upstream_x_forwarded_for` overwrite (C1); K-1 (d) |
| Rate-limit bypass via forged XFF or shared NAT source | Spoofing / DoS | `limit_by: ip` with empty `trusted_ips`; IPv4-only publish; K-1 (b) |
| Secret value in `docker inspect`, process list, or committed evidence | Information disclosure | files + wrapper at run time; B-6 grep; redact evidence |
| Connect REST (unauthenticated) reachable | Tampering / EoP | `data` network only; K-6 from every other source plus positive control |
| Kafka controller/`ANONYMOUS` super user reachable | EoP | controller bound to `127.0.0.1`; K-5b from a separate container |
| Container escape through `CAP_DAC_READ_SEARCH` (Shocker) on a Collector reading `/var/lib/docker/containers` | EoP | no host mounts, `cap_drop ALL`; K-6b |
| ARP spoofing with default `NET_RAW` | Spoofing / Info disclosure | `cap_drop ALL`; `CapBnd` bit 13 check |
| Poisoned outbox row naming another service's or Connect's topic | Tampering | `allow` Filter + `connect-producer` prefix ACLs; K-3b |
| Supply chain: mutable tags, SUS npm package | Tampering | digests, `npm ci --ignore-scripts`, committed lockfile, human-verify checkpoint |
| Grafana anonymous Admin | EoP | `GF_AUTH_ANONYMOUS_ENABLED=false` (default is true), loopback publish only, `GF_SECURITY_ADMIN_PASSWORD__FILE` [VERIFIED: Grafana docs `configure-docker.md`] |

## Sources

### Primary (HIGH confidence): read this session
- Kong 3.9.1 and 3.9.5 source on GitHub: `kong/plugins/{pre-function,post-function,rate-limiting}/handler.lua`, `pre-function/_handler.lua`, `kong/tools/sandbox.lua`, `kong-lua-sandbox.lua`, `kong/runloop/handler.lua`, `kong/templates/nginx_kong.lua`, `kong/globalpatches.lua`, `kong/db/schema/entities/upstreams.lua`, `kong.conf.default`
- Keycloak 26.8.2 source: `OrganizationMembershipMapper.java`, `OIDCLoginProtocolFactory.java`, `OIDCConfigAttributes.java`, `DefaultTokenManager.java`, `AudienceProtocolMapper.java`, `HardcodedClaim.java`, `BootstrapAdminOptions.java`, `RealmRepresentation.java`, `OrganizationRepresentation.java`; release notes 26.2.0
- Apache Kafka 4.4.0: `docs/security/authentication-using-sasl.md`, `StorageTool.scala`, `DirectoryConfigProvider.java`, `docker/jvm/Dockerfile`
- Debezium `postgresql.adoc` (main), outbox-event-router docs, container-images `connect-base/3.7` and `kafka/3.7`
- OpenFGA `cmd/root.go`, `cmd/migrate/migrate.go`, `Dockerfile` (main)
- grafana/docker-otel-lgtm v0.41.2: README, `run-grafana.sh`, `run-prometheus.sh`, `healthcheck.sh`, `Dockerfile`
- docker-library/postgres 18 `Dockerfile`, `docker-entrypoint.sh`; docker/compose `pkg/compose/start.go`; Docker docs `container-spec.md` (secrets), fluentd driver
- opentelemetry-collector-releases `otelcol-contrib/Dockerfile`; fluentforward receiver README
- npm registry (`@platformatic/kafka` 2.19.0 metadata and package contents); Docker Hub and quay.io tag APIs (digests)
- Design: `design-checkpoint.md` §4.2, §4.3, §4.6, §4.9, §4.10, §4.12, §4.12b, §4.13; E03 `spec.md`; `01-CONTEXT.md`

### Secondary (MEDIUM confidence)
- keycloak.org server configuration and health pages; developer.konghq.com sandboxing, pre-function and health-check pages; Docker docs port-publishing; forums.docker.com thread 147699 (Compose `--wait` with one-shots)

### Tertiary (LOW confidence, marked [ASSUMED] in the text)
- General Docker/Kafka/JVM behaviour recalled from training: address pools, `userland-proxy` details, memory estimates, header-converter text, producer error codes

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH, versions and digests read from registries; versions match the locked design
- Architecture: MEDIUM-HIGH, follows the locked design; Keycloak organisation import and Kong DB-less health checks are the open empirical items
- Pitfalls: HIGH for the source-verified ones (C1, C2, C3, C5, C6, Pitfalls 5, 8, 9), MEDIUM/LOW for the ones tagged [ASSUMED]

**Research date:** 2026-12-01
**Valid until:** 2026-12-08 for image tags and digests (Debezium and Platformatic publish often); 30 days for the design-level findings
