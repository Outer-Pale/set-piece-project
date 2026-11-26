# E03 · Prove the host · spec

Build step 1 of the walking skeleton: the **host spike**. Written 26 Nov 2026 by the overnight run. Sources are cited as:

- **§n**: `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, section n
- **Mnnnn**: `docs/adr/nnnn-*.md` (master, locked)
- **S1 to S7**: `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md`

## 1. Outcome

A hand-written Compose base platform comes up on the target host, `harry-msi-server`, from a clean checkout with one command, twice in a row, and the six risky assumptions K-1 to K-6 are proved or disproved by commands. The result feeds gate **G1**, Harry's go or no-go on the host and on Kong (R-0).

The code goes in `Outer-Pale/setpiece`, the platform repository (README "Code lives in its own repositories"; M0002; §4.10 places `compose.base.yaml`, `scripts/up` and `platform/` in Setpiece).

### Exit criterion (§6 step 1 "Done when", word for word)

> Every container healthy after `scripts/up` from a clean checkout, **and again after a second `scripts/up`** (nothing duplicated), with memory recorded by `docker stats`. **K-1:** Kong 3.9's `pre-function` strips headers and puts the token in `kong.ctx.shared`. `rate-limiting` then runs, and limits by the real client address. `post-function` then calls the stub through `resty.http` under the sandbox and forwards the header the stub returns. **K-2:** Kong takes an unhealthy upstream out of service. **K-3:** a hand-made outbox table, publication and connector (the JSON from 4.2) deliver a row whose headers match every `ce_*` column, including `ce_authclaims`, with a plain-string key, a plain JSON body, every header and the stamped `ce_source`. A row naming another service's topic, or `connect-configs`, is dropped. The heartbeat moves the slot on a quiet database. A re-snapshot comes out in `seq` order. **K-4:** a Keycloak token carries `typ: at+jwt`, the edge client in `aud`, `client_id`, and the organisation's `tenant_id` attribute, set by step 1's hand-written realm (step 5's `keycloak-init` takes over). **K-5:** `@platformatic/kafka` on Node 26 reads it, headers included, as a read-only principal, and that principal cannot produce. A container on `services` cannot reach port 9093. A container started while the Collector is stopped still starts, and its lines arrive later. Secret files have no trailing newline. **K-6:** no container on `services` or `ops`, including a stand-in container on `services` (repeated in step 6 with a real migrate container), and Keycloak on `idp` and `edge`, can reach Connect's REST API on port 8083. No Collector can reach a Docker socket, container log files or `./secrets`, and none holds an added capability. Base images are pinned by digest. Off-the-shelf products (Keycloak, OpenFGA, Kong's certificate key) read their secrets from files, and a non-root container can read its mounted secret files. **Stop rule:** if the host cannot carry these containers, or K-1 fails, stop and bring it to Harry

The exit is run as one command, `scripts/spike-check` (requirement Q-1), whose raw output becomes `exit-evidence.md`.

## 2. Requirements

Each requirement is Given / When / Then, cites its source, and names the command or test that proves it. "The stack" means `compose.base.yaml` started by `scripts/up`.

### A · Bring-up

**A-1 · One command, safe to repeat.**
Given a clean checkout on the target host (a fresh clone, no `./secrets`, `./generated` or `pg/hba.d/*.conf`, and none of the project's volumes or containers; `spike-check` removes them with `docker compose down -v` scoped to the project before it starts), when `scripts/up` runs and then runs again, then every long-running container is `healthy` both times, no container is recreated by the second run, and no database, role, topic, user, ACL, connector or realm object exists twice.
Source: §6 step 1 "Done when"; §4.10 "`scripts/up` … safe to run any number of times; running it twice in a row is part of step 1's test"; §4.3 "`pg-init` is safe to run any number of times".
Test: `scripts/spike-check up-twice` compares `docker compose ps --format json` container ids and the object listings (psql `\l` and `\du`, `kafka-topics.sh --list`, `kafka-configs.sh --describe --entity-type users`, `kafka-acls.sh --list`, `GET /connectors`, and Keycloak's realms, organisations and users through `kcadm.sh get` inside the container) before and after the second run.

**A-2 · Works before anything is generated.**
Given no `compose.services.yaml` and no `fga/fga.mod`, when `scripts/up` runs, then it uses `compose.base.yaml` only and skips `fga-init`.
Source: §4.10 "It includes `compose.services.yaml` only when that file exists, and runs `fga-init` only when `fga/fga.mod` exists. So it works from step 1".
Test: A-1's run on a clean checkout, where neither file exists.

**A-3 · The order of `scripts/up`.**
Given a clean checkout, when `scripts/up` runs, then it runs (1) `scripts/secrets-init`, (2) `docker compose up -d --wait postgres openfga` with the base file only, (3) `docker compose up -d --wait` naming every service in `platform/services.txt`, and never names a one-shot container after `--wait`.
Source: §4.10 `scripts/up` steps 1 to 3; "It never names a one-shot container in `--wait`".
Test: `bash -x scripts/up` trace captured by `spike-check`; a grep that no one-shot name (`pg-init`, `kafka-init`, `openfga-migrate`, `fga-init`) follows `--wait`.

**A-4 · `platform/services.txt`.**
Given the repository, then `platform/services.txt` is committed and lists the long-running containers of `compose.base.yaml`, and `scripts/up` reads its `--wait` list from it.
Source: §4.17 P-7 ("Step 1 writes `platform/services.txt`"); §4.10 "The list of long-running services that `--wait` names is `platform/services.txt`, which is committed".
Test: `spike-check` diffs `platform/services.txt` against `docker compose config --services` minus the one-shot containers.

**A-5 · The Compose version is pinned.**
Given `scripts/up`, then it refuses to run under a Docker Compose version other than the one step 1 proves, which is the version recorded in the exit evidence (the host reported v5.5.1 at this run's preflight, 25 Nov 2026, in the run log).
Source: §4.10 "It pins the Compose version that step 1 proves".
Test: `spike-check` runs `scripts/up` with a `docker` shim on `PATH` that reports another version, and expects a non-zero exit before anything starts.

**A-6 · Memory recorded.**
Given the stack is up, then `docker stats --no-stream` output for every container is saved in the exit evidence, with the host's `free -m` before bring-up and after.
Source: §6 step 1 "Done when" ("with memory recorded by `docker stats`") and the stop rule.
Test: `spike-check stats`.

**A-8 · Every long-running container has a health check.**
Given `compose.base.yaml`, then every long-running container defines a `healthcheck`. A product image with no shell or HTTP client (the OTel Collectors) is checked in exec form with a binary it has, or, failing that, by a probe sidecar named in the evidence; the stub `edge-auth` uses `node -e` against its own port.
Source: §6 step 1 ("Every container healthy"), which needs a health state to exist; §4.7 (exec-form checks for distroless images).
Test: `docker compose config --format json | jq` lists a `healthcheck` for each name in `platform/services.txt`.

**A-7 · Restart policy.**
Given `compose.base.yaml`, then every long-running container has `restart: unless-stopped`.
Source: §4.10 "Restart policy. Long-running containers use `restart: unless-stopped`".
Test: `docker compose config --format json | jq` check in `spike-check`.

### B · Secrets

**B-1 · `secrets-init` writes the base secrets once.**
Given an empty `./secrets`, when `scripts/secrets-init` runs, then it writes every file listed in `platform/secrets.base.yaml` (the authority), and a second run changes none of them. It also creates an empty `./generated/fga.env` if there is none. `./secrets` is git-ignored.
Source: §4.10 `scripts/up` step 1 ("reads … the base list from `platform/secrets.base.yaml`. It writes every secret file that does not exist yet … the base file is the authority"; "also creates an **empty** `./generated/fga.env`").
Test: `spike-check secrets` records `sha256sum secrets/*` after each of two runs and compares; `git check-ignore secrets/x`.

**B-2 · Password format.**
Given the secret files, and `platform/secrets.base.yaml` giving each entry a `kind` (`password`, `pem-key`, `certificate`, `config`), then every `password` is alphanumeric and has no trailing newline, and `edge-auth`'s signing key is an Ed25519 private key in PKCS#8 PEM.
Source: §4.10 ("Every password is alphanumeric and written with no trailing newline"; "`edge-auth`'s signing key is an Ed25519 private key in PKCS#8 PEM"); §6 step 1 K-5 ("Secret files have no trailing newline").
Test: `spike-check secrets`: the last byte of each password file is not `\n`; the content matches `^[A-Za-z0-9]+$`; `openssl pkey -in <key> -noout -text` names ED25519.

**B-3 · Kong's certificate.**
Given no certificate in `./secrets`, when `secrets-init` runs, then it writes a self-signed certificate and key whose subject marks it as self-signed.
Source: §4.10 `secrets-init` list ("a self-signed TLS certificate and key for Kong, when none exists … The generated certificate's subject marks it as self-signed").
Test: `openssl x509 -noout -subject` contains `self-signed`.

**B-4 · File permissions.**
Given `./secrets`, then the directory is mode `0700`, each file `0444`, and Compose mounts into each container only the files it declares.
Source: §4.12b "Secret files (R6 design M-9)".
Test: `stat -c %a`; `docker compose config` lists each container's `secrets:`; `spike-check` asserts no container bind-mounts the whole directory.

**B-5 · Products read secrets from files.**
Given the stack, then Keycloak, OpenFGA and Kong's certificate key are read from mounted files. A product that cannot read a file gets a config file rendered by `secrets-init` and mounted as a secret; OpenFGA's `/etc/openfga/config.yaml` is the known case. A non-root container can read its mounted secret files.
Source: §6 step 1 K-6 ("Off-the-shelf products (Keycloak, OpenFGA, Kong's certificate key) read their secrets from files, and a non-root container can read its mounted secret files"); §4.12b ("OpenFGA's `/etc/openfga/config.yaml` … is the known case").
Test: the products are healthy with their secrets mounted; a stand-in container run as uid 65532 can `cat /run/secrets/<file>`.

**B-6 · No secret in any container's environment or command.**
Given the stack, then no container in `compose.base.yaml`, including the one-shot containers, holds the value of any file in `./secrets` in its environment or its command. That covers the Postgres superuser password, Grafana's admin password, Kafka's SCRAM passwords and the Connect worker's own SASL passwords.
Source: M0013 Decision ("Secrets come from files … They are never passed in environment variables"); §4.10 Kafka step 1 ("never appear in the container's command or environment, or in `docker inspect` (M0013)").
Test: `spike-check secrets` greps `docker inspect` (`Config.Env`, `Config.Cmd`, `Config.Entrypoint`, `Config.Healthcheck`) of every container, running or exited, for the value of every file in `./secrets`, and expects no match.

### C · Postgres

**C-1 · Postgres settings.**
Given the stack, then one `postgres:18` container, pinned by digest, runs with `wal_level=logical`, `max_replication_slots=16`, `max_wal_senders=16` and `max_slot_wal_keep_size=10GB`, written as fixed constants in `compose.base.yaml`.
Source: §4.3 first bullet.
Test: `psql -c 'show wal_level'` and the three others.

**C-2 · `pg-init` and the base SQL.**
Given the stack, when `pg-init` runs (on every `scripts/up`), then `pg/init.base.sql` creates the Keycloak, OpenFGA and `monitor` databases and roles if missing, sets their passwords from secret files on every run, puts `monitor` in `pg_monitor`, and revokes `CONNECT` from `PUBLIC` on `postgres`, Keycloak and OpenFGA. `openfga-migrate` and `keycloak` depend on `pg-init`.
Source: §6 step 1 ("`pg-init` for the Keycloak and OpenFGA databases"); §4.3 "Two `pg-init` containers" first bullet; "`pg-init` also creates a `monitor` login role in `pg_monitor`"; "`init.base.sql` revokes `CONNECT` from `PUBLIC`".
Test: A-1's second run leaves `\l` and `\du` unchanged; `has_database_privilege('public', <db>, 'connect')` is false for the three.

**C-3 · `pg_hba.conf` allowlist.**
Given the stack, then the hand-written base `pg_hba.conf` holds the superuser line `host all postgres samenet scram-sha-256`, one line per base database and role pair, and ends with `include_dir 'hba.d'`; the `pg/hba.d` directory (committed with `.gitkeep`) is mounted, not a file; there is no `host replication all` line.
Source: §4.3 "`pg_hba.conf` is an allowlist" bullets 1, 2 and 6.
Test: `spike-check pg` checks that `pg_hba_file_rules` (as the superuser) holds the base pairs and nothing for `replication all`, that `include_dir 'hba.d'` is the last line of the file, and that `docker inspect postgres` shows `pg/hba.d` mounted as a directory; the K-3 fixture (section 2a) adds its line in `pg/hba.d/` and `pg_reload_conf()` makes it work on the running server.

**C-4 · `openfga-migrate`.**
Given the stack, then `openfga` depends on `openfga-migrate`, which depends on `pg-init`, and OpenFGA starts healthy on its own database.
Source: §6 step 1 ("`openfga-migrate`"); §4.10 `scripts/up` step 2 ("`openfga-migrate` is a dependency of `openfga`"); §4.3 ("`openfga-migrate` and `keycloak` depend on it").
Test: `docker compose config` dependency check; OpenFGA's health check passes.

### D · Kafka and Connect

**D-1 · Kafka start script and settings.**
Given the stack, then `apache/kafka` 4.4 (by digest) runs `kafka/start.sh`, which reads SCRAM and JAAS passwords from `/run/secrets` at run time, renders `server.properties` from a committed template, runs `kafka-storage.sh format --ignore-formatted` with `--add-scram` for `admin`, `connect` and `connect-producer` and a cluster id kept on the data volume, then starts the broker with the design-level settings of §4.10: combined KRaft, `CONTROLLER://127.0.0.1:9093`, `SASL_PLAINTEXT://:9092` advertised as `kafka:9092`, SCRAM-SHA-512 between brokers, `StandardAuthorizer` with `super.users=User:admin;User:ANONYMOUS`, internal topics at replication factor 1, `auto.create.topics.enable=false`. Its health check runs `kafka-broker-api-versions.sh` with an admin client config.
Source: §6 step 1 ("the Kafka format"); §4.10 "Kafka (`apache/kafka` 4.4)" steps 1 to 4 and settings; §4.13; M0007 (single node, no ZooKeeper).
Test: healthy after A-1; `docker inspect kafka` shows no password in `Cmd` or `Env`; A-1's second run does not reformat (cluster id unchanged).

**D-2 · `kafka-init` with the full ACL set.**
Given the stack, when `kafka-init` runs as `admin` from the pinned `apache/kafka` image, then it creates, idempotently: `connect`'s ACLs on its internal topics and group; `connect-producer` write on the prefixes `ev.`, `audit.` and `cmd.`; `svc-collector` read on consumer-group offsets; one test topic, `ev.spike.example` with 3 partitions; one read-only test principal, `svc-spike`, with read on that topic and its own group prefix only. It also creates the SCRAM users `svc-collector` and `svc-spike` (§4.10 "Users: `svc-*`"), and `kafka-init` depends on `kafka` being healthy.
Source: §6 step 1 ("`kafka-init` with the full ACL set from 4.10 plus one test topic and one read-only test principal"); §4.10 "`kafka-init` signs in as `admin` and creates three things"; §4.2 "Only Kafka Connect can produce, in two layers"; §4.10 Logs ("`svc-collector`, with read on consumer group offsets").
Test: `kafka-acls.sh --list` output compared with an expected file in `spike-check`. The names `spike` and `svc-spike` are this spec's choice for the test fixtures.

**D-3 · `connect` waits for `kafka-init`.**
Given `compose.base.yaml`, then `connect` depends on `kafka-init` with `condition: service_completed_successfully`.
Source: §4.17 P-1 (the step 1 half; the `edge-auth` half is step 5).
Test: `docker compose config` check.

**D-4 · The Connect worker.**
Given the stack, then `quay.io/debezium/connect:3.7` (by digest) runs on `data` only, with `config.providers=dir` (`DirectoryConfigProvider`), the worker's own SASL passwords for `connect` and `connect-producer` read from `/run/secrets` (through `${dir:/run/secrets:…}` in the worker config or a start script, never `CONNECT_*` environment values; B-6), the worker as `connect`, `producer.*` as `connect-producer`, `consumer.*` and `admin.*` as `connect`, internal topics `connect-configs`, `connect-offsets` and `connect-status` at replication factor 1, `connector.client.config.override.policy=None`, and very high `producer.delivery.timeout.ms` and retries. Its health check calls `GET /connectors`.
Source: §4.10 "Kafka Connect" bullets; §4.14 "Kafka down while Connect runs"; §4.12 (`data` only).
Test: healthy after A-1; `GET /connector-plugins` lists the Postgres connector; worker config grep in `spike-check`.

### E · Keycloak

**E-1 · A hand-written realm.**
Given the stack, then Keycloak (by digest, on its own database from C-2) imports a hand-written realm that sets the five things of §4.6: an audience mapper putting the edge client in `aud`; `organization` as a default client scope; "Add organization attributes" on the Organization Membership mapper; `at+jwt` for each client; a `client_id` claim mapper. It holds one organisation with a fixed `tenant_id` attribute and one test user in it. The test user's password is not in the committed realm: `spike-check` sets it with `kcadm.sh` from a secret file it writes under the B-2 rules.
Source: §6 step 1 ("a hand-written realm"; K-4 "set by step 1's hand-written realm"); §4.6 "Keycloak realm as code … sets five things"; §4.4 (tenant id owned by the platform, set as an organisation attribute); M0014.
Test: see K-4.

**E-2 · Keycloak's networks.**
Given `compose.base.yaml`, then Keycloak is on the networks §4.12 gives it and no others.
Source: §4.17 P-6 ("Keycloak's networks are as 4.12 says"); §4.12 table.
Test: `docker inspect keycloak --format '{{json .NetworkSettings.Networks}}'` shows `idp` only.
Reading note: §6's K-6 text still says "Keycloak on `idp` and `edge`", and §3.2 draws it in "networks: edge and idp". P-6 rules that 4.12 wins and K-6 is "corrected to match", so this spec reads §6 as Keycloak on `idp`, and K-6 probes it there.

### F · Kong and the stub `edge-auth`

**F-1 · Kong 3.9 DB-less.**
Given the stack, then Kong 3.9.x open source (by digest) runs DB-less from a hand-written `kong/kong.yaml`, with the admin API off, TLS from the mounted certificate (B-3), `untrusted_lua=sandbox` and `untrusted_lua_sandbox_requires=resty.http`, and publishes 443 as the only outside port.
Source: R-0 option A (§1.3, accepted 25 Nov 2026); §4.6 first bullet and the `untrusted_lua` bullet; §4.12 (`edge`: "443 is the only port published to the outside").
Test: `curl -k https://localhost/` answers; nothing listens on the admin port; `docker port kong` lists only 443.

**F-2 · The stub `edge-auth`.**
Given the stack, then a stub `edge-auth` in plain Node, run as a mounted script on a `node:26@sha256:…` image (no `build:`, so K-6d holds), on `services` and `idp`, answers `POST /v1/authorize` with 200 and the headers `x-chassis-internal-token`, `x-chassis-correlation-id` and `x-chassis-budget-ms` when the body carries an `authorization` value it accepts, and with a 401 Problem body otherwise. It records each body it received, so K-1 can check it.
Source: §6 step 1 ("a stub `edge-auth` in plain Node"); §4.6 (`/v1/authorize` contract, body `{ authorization, route, method, path }`; header names with R-1's `chassis` prefix); §4.12 (`edge-auth` on `idp` and `services`).
Test: K-1.

**K-1 · Header strip, rate limit, then the call.**
Given a test route on Kong to a stand-in echo upstream, when a client sends a request with `Authorization`, `Cookie`, `x-chassis-internal-token`, and the forwarded-identity headers `X-Forwarded-User`, `X-Remote-User` and `X-Forwarded-For`, then:
(a) the `pre-function` (access phase) removes all of them before proxying, and puts the token in `kong.ctx.shared`;
(b) `rate-limiting` (local mode) runs after it and limits by the real client address. The test sends through the **published port 443** from two sources off the host, each with its own LAN address (Harry's laptop `HarrySurface` is one; the second is open question 5). For each, it records the address Kong sees (`$remote_addr`, returned by the echo upstream as `X-Real-IP`). It passes only if those are the sources' real LAN addresses, the two get separate limits, and a forged `X-Forwarded-For` does not change the bucket. If only one off-host source is available, (b) records the address Kong sees for it, checks the forged-header case, and the two-bucket part is marked **not run** in the evidence, never passed. If no off-host source is available (an unattended run), all of (b) is **not run**: that is a gap for G1, not a K-1 failure, and does not trip the stop rule. `spike-check k1 --from <label>` is the part a person runs from an off-host device;
(c) the `post-function` then calls `POST http://edge-auth:8080/v1/authorize` through `resty.http` under the sandbox, with a 2 s timeout and the body `{ authorization, route, method, path }`; a stub told to wait 3 s gives the client 503;
(d) on 200 the upstream receives `Authorization: Bearer <x-chassis-internal-token>`, `x-chassis-correlation-id` and `x-chassis-budget-ms` with the stub's values, and none of the client's values: no `Cookie`, `X-Forwarded-User` or `X-Remote-User`, no client `x-chassis-internal-token`, and no forged `X-Forwarded-For` entry. Kong writes its own `X-Forwarded-For` and `X-Real-IP` on the proxied request; those must hold only the real client address. On a non-200 the client gets the stub's status and Problem body; if the call itself fails, 503;
(e) a request over the limit never reaches the stub.
Source: §6 step 1 K-1; §4.6 `pre-function` bullets; R-0; S1 note "K-1, proved in step 1"; §5 row 1.
Test: `spike-check k1`, using the echo upstream's view of the headers and the stub's recorded bodies. **A K-1 failure triggers the stop rule.**

**K-2 · Unhealthy upstream out of service.**
Given a Kong upstream with two stand-in targets, active health checks on `/readyz` and passive checks on 5xx, when one target starts failing `/readyz`, then Kong stops sending it traffic, and sends it traffic again when it recovers.
Source: §6 step 1 K-2; §4.6 "Kong's upstream checks are active on `/readyz` and passive on 5xx (… proved in K-2)"; §5 row 26.
Test: `spike-check k2` flips one target's `/readyz` and counts which target answers 20 requests, before, during and after.

### G · Outbox and Connect (K-3)

**K-3 · A row delivered with every header.**
Given a hand-made test database `spike` with the `chassis_outbox` and `chassis_heartbeat` tables, the publication and the grants of §4.2 run as `spike_owner`, the `spike_cdc` role as §4.3 describes it, and the connector `spike/connect-spike.json` rendered from the §4.2 JSON with `<svc>` = `<db>` = `spike` and no declared command targets (so `isMine` is `^(ev\.spike\..+|audit\.spike)$`, without the `cmd` alternative, as §6 step 7 says the generator will do), when one outbox row is inserted with every `ce_*` column set, including `ce_authclaims`, then a record arrives on its topic whose:
(a) key is the plain string `aggregateid`;
(b) value is the plain JSON payload, with no schema envelope;
(c) headers carry every `ce_*` column (`ce_id` from `id`, `ce_type` from `type`), `ce_specversion: 1.0`, `content-type: application/json`, and exactly one `ce_source` header, `spike`, stamped by the connector.
Source: §6 step 1 K-3; §4.2 table DDL, connector JSON, and "Step 1 checks the exact rendering of the header values, as finding K-3"; §5 row 12; M0010.
Test: `spike-check k3` consumes as `admin` with `kafka-console-consumer.sh --property print.key=true --property print.headers=true` and compares each header with the row.

**K-3b · Foreign topics are dropped.**
Given the K-3 connector, when one outbox row names `ev.other.example` and another names `connect-configs`, then neither reaches any topic, and the next valid row is still delivered.
Source: §6 step 1 K-3 ("A row naming another service's topic, or `connect-configs`, is dropped"); §4.2 "Only outbox records are routed".
Test: `spike-check k3` compares the end offsets of `ev.other.example` (created for the test) and `connect-configs` before and after, then checks the valid row arrives.

**K-3c · The heartbeat moves the slot.**
Given the `spike` database is quiet while another database on the server writes WAL, when two heartbeat intervals pass, then `confirmed_flush_lsn` of slot `cdc_spike` advances.
Source: §6 step 1 K-3 ("The heartbeat moves the slot on a quiet database"); §4.2 "Heartbeat (R2-D6)".
Test: `spike-check k3` samples `pg_replication_slots` before and after. If the 60 s interval is lowered in the test copy of the connector to keep the check short, the evidence says so.

**K-3d · A re-snapshot in `seq` order.**
Given several outbox rows with one `aggregateid` (so they share a partition), when the connector is stopped, its offsets deleted and it is resumed (the §4.2 recovery steps 1, 3 and 4), then the rows are published again in `seq` order.
Source: §6 step 1 K-3 ("A re-snapshot comes out in `seq` order"); §4.2 `snapshot.select.statement.overrides`; §5 row 10.
Test: `spike-check k3` checks the `ce_id` order on the topic after the re-snapshot.

### H · Reading events (K-5)

**K-5 · A read-only Node 26 consumer.**
Given the K-3 record, when a script using `@platformatic/kafka` 2.19 on Node 26 (in a `node:26` container on `services`) signs in as `svc-spike`, then it reads the record with its key and every header; and when the same principal tries to produce to `ev.spike.example`, then the broker refuses with an authorization error.
Source: §6 step 1 K-5; §4.13 (`@platformatic/kafka` 2.19, Node 26); §4.2 ("Each service's principal … may only read its declared topics").
Test: `spike-check k5` runs a consume script and a produce script and checks both outputs.

**K-5b · The controller port is closed.**
Given a stand-in container on `services`, when it connects to `kafka:9093`, then the connection fails.
Source: §6 step 1 K-5 ("A container on `services` cannot reach port 9093"); §4.10 (`CONTROLLER://127.0.0.1:9093`).
Test: `spike-check k5` runs `nc -z -w2 kafka 9093` from a stand-in and expects failure, and `nc -z -w2 kafka 9092` from the same stand-in and expects success, so a name or network fault can't pass it.

### I · Telemetry

**I-1 · Collectors and store.**
Given the stack, then an OTel Collector (on `services` and `ops`, non-root, `cap_drop: [ALL]`, no host mounts) has no host mounts except its own config file, receives OTLP and fluent-forward, the latter published on `127.0.0.1:24224` only, and sends to one `grafana/otel-lgtm` container; a host-metrics Collector runs on `ops` only, non-root, with no capabilities and a uid no other container uses, and without the host's `/proc`, a Docker socket, container logs or `./secrets`. The OTel Collector and otel-lgtm use Docker's `local` log driver; the host-metrics Collector uses `fluentd` like every other container (§4.10 exempts only those two).
Source: §6 step 1 K-6 (the Collector rules); R-9 (§1.3); §4.9; §4.10 "Logs and the slot alert" bullets; §4.12 `ops` row; M0016.
Test: `docker inspect` checks in `spike-check telemetry`.

**I-2 · Container output through the `fluentd` driver.**
Given the base containers other than the Collectors and otel-lgtm, then each uses the `fluentd` log driver to `127.0.0.1:24224` with `fluentd-async: "true"`, `mode: non-blocking` and a buffer; and when a stand-in container is started while the Collector is stopped, then it starts, and its lines reach otel-lgtm after the Collector is started again. The stand-in keeps running until the marker is found.
Source: §6 step 1 K-5 ("A container started while the Collector is stopped still starts, and its lines arrive later"); §4.10 "Container output instead travels through Docker's `fluentd` log driver".
Test: `spike-check telemetry` stops the Collector, runs a stand-in that prints a marker, starts the Collector, and queries Loki in otel-lgtm for the marker within 180 s, to allow for the driver's retry backoff.

**I-3 · otel-lgtm retention and volume.**
Given the stack, then otel-lgtm keeps its data on a named volume, with metric retention of 35 days set by overriding the bundled Prometheus's start flag, and logs and traces kept 7 days; data written before a container recreate is still there after it.
Source: §4.9 ("Step 1 checks that the volume survives a container recreate").
Test: `spike-check telemetry` reads `--storage.tsdb.retention.time` from Prometheus's `/api/v1/status/flags` (expects `35d`), writes a marker metric, runs `docker compose up -d --force-recreate otel-lgtm`, and queries it.

**I-4 · Grafana is local only.**
Given the stack, then Grafana is published only on `127.0.0.1` on the host, anonymous login is off, and its admin password is a secret file from `secrets-init`.
Source: §4.12 `ops` row; §4.14 "Grafana and rules".
Test: `docker port`; an anonymous `curl 127.0.0.1:<port>/api/org` returns 401.

### J · Networks and hardening (K-6)

**J-1 · The five networks.**
Given `compose.base.yaml`, then the networks `edge`, `idp`, `services`, `data` and `ops` exist, with members as §4.12's table for the containers that exist in step 1; `idp` and `data` are `internal: true`; Postgres and Kafka are on both `services` and `data`; Connect is on `data` only.
Source: §6 step 1 ("on the networks in 4.12"); §4.12; §4.12b ("`idp` and `data` are `internal: true` networks"); §3.2 note under the diagram.
Test: `spike-check net` runs before the overlay (section 2a) is applied, and compares `docker network inspect` members with an expected table of base containers.

**K-6 · Connect's REST API is unreachable.**
Given the stack, when each long-running container that is on `services` or `ops` **and not on `data`** (Kong, the stub `edge-auth`, OpenFGA, both Collectors, otel-lgtm), a stand-in container on `services`, and Keycloak try to open port 8083 on `connect`, then each attempt fails. Postgres and Kafka are excluded because §4.12 puts them on `data` with Connect; §4.12's "no service can reach it" is about containers outside `data`, and that is how this spec reads §6's "no container on `services` or `ops`".
Source: §6 step 1 K-6; §4.12 table (`data` members) and "Kafka Connect's REST API is unauthenticated … no service can reach it"; §3.2 note.
Test: `spike-check k6` builds its list as "on `services` or `ops`, not on `data`" from `docker network inspect`, and probes each with `docker run --network container:<name>` and a small probe image, so products without a shell can be tested. Each probe tries both the name `connect` and Connect's `data` address from `docker inspect`, so a failed name lookup can't pass it. A positive control, the same probe from `kafka-init`'s network on `data`, must reach 8083.

**K-6b · Collectors hold nothing extra.**
Given the two Collectors, then neither mounts a Docker socket, `/var/lib/docker/containers` or `./secrets`, and `docker inspect` shows `CapAdd` empty for both.
Source: §6 step 1 K-6; §4.10 "No Collector reads host files".
Test: `spike-check k6`.

**K-6c · Hardening on every base container.**
Given `compose.base.yaml`, then each off-the-shelf container has `cap_drop: [ALL]` and an explicit `cap_add` list recorded in the file with a comment per product, and no long-running container can open a raw socket.
Source: §4.12b ("The hand-written base file does the same for each off-the-shelf container … recorded in step 1"; "K-6 checks every long-running container: none can open a raw socket").
Test: `spike-check k6` lists `CapAdd` from `docker inspect`, and expects `NET_RAW` absent from every long-running container's bounding set (`CapBnd` in `/proc/1/status`, read through `docker run --pid container:<name>`).

**K-6d · Images by digest.**
Given `compose.base.yaml`, then every `image:` is pinned by `@sha256:` digest.
Source: §6 step 1 K-6 ("Base images are pinned by digest"); §4.3 ("named by digest like every base image (M0027)").
Test: `docker compose config --images | grep -v '@sha256:'` prints nothing.

### K · Tokens (K-4)

**K-4 · The Keycloak token.**
Given the E-1 realm, when the test user signs in with the edge client, then the access token's header has `typ: at+jwt`, and its claims hold the edge client in `aud`, `client_id`, and `tenant_id` equal to the organisation's attribute.
Source: §6 step 1 K-4; §4.6 five settings; §5 row 4.
Test: `spike-check k4` gets a token from the token endpoint from a container on `idp` and decodes it with `jq`.

### Q · The check itself

**Q-1 · One check command.**
Given the stack, when `scripts/spike-check` runs, then it runs every test above in order, prints PASS or FAIL per requirement id with its raw evidence, and exits non-zero if any fails. Its full output is what `exit-evidence.md` holds.
Source: `docs/process/overnight-project-instructions.md` stage 6 ("Run the epic's exit criterion as a command").
Test: itself.

### 2a · Where the test fixtures live

§6 puts only the test topic and the read-only test principal in `kafka-init`, so only those are in the committed base: `ev.spike.example` and `svc-spike` in `kafka-init`, and the `svc-spike` SCRAM password in `platform/secrets.base.yaml`. Everything else the checks need is a **test-only overlay**, never loaded by `scripts/up`:

- `spike/compose.spike.yaml`: the echo upstream and the two K-2 targets (on `node:26@sha256:…` with mounted scripts), the stand-in and probe containers, and a `spike-init` one-shot that creates the `spike` database, `spike_owner` and `spike_cdc` (passwords from secret files that `spike-check` writes into `./secrets` under the same rules as B-2), the §4.2 tables, publication and grants. It also extends `connect` with the `spike_cdc` secret.
- `spike/hba-spike.conf`, copied by `spike-check` into `pg/hba.d/` (git-ignored there), followed by `pg_reload_conf()`.
- Kong's test routes and upstream for K-1 and K-2 are in the hand-written `kong/kong.yaml`, because Kong is DB-less and reads only that file. They point at the overlay's echo and target containers, and go when step 5's generator takes over `kong.yaml` (§4.10). Until the overlay is up, those routes answer 502 or 503, which A-1 doesn't test.
- `spike/connect-spike.json`: the rendered connector.

`spike-check` runs A-1 (twice, base only) first, then applies the overlay, so the overlay can't hide a duplicate. Overlay images are pinned by digest too. `platform/services.txt` lists base containers only.

## 3. Traceability matrix

Every item that §5 and §6 give step 1, and every ruling or punch-list item that names step 1.

| Item | What it asks of step 1 | Requirement |
|---|---|---|
| §6 "every container healthy … twice … `docker stats`" | Bring-up exit | A-1, A-2, A-3, A-6, A-8 |
| K-1 (§6; §5 row 1) | Strip, rate limit, call the stub | K-1, F-1, F-2 |
| K-2 (§6; §5 row 26) | Unhealthy upstream out of service | K-2 |
| K-3 (§6; §5 rows 10 and 12) | Outbox, headers, filter, heartbeat, re-snapshot | K-3, K-3b, K-3c, K-3d |
| K-4 (§6; §5 row 4) | Token claims from the hand-written realm | K-4, E-1 |
| K-5 (§6) | Node 26 reader that can't produce; 9093 closed; Collector down; no trailing newline | K-5, K-5b, I-2, B-2 |
| K-6 (§6) | 8083 closed; Collectors' mounts and capabilities; digests; secrets from files | K-6, K-6b, K-6c, K-6d, B-5 |
| Stop rule (§6) | Host can't carry it, or K-1 fails | A-6, K-1, section 4 |
| R-0 (§1.3, blocks step 1) | Kong 3.9.x with `pre-function` and `post-function` | F-1, K-1 |
| R-9 (§1.3, blocks step 1) | otel-lgtm behind the Collector | I-1, I-3 |
| R-1 (§1.3, prefix blocks step 1) | The `chassis` prefix | F-2 (`x-chassis-*`), K-3 (`chassis_outbox`, `chassis_heartbeat`) |
| P-1 (§4.17, steps 1 and 5) | `connect` depends on `kafka-init`. The other half, "`edge-auth` (the stub, then the real one) depends on `keycloak-init`", can't be met in step 1, because `keycloak-init` first exists in step 5 (§6 step 1: "step 5's `keycloak-init` takes over"); the stub's dependency is added when step 5 adds `keycloak-init` | D-3 |
| P-6 (§4.17, step 1) | Keycloak's networks as 4.12 | E-2 |
| P-7 (§4.17, steps 1 and 5) | Step 1 writes `platform/services.txt` | A-4 |
| M0003 (§6 "Implements") | Compose | A-1, A-3, A-5, A-7 |
| M0006 | Kong | F-1, K-1, K-2 |
| M0007 | Kafka, one node, KRaft | D-1, D-2, K-5 |
| M0010 | Outbox through Debezium | D-4, K-3 to K-3d |
| M0014 | Keycloak | E-1, K-4 |
| M0016 | OpenTelemetry, OTLP to a Collector | I-1, I-2 |
| §6 "`scripts/secrets-init`" | Secrets | B-1 to B-5 |
| M0013 (master constraint, not in §6 "Implements") | No secret in the environment | B-6, D-1, D-4 |
| §6 "`pg-init` for the Keycloak and OpenFGA databases", "`openfga-migrate`" | Postgres | C-1 to C-4 |
| §6 "the Kafka format", "`kafka-init` with the full ACL set" | Kafka and Connect | D-1, D-2, D-4 |
| §6 "on the networks in 4.12" | Networks | J-1 |
| §4.9 ("Step 1 checks that the volume survives"); §4.10 `compose.base.yaml` list and §4.12 `ops` | otel-lgtm volume; Grafana placement | I-3, I-4 |

Out of step on purpose: P-2 to P-5 and P-8 to P-15; the generator; `keycloak-init`, `deploy/tenants.yaml` and `edge-auth/clients.json` (step 5); `fga-init` (runs only when `fga/fga.mod` exists, step 8); `pg-init-services` and the services' `hba.d/services.conf` (step 6); generated Kong routes (step 5); the `sqlquery` slot receiver and alert rules (steps 7 and 9); the hash labels and `scripts/compose` (open question 1).

## 4. Stop rule and gate G1

- **Stop rule** (§6 step 1). If the stack can't reach healthy on the host for lack of memory, or `docker stats` with the host's existing load shows it can't carry the containers, or K-1 fails, the run stops step 1 and parks for Harry. HANDOFF "Concerns" 2: if K-1 fails, the option to bring is R-0 option B (Caddy `forward_auth`), not more Lua.
- **G1** (overnight-project-instructions.md "Always park"). When `scripts/spike-check` passes, the run records the evidence and parks for Harry's go or no-go. R-9 says "revisit after step 1", so the evidence includes otel-lgtm's memory.

## 5. Open questions

The sources don't answer these, and no requirement guesses them.

1. **Hash labels in step 1.** §4.6 says `scripts/up` hashes every bind-mounted file named in `compose.base.yaml` into labels, and that `scripts/compose` wraps `docker compose`. Neither §6 step 1 nor the punch list gives these a step, and P-4 (their `:?` form) is step 6. Are they step 1, or the step that first changes a mounted file?
2. **What "cannot carry" means.** The stop rule gives no number. At this run's preflight on 25 Nov 2026 (run log) the host had 15.9 GB, about 7.4 GB available, and 42 other containers running. Is there a memory ceiling for the platform, or does Harry judge it at G1 from `docker stats`?
3. **The systemd unit.** §4.10 says a systemd unit runs `scripts/up` after a reboot, but no step names it. It is left out of step 1.
4. **Port clashes on a shared host.** 443 and `127.0.0.1:24224` may already be taken on `harry-msi-server`, which runs other stacks. The sources assume a host for Setpiece alone. If they are taken, may the spike publish on other ports?
5. **A second off-host source for K-1 (b).** Proving that two clients get separate rate-limit buckets needs two sources off the host with their own LAN addresses. `HarrySurface` is one. Which device is the second, or is a secondary LAN address on one of them acceptable? Traffic from the host itself or from another container reaches Kong from a bridge address, so it can't stand in.
