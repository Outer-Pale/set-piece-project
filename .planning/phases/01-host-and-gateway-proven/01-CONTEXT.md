# Phase 1: Host and gateway proven - Context

**Gathered:** 2026-12-01
**Status:** Ready for planning
**Source:** PRD Express Path (`epics/E03-prove-the-host/notes/spec.md`, the host spike spec, three review rounds in `epics/E03-prove-the-host/notes/reviews/`)

<domain>
## Phase Boundary

A hand-written Compose base platform (`compose.base.yaml`, started by `scripts/up`) comes up on `harry-msi-server` from a clean checkout with one command, twice in a row, and the risky assumptions K-1 to K-6 are proved or disproved by commands. All code lives in this repository. No chassis code: the stub `edge-auth` is plain Node. The result feeds gate G1 (Harry's go or no-go on the host and on Kong, ruling R-0).

Requirements: PLAT-02, PLAT-04, PLAT-05, PLAT-06, IDN-03 (`.planning/REQUIREMENTS.md`).

</domain>

<decisions>
## Implementation Decisions

Every requirement in the spec is locked. IDs below are the spec's; its section 2 holds the exact Given/When/Then and the named test for each.

### Bring-up (A-1 to A-8)
- `scripts/up` on a clean checkout brings every long-running container to `healthy`; a second run recreates nothing and duplicates no database, role, topic, user, ACL, connector or realm object (A-1).
- `scripts/up` uses `compose.base.yaml` only when `compose.services.yaml` and `fga/fga.mod` don't exist, and skips `fga-init` (A-2).
- Order: `scripts/secrets-init`, then `up -d --wait postgres openfga` (base only), then `up -d --wait` naming every service in the committed `platform/services.txt`; never a one-shot container after `--wait` (A-3, A-4).
- `scripts/up` refuses any Docker Compose version other than the one proved (A-5). Memory: `docker stats --no-stream` for every container plus host `free -m` before and after (A-6). Every long-running container has a health check (exec form or `node -e` where there is no shell) and `restart: unless-stopped` (A-7, A-8).

### Secrets (B-1 to B-6)
- `secrets-init` writes every file in `platform/secrets.base.yaml` (the authority) once and changes none on a second run; creates an empty `generated/fga.env`; `./secrets` is git-ignored (B-1).
- Passwords alphanumeric with no trailing newline; `edge-auth` signing key Ed25519 PKCS#8 PEM; Kong gets a self-signed certificate whose subject says so (B-2, B-3).
- `./secrets` mode 0700, files 0444, each container mounts only its declared files (B-4). Keycloak, OpenFGA and Kong's key read secrets from files (OpenFGA through a rendered config file); a non-root container can read its mounted secrets (B-5). No secret value in any container's env, command, entrypoint or healthcheck (B-6).

### Postgres (C-1 to C-4)
- One `postgres:18` by digest with `wal_level=logical`, 16 slots and senders, `max_slot_wal_keep_size=10GB` (C-1).
- `pg-init` runs `pg/init.base.sql` every time: Keycloak, OpenFGA and `monitor` databases and roles, passwords from files, `monitor` in `pg_monitor`, `CONNECT` revoked from `PUBLIC` (C-2). Hand-written `pg_hba.conf` allowlist ending `include_dir 'hba.d'`, no `host replication all` (C-3). `openfga` depends on `openfga-migrate`, which depends on `pg-init` (C-4).

### Kafka and Connect (D-1 to D-4)
- `apache/kafka` 4.4 by digest via `kafka/start.sh`: secrets read at run time, KRaft combined, controller on `127.0.0.1:9093`, SASL_PLAINTEXT 9092, SCRAM-SHA-512, `StandardAuthorizer`, no auto-create; format with `--ignore-formatted` (D-1).
- `kafka-init` as `admin` creates the §4.10 ACL set, the test topic `ev.spike.example` (3 partitions) and the read-only principal `svc-spike`, plus `svc-collector` (D-2). `connect` depends on `kafka-init` completing (D-3, punch list P-1).
- Debezium Connect 3.7 by digest on `data` only, `DirectoryConfigProvider`, worker as `connect`, producer as `connect-producer`, override policy `None`, health check on `GET /connectors` (D-4).

### Keycloak (E-1, E-2)
- A hand-written realm with the five §4.6 settings, one organisation with a fixed `tenant_id`, one test user whose password `spike-check` sets from a secret file (E-1). Keycloak on `idp` only, per punch list P-6 (E-2).

### Kong and the stub edge-auth (F-1, F-2, K-1, K-2)
- Kong 3.9.x open source by digest, DB-less from hand-written `kong/kong.yaml`, admin API off, TLS from the mounted certificate, `untrusted_lua=sandbox` with `resty.http`, 443 the only published port (F-1; ruling R-0 option A).
- Stub `edge-auth`: plain Node script on `node:26` by digest (no build), on `services` and `idp`, answers `POST /v1/authorize` with the three `x-chassis-*` headers or a 401 Problem, and records bodies (F-2).
- K-1 (a) to (e): `pre-function` strips `Authorization`, `Cookie`, `x-chassis-*` and forwarded-identity headers and keeps the token; `rate-limiting` limits by the real client address, tested from off-host sources through 443; `post-function` calls the stub with a 2 s timeout (503 on timeout or failure); upstream sees only the stub's values; over-limit requests never reach the stub. **A K-1 failure triggers the stop rule.**
- K-2: active `/readyz` and passive 5xx checks take an unhealthy target out and bring it back.

### Outbox and Connect (K-3 to K-3d), reading events (K-5, K-5b)
- K-3: a hand-made `spike` database with the §4.2 tables, publication and grants, and a connector rendered from the §4.2 JSON, delivers a row with a plain-string key, plain JSON value, every `ce_*` header, `ce_specversion: 1.0`, `content-type`, and exactly one connector-stamped `ce_source`.
- K-3b: rows naming `ev.other.example` or `connect-configs` are dropped; the next valid row still arrives. K-3c: the heartbeat moves `cdc_spike`'s `confirmed_flush_lsn` on a quiet database. K-3d: after offsets are deleted, the re-snapshot comes out in `seq` order.
- K-5: `@platformatic/kafka` 2.19 on Node 26 reads the record with key and headers as `svc-spike`, and producing is refused. K-5b: `kafka:9093` is unreachable from `services` while 9092 is reachable.

### Telemetry (I-1 to I-4)
- One OTel Collector (non-root, no capabilities, no host mounts but its config, OTLP and fluent-forward on `127.0.0.1:24224`) feeding one `grafana/otel-lgtm`; a host-metrics Collector on `ops` without host `/proc`, Docker socket, logs or secrets (I-1).
- Other containers log through the `fluentd` driver, async and non-blocking; a container started while the Collector is down still starts and its lines arrive later (I-2). otel-lgtm on a named volume, metrics 35 days, logs and traces 7 days, data survives a recreate (I-3). Grafana on `127.0.0.1` only, anonymous off, admin password from a secret (I-4).

### Networks and hardening (J-1, K-6 to K-6d)
- Five networks `edge`, `idp`, `services`, `data`, `ops` with §4.12 membership; `idp` and `data` internal; Postgres and Kafka on `services` and `data`; Connect on `data` only (J-1).
- K-6: no container on `services` or `ops` and not on `data` (plus a stand-in and Keycloak) reaches Connect's 8083, probed by name and by IP, with a positive control from `data`. K-6b: Collectors mount no Docker socket, container logs or secrets, and add no capability. K-6c: `cap_drop: [ALL]` with a commented `cap_add` per product; no long-running container holds `NET_RAW`. K-6d: every image pinned by `@sha256:` digest.

### Tokens (K-4)
- The test user's access token has `typ: at+jwt` and holds the edge client in `aud`, `client_id`, and the organisation's `tenant_id`.

### The check itself (Q-1, section 2a)
- One command, `scripts/spike-check`, runs every test in order, prints PASS or FAIL per requirement id with raw evidence, and exits non-zero on any failure; its output becomes `exit-evidence.md` in the phase folder.
- Test fixtures beyond `ev.spike.example` and `svc-spike` live in a test-only overlay (`spike/compose.spike.yaml`, `spike/hba-spike.conf`, `spike/connect-spike.json`), never loaded by `scripts/up`. `spike-check` runs A-1 on the base first, then applies the overlay.

### Stop rule and gate
- If the host can't carry the containers (lack of memory, or `docker stats` with the host's existing load), or K-1 fails, stop and bring it to Harry. If K-1 fails, the option to bring is R-0 option B (Caddy `forward_auth`), not more Lua.
- When `spike-check` passes, record the evidence and stop at G1 for Harry's go or no-go.

