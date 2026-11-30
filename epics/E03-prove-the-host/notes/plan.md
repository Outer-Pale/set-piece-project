# E03 · Prove the host · plan

> **Superseded 30 Nov 2026.** This plan's issue list is retired, and its Linear issues are canceled. The work is now planned through GSD: see the matching phase in [`.planning/ROADMAP.md`](../../../.planning/ROADMAP.md), which has one Linear issue per phase. The plan stays as reference for that phase.

Build step 1, the host spike, as eleven issues in dependency order. Requirements are the ids in [`spec.md`](spec.md). All code goes in `Outer-Pale/set-piece-project` (spec §1). Each issue is one PR of about 400 changed lines or fewer.

**How each issue is tested.** Every issue adds its own section to `scripts/spike-check` (Q-1) and its tests are that section, run on `harry-msi-server` from a clean checkout. CI on `setpiece` runs the parts that need no Docker daemon of the host: `shellcheck`, `docker compose -f compose.base.yaml config -q`, and the static checks (digests, `cap_drop`, health checks, restart policy, no secrets in `environment:`). Merging needs CI green **and** the issue's named `spike-check` section passing on the host, with its output pasted in the PR.

**Hardening as you go.** Every container an issue adds is pinned by digest (K-6d), has `cap_drop: [ALL]` with a commented `cap_add` list (K-6c), `restart: unless-stopped` (A-7), a health check (A-8), secrets only as mounted files (B-5, B-6), its networks from §4.12 (J-1), its name appended to `platform/services.txt` if it is long-running (A-4), and, once issue 7 has landed, the `fluentd` logging anchor (I-2). Issue 1's CI checks the file statically from the start (below); issues 10 and 11 check the running stack.

**Stop rule.** Issue 2 proves K-1 early on purpose, on its own. If K-1 fails, or the host can't carry the containers at any issue, the run parks (spec §4).

## Issue order

| # | Issue | Requirements | Named test | Needs | Size (est.) |
|---|---|---|---|---|---|
| 1 | Bootstrap `setpiece`: secrets, `scripts/up`, CI, stand-in overlay | A-2, A-3, A-5, B-1, B-2, B-3, B-4 | `spike-check secrets`, `spike-check up-version` | `main` on `setpiece` (D-004) | ~300 |
| 2 | Kong 3.9, the stub `edge-auth` and K-1 | F-1, F-2, K-1, B-5 (Kong's key) | `spike-check k1` | 1 | ~350 |
| 3 | K-2: Kong takes an unhealthy upstream out | K-2 | `spike-check k2` | 2 | ~120 |
| 4 | Postgres, `pg-init` and OpenFGA | C-1, C-2, C-3, C-4, B-5 (OpenFGA) | `spike-check pg` | 1 | ~300 |
| 5 | Kafka, `kafka-init` and Connect | D-1, D-2, D-3, D-4, K-5b | `spike-check kafka` | 1 | ~350 |
| 6 | Keycloak and the hand-written realm (K-4) | E-1, E-2, K-4, B-5 (Keycloak) | `spike-check k4` | 4 | ~300 |
| 7 | Telemetry: Collectors, otel-lgtm, `fluentd` driver | I-1, I-2, I-3, I-4 | `spike-check telemetry` | 1 | ~350 |
| 8 | Outbox fixture and K-3 | spec §2a (outbox part), K-3, K-3b, K-3c, K-3d | `spike-check k3` | 4, 5 | ~350 |
| 9 | Node 26 reader (K-5) | K-5 | `spike-check k5` | 8 | ~150 plus lockfile |
| 10 | Static and network checks | A-4, A-7, A-8, B-5 (non-root read), B-6, J-1, K-6d | `spike-check static`, `spike-check net` | 1 to 9 | ~250 |
| 11 | Whole-stack checks and the exit command | A-1, A-6, K-6, K-6b, K-6c, Q-1 | `scripts/spike-check all`, twice from a clean checkout | 1 to 10 | ~300 |

Every spec requirement appears once, with B-5 split by product. Each issue's "Needs" lists every earlier issue it relies on; issues not listed are not needed, so 4 to 7 can go in any order after 1 (Kong first, for the stop rule). One PR is open at a time. Test names follow the plan; the spec's names for K-5b (`k5`) and B-6 (`secrets`) are replaced by `kafka` and `static`, and `spike-check` prints the requirement id either way.

**How `scripts/up` works before every container exists.** Issue 1's `scripts/up` step 2 names only those of `postgres` and `openfga` that `docker compose config --services` lists, and skips step 2 when neither exists, the same kind of skip as A-2's. Once issue 4 lands both exist and the filter is a no-op; issue 4 removes it. So issues 2, 3, 5 and 7 bring up their part of the stack with `scripts/up` from a clean checkout. A-3's test asserts the order of the steps and that no one-shot name follows `--wait`.

**Static checks in CI from issue 1.** Issue 1's CI already runs the greps for digests (K-6d), `cap_drop` (K-6c), `restart` (A-7), health checks (A-8) and no secret in `environment:` (B-6) over `compose.base.yaml` and the overlay, so no later issue can merge a violation. Issue 10 adds the same checks against the running stack.

**Linear issues (P-OUT-15):** 1 = OUT-142, 2 = OUT-146, 3 = OUT-148, 4 = OUT-149, 5 = OUT-150, 6 = OUT-151, 7 = OUT-152, 8 = OUT-153, 9 = OUT-154, 10 = OUT-155, 11 = OUT-157.

## Issue detail

### 1 · Bootstrap `setpiece`: secrets, `scripts/up`, CI, stand-in overlay

- **Files:** `README.md`, `.gitignore` (`secrets/`, `generated/`, `.env*`, `pg/hba.d/*.conf`), `.github/workflows/ci.yml`, `platform/secrets.base.yaml` (each entry with a `kind`: `password`, `pem-key`, `certificate`, `config`), `scripts/secrets-init`, `scripts/up`, `compose.base.yaml` with the five networks only and no services, `platform/services.txt` (empty), `scripts/spike-check` (dispatcher, `secrets` and `up-version` sections); `spike/compose.spike.yaml` with a generic stand-in (on `services`, kept running) and a probe image, both by digest, which later issues' tests use.
- **Behaviour:** `secrets-init` writes missing files only, alphanumeric passwords with no trailing newline, an Ed25519 PKCS#8 key, a self-signed Kong certificate whose subject says so, an empty `generated/fga.env`, `./secrets` 0700 and files 0444. `scripts/up` checks the Compose version first (pinned to the host's v5.5.1), then runs the three steps of §4.10 (step 2 filtered to the services that exist, see "How `scripts/up` works"), skips `compose.services.yaml` and `fga-init` when their files are missing, and reads `--wait` names from `platform/services.txt`, and skips step 3 when the list is empty.
- **Test first:** `spike-check secrets` (B-1 to B-4: two runs, unchanged hashes, no trailing newline on any secret file, kinds, permissions) and `spike-check up-version` (A-5: a `docker` shim reporting another version, exit non-zero before anything starts). A-2 and A-3 are checked by `bash -x scripts/up` with an empty `services.txt`.
- **CI:** shellcheck, `docker compose config -q` for the base file and the overlay, and the static greps: digests (K-6d), `cap_drop` (K-6c), and for long-running base containers only, `restart` (A-7) and a health check (A-8); for B-6, no secret-like key (`*PASSWORD*`, `*SECRET*`, `*TOKEN*`, `*KEY*`) with a literal value in any `environment:`. The value check against real secret files is issue 10's.
- **INVEST:** independent of everything else; small (~300 lines); testable without most containers.

### 2 · Kong 3.9, the stub `edge-auth` and K-1

- **Files:** `compose.base.yaml` adds `kong` (DB-less, admin API off, `untrusted_lua=sandbox`, `untrusted_lua_sandbox_requires=resty.http`, 443 the only published port, certificate from secrets) and `edge-auth` (stub, `node:26@sha256:…` with a mounted `edge-auth/stub.mjs`, on `services` and `idp`); `kong/kong.yaml` (hand-written test route, the `pre-function`, `rate-limiting` in local mode, the `post-function`); the echo upstream in `spike/compose.spike.yaml`; `spike-check k1`.
- **Behaviour:** the Lua as spec K-1 (a) to (e). The stub returns 200 with the three `x-chassis-*` headers for a token it accepts, 401 Problem otherwise, waits 3 s when asked, and records each body.
- **Test first:** `spike-check k1` checks (a), (c), (d) and (e) from the host, and (b) as far as the sources available allow (spec: "not run" when no off-host source; `--from <label>` for a person at G1). B-5 for Kong: the certificate key is a mounted file and Kong serves TLS with it.
- **Risk:** the K-1 stop rule. If the sandbox refuses `resty.http`, or `rate-limiting` can't be ordered before the `post-function`, park with R-0 option B as the recommendation (HANDOFF "Concerns" 2).

### 3 · K-2: Kong takes an unhealthy upstream out

- **Files:** a two-target upstream with active `/readyz` and passive 5xx checks in `kong/kong.yaml`; two targets in the overlay; `spike-check k2`.
- **Test first:** `spike-check k2` flips one target's `/readyz` and counts which answers 20 requests before, during and after; a second case makes one target return 5xx and checks it leaves rotation (the passive path).

### 4 · Postgres, `pg-init` and OpenFGA

- **Files:** `compose.base.yaml` adds `postgres` (fixed slot settings, `pg/pg_hba.conf` file and `pg/hba.d/` directory mounted), `pg-init` (runs `pg/init.base.sql` with `\gexec`), `openfga-migrate`, `openfga`; `pg/init.base.sql`; `pg/pg_hba.conf`; `pg/hba.d/.gitkeep`; `secrets-init` renders OpenFGA's `config.yaml` (datastore URI with password, preshared key) as a `config` secret.
- **Behaviour:** as C-1 to C-4. `monitor` is a role in `pg_monitor`; §4.3 names a "`monitor` database" too, so `init.base.sql` creates both, which costs nothing and follows the text.
- **Early check (spec-r3 note 9):** first confirm that `openfga migrate` reads `/etc/openfga/config.yaml`. If it can only take the password as a flag or environment value, B-6 can't be met as written: park this issue (a source that can't be followed as written).
- **Test first:** `spike-check pg` (settings; `pg_hba_file_rules`; `include_dir` last; `hba.d` mounted as a directory; `CONNECT` revoked; a second `pg-init` changes nothing; OpenFGA healthy).