### Harry's answers to the spec's open questions (2026-12-01)
- **Ports (Q4):** if 443 or `127.0.0.1:24224` is taken on the shared host, publish Kong and the fluent-forward receiver on configurable free ports, and record the ports used in the evidence.
- **Cannot carry (Q2):** no automatic memory ceiling. Record `docker stats` and `free -m`; Harry judges it at G1.
- **Second off-host source (Q5):** run K-1 (b) with one off-host source (`HarrySurface`); the two-bucket part is marked **not run** in the evidence and is a recorded gap at G1, never a pass.
- **Hash labels (Q1):** not in Phase 1. Hash labels and `scripts/compose` are built by the first phase that changes a mounted file.

### Claude's Discretion
- How the work splits into plans and tasks, file layout inside `spike/` and `scripts/`, the probe image, and the shell used for `spike-check`, within the rules above.
- Lowering the heartbeat interval in the test copy of the connector (K-3c), if the evidence says so.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phase source
- `epics/E03-prove-the-host/notes/spec.md`: the full requirement text, tests and traceability for this phase
- `epics/E03-prove-the-host/notes/plan.md`: the earlier eleven-issue plan (reference only; its issue list is retired)
- `epics/E03-prove-the-host/notes/reviews/`: the review rounds on the spec and plan