### 5 · Kafka, `kafka-init` and Connect

- **Files:** `kafka/start.sh`, `kafka/server.properties.tmpl`, `kafka/admin.properties.tmpl`; `compose.base.yaml` adds `kafka`, `kafka-init` (depends on `kafka` healthy), `connect` (depends on `kafka-init` completed, P-1); `kafka/init.sh` for the base set; `connect/worker.properties` with `${dir:…}` passwords.
- **Behaviour:** as D-1 to D-4. `kafka-init` creates the SCRAM users `svc-collector` and `svc-spike`, `connect`'s ACLs including Create on `connect-configs`, `connect-offsets` and `connect-status` (auto-create is off), `connect-producer` write on `ev.`, `audit.`, `cmd.`, `svc-collector` read on group offsets, the topic `ev.spike.example` (3 partitions) and `svc-spike`'s read ACLs. Each step is idempotent.
- **Test first:** `spike-check kafka`: ACL list equals an expected file; cluster id unchanged after a second `scripts/up`; no password in `docker inspect`; `connect` healthy and lists the Postgres connector plugin; K-5b (9093 refused and 9092 reachable from issue 1's stand-in).

### 6 · Keycloak and the hand-written realm

- **Files:** `keycloak/realm.json` (hand-written: edge client, the five settings of §4.6, one organisation with a fixed `tenant_id`, one test user with no password); `compose.base.yaml` adds `keycloak` on `idp` only (P-6), database password from a secret file through `keycloak.conf` or a start wrapper, never an environment value.
- **Early check (spec-r3 note 9):** confirm Keycloak can take its database and bootstrap-admin passwords from a file. If not, park as in issue 4.
- **Test first:** `spike-check k4` sets the test user's password from a secret file with `kcadm.sh`, gets a token from issue 1's probe image attached to `idp`, and checks `typ`, `aud`, `client_id` and `tenant_id`; E-2's network check.

### 7 · Telemetry

- **Files:** `otel/collector.yaml`, `otel/hostmetrics.yaml`; `compose.base.yaml` adds `otel-collector` (`services` and `ops`, config file as its only mount, fluent-forward on `127.0.0.1:24224`), `otel-hostmetrics` (`ops`, own uid, no host `/proc`), `otel-lgtm` (named volume, Prometheus retention flag `35d`, logs and traces 7 days, Grafana on `127.0.0.1` with anonymous off and the admin password from a file); the `fluentd` logging block (async, non-blocking, buffer) as a YAML anchor on every other container, `local` on the Collector and otel-lgtm.
- **Early check:** confirm otel-lgtm's Grafana takes its admin password from a file (`GF_SECURITY_ADMIN_PASSWORD__FILE` or a mounted ini). If it can only take a value, park as in issue 4.
- **Health checks:** the Collectors get exec-form checks with their own binary (spec-r3 note 10); if the image has none that works, the issue says so and parks A-8 for those two.
- **Test first:** `spike-check telemetry`: mounts and capabilities (I-1), the Collector-down marker test with issue 1's running stand-in and a 180 s window (I-2), the retention flags and a marker metric across `--force-recreate` (I-3), Grafana's port and an anonymous 401 (I-4).

### 8 · Outbox fixture and K-3

- **Files:** `spike/spike-init.sql` (database `spike`, `spike_owner`, `spike_cdc`, the §4.2 tables, publication and grants); `spike/hba-spike.conf`; `spike/connect-spike.json` (the §4.2 JSON for `spike`, `isMine` without `cmd`); the overlay adds `spike-init` and extends `connect` with the `spike_cdc` secret; `spike-check k3`.
- **Test first:** K-3 (header match per column: text equal, `ce_time` equal as an instant, `ce_aggregateversion` equal as a number; each rendering recorded), K-3b (end offsets of `ev.other.example` and `connect-configs` unchanged), K-3c (`confirmed_flush_lsn` advances on a quiet `spike` while another database writes), K-3d (one key, `seq` order after stop, offsets deleted, resume).
- **Note:** applying the overlay recreates `connect`; a later base-only `scripts/up` recreates it back. The evidence records both.

### 9 · Node 26 reader (K-5)

- **Files:** `spike/k5-consume.mjs`, `spike/k5-produce.mjs`, `spike/package.json` pinning `@platformatic/kafka` 2.19 with its lockfile; `spike-check k5`, run in a `node:26@sha256:…` container on `services`.
- **Test first:** reads issue 8's record as `svc-spike` with its key and every header; a produce as `svc-spike` is refused with an authorization error.

### 10 · Static and network checks

- **Files:** `spike-check` gains `static` and `net`; expected-value files under `spike/expected/`.
- **Test:** `static` checks the running stack: A-4 (`services.txt` against `docker compose config --services` minus one-shots), A-7, A-8, K-6d, B-6 (`docker inspect` `Env`, `Cmd`, `Entrypoint`, `Healthcheck` of every container against every secret file), and B-5's non-root read (issue 1's stand-in as uid 65532 reads `/run/secrets/<file>`). `net` checks J-1 against an expected table of base containers, before the overlay is applied.

### 11 · Whole-stack checks and the exit command

- **Files:** `spike-check` gains `up-twice`, `stats`, `k6` and `all`.
- **Behaviour:** `all` runs, in order: `secrets` against a temporary directory (B-1 needs an empty one), clean checkout (fresh clone into a temporary directory, so `./secrets`, `generated/` and `pg/hba.d/*.conf` are absent; `docker compose down -v` for the project), `up-twice` (A-1, including Keycloak objects), `stats` (A-6, with `free -m` before and after), `static` and `net`, then the overlay and every section from issues 1 to 9, then `k6` (K-6 probing by name and by `data` address, with a positive control from a probe attached to the `data` network, K-6b, K-6c on `CapBnd`). It prints PASS, FAIL or NOT RUN per requirement id and exits non-zero on any FAIL.
- **Test:** `scripts/spike-check all`, run twice from a clean checkout, both passing. Its output is `exit-evidence.md` at stage 6.

**Split points agreed in advance.** If an issue goes over about 400 changed lines, it splits here: 2 into the Lua and stub, then `k1 --from`; 5 into Kafka and `kafka-init`, then Connect; 7 into the Collectors and the driver (I-1, I-2), then otel-lgtm (I-3, I-4); 11 into `up-twice` and `stats`, then `k6` and `all`.

## Not in this plan

Everything the spec lists as out of step. Open questions 1 to 5 in the spec are for Harry and don't block issues 1 to 11, except that question 4 (ports) can block issues 2 and 7 if 443 or 24224 are taken on the host; the build checks that first and parks if so.