### Design
- `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`: §1.3 rulings R-0, R-1, R-9; §4.2 outbox, Debezium and connector JSON; §4.3 Postgres; §4.6 Kong and `edge-auth`; §4.9 telemetry storage; §4.10 generation, `scripts/up`, Kafka and Connect; §4.12 networks; §4.12b hardening; §4.13 libraries; §4.17 punch list P-1, P-6, P-7; §6 step 1
- `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md`: S1 (K-1 note), S7 (bring-up order)
- `docs/adr/0003-github-actions-and-docker-compose.md`, `0006-kong-api-gateway.md`, `0007-apache-kafka-for-events.md`, `0010-outbox-with-debezium.md`, `0013-configuration-and-secrets.md`, `0014-keycloak-identity-provider.md`, `0016-opentelemetry.md`: locked master decisions

### Process
- `docs/process/overnight-project-instructions.md`: "Always park" (gate stops), stage 6 exit as a command

</canonical_refs>

<specifics>
## Specific Ideas

- Host facts at the 25 Nov 2026 preflight: Docker Compose v5.5.1; 15.9 GB RAM with about 7.4 GB free and 42 other containers running on `harry-msi-server` (stacks in `/opt/stacks`).
- Test fixture names: database `spike`, roles `spike_owner` and `spike_cdc`, slot `cdc_spike`, topic `ev.spike.example`, principal `svc-spike`.
- `spike-check k1 --from <label>` is the part a person runs from an off-host device (`HarrySurface` is one).

</specifics>

<deferred>
## Deferred Ideas

- Out of this phase on purpose (spec §3): punch list P-2 to P-5 and P-8 to P-15; the generator; `keycloak-init`, `deploy/tenants.yaml` and `edge-auth/clients.json`; `fga-init` running; `pg-init-services` and services' `hba.d`; generated Kong routes; the slot alert receiver and alert rules; hash labels and `scripts/compose`; the systemd unit for reboots.

### Open questions from the spec
Questions 1, 2, 4 and 5 are answered above. Still open:
3. The systemd unit that runs `scripts/up` after a reboot: which phase?

</deferred>

---

*Phase: 01-host-and-gateway-proven*
*Context gathered: 2026-12-01 via PRD Express Path*

---

## Re-plan, 7 December 2026: the platform stack as code

Harry re-planned Phase 1 on 7 Dec 2026 (ROADMAP Phase 1, "The platform stack as code"; PR #27). The plans above stay; this section says what changed in how they run, and it wins where a plan says otherwise. The folder keeps its old slug so paths in the plans stay valid.

- **Where the checks run.** Every task marked "Host - ..." runs instead in an ephemeral Docker environment: a Claude cloud session (start the daemon with `scripts/cloud-dockerd`, which sets the `mirror.gcr.io` registry mirror) or the `stack` workflow on a GitHub Actions runner (plan 01-12). Neither needs Harry. Evidence is the workflow's `exit-evidence` artifact and the run output quoted in each plan's summary. `harry-msi-server` keeps one step: `scripts/up` and the `stats` group for PLAT-02 (ROADMAP criterion 6), listed in `HARRY-ACTIONS.md`.
- **A-5, the Compose check.** A minimum version (`platform/compose.version`, 2.24.0) instead of one exact version, because runners, cloud sessions and the host each ship their own Compose. `scripts/up` still refuses anything older and starts nothing.
- **K-1 (b), the real client address.** Checked in the stack by two clients on `edge` that call Kong directly at the same time, as an off-host client does after the host's DNAT: each keeps its own address and its own rate-limit bucket, and a forged `X-Forwarded-For` changes neither. A client on the Docker host itself goes through docker-proxy and shows as the bridge gateway, so it cannot stand in. The off-host run from HarrySurface stays as an optional host check (`K-1b-offhost`, NOT-RUN in CI).
- **Package gate in 01-07.** `@platformatic/kafka` 2.19.0 is already pinned by `Outer-Pale/chassis` on main (`pnpm-workspace.yaml` catalog), with the registry integrity the research recorded; that adoption is taken as the approval Task 1 asked for. Harry can still veto it at G1.
- **`scripts/down`** (ROADMAP criterion 1) removes every container, network and volume of the project and the test overlay; secret files stay.
- **New plan 01-12:** the `stack` workflow and `scripts/cloud-dockerd`.
