# Phase 1 exit evidence (cloud session, 7 Dec 2026)

Output of `scripts/cloud-dockerd` then `scripts/spike-check all` from a clean checkout in a Claude cloud session, followed by a rerun of the `k2` group after the K-2-passive-out bound was corrected (see 01-03-SUMMARY.md, finding). Secrets and tokens are redacted by the runner. The host run (PLAT-02) is in host-stats.txt once Harry runs it (HARRY-ACTIONS.md).

```text
HOST-TOOLS bash=/usr/bin/bash
HOST-TOOLS curl=/usr/bin/curl
HOST-TOOLS openssl=/usr/bin/openssl
HOST-TOOLS awk=/usr/bin/awk
HOST-TOOLS jq=/usr/bin/jq
HOST-TOOLS docker=/usr/bin/docker
== group probe
DOCKER_VERSION: 29.9.3
COMPOSE_VERSION: 5.7.1
KERNEL: 6.18.44-fc-v1300
CPUS: 4
               total        used        free      shared  buff/cache   available
Mem:           16087        3447         642          60       12388       12640
Swap:              0           0           0
RUNNING_CONTAINERS: 12
NETWORKS: 8
DAEMON_JSON: {"registry-mirrors":["https://mirror.gcr.io"]}
SHELLCHECK: /usr/bin/shellcheck
HOST_IPV4: 192.0.2.2 172.17.0.1 172.18.0.1 172.19.0.1 172.20.0.1 172.21.0.1 172.22.0.1 
PORT 443 free
PORT 24224 free
PORT 3000 free
PORTS: kong=443 fluent=24224 grafana=3000
== group static
PASS S-shellcheck shellcheck -x on every script
PASS S-node-check node --check on every tracked .mjs
    | 9 files
PASS S-config compose config parses, base and base plus overlay
PASS K-6d every image in base plus overlay is pinned by digest
    | node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | openfga/openfga@sha256:2a1b4ef95f2f27e6d420f11cf14390b4f537e699de8d18b6a07d8b355e11cf02
    | quay.io/keycloak/keycloak@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3
    | node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | otel/opentelemetry-collector-contrib@sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f
    | apache/kafka@sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f
    | postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
    | openfga/openfga@sha256:2a1b4ef95f2f27e6d420f11cf14390b4f537e699de8d18b6a07d8b355e11cf02
    | postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
    | node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | grafana/otel-lgtm@sha256:79dbbe04d810bfe93fd0310610a1643ba4ed420e7432143a810e71e9cba2541e
    | node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
    | apache/kafka@sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f
    | kong@sha256:e9b87ddd0e6087792586e2cbba5ce91eadcbdd3d3673249aa4606f7207408c0d
    | otel/opentelemetry-collector-contrib@sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f
    | apache/kafka@sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f
    | quay.io/debezium/connect@sha256:b9b983eda59570c526ddffa86ff73e56c53180d2676158ba5a5184cfd1b59a79
PASS A-4 platform/services.txt lists exactly the base's long-running services
PASS A-7 every long-running service has restart: unless-stopped
    | kong restart=unless-stopped
    | edge-auth restart=unless-stopped
    | postgres restart=unless-stopped
    | openfga restart=unless-stopped
    | kafka restart=unless-stopped
    | connect restart=unless-stopped
    | keycloak restart=unless-stopped
    | otel-collector restart=unless-stopped
    | otel-hostmetrics restart=unless-stopped
    | otel-collector-health restart=unless-stopped
    | otel-hostmetrics-health restart=unless-stopped
    | otel-lgtm restart=unless-stopped
PASS A-8 every long-running service has a health check
    | kong healthcheck
    | edge-auth healthcheck
    | postgres healthcheck
    | openfga healthcheck
    | kafka healthcheck
    | connect healthcheck
    | keycloak healthcheck
    | otel-collector healthcheck by otel-collector-health sidecar
    | otel-hostmetrics healthcheck by otel-hostmetrics-health sidecar
    | otel-collector-health healthcheck
    | otel-hostmetrics-health healthcheck
    | otel-lgtm healthcheck
    | one-shot: kafka-init
    | one-shot: openfga-migrate
    | one-shot: pg-init
PASS K-6c-static-otel-hostmetrics cap_drop ALL and a stated cap_add for otel-hostmetrics
    | otel-hostmetrics cap_drop=["ALL"]     # cap_add: none
PASS K-6c-static-kafka cap_drop ALL and a stated cap_add for kafka
    | kafka cap_drop=["ALL"]     # cap_add: none - runs as appuser on unprivileged ports
PASS K-6c-static-kafka-init cap_drop ALL and a stated cap_add for kafka-init
    | kafka-init cap_drop=["ALL"]     # cap_add: none
PASS K-6c-static-connect cap_drop ALL and a stated cap_add for connect
    | connect cap_drop=["ALL"]     # cap_add: none
PASS K-6c-static-edge-auth cap_drop ALL and a stated cap_add for edge-auth
    | edge-auth cap_drop=["ALL"]     # cap_add: none - plain Node on 8080
PASS K-6c-static-postgres cap_drop ALL and a stated cap_add for postgres
    | postgres cap_drop=["ALL"]     cap_add: [CHOWN, SETUID, SETGID, DAC_OVERRIDE, FOWNER]
PASS K-6c-static-pg-init cap_drop ALL and a stated cap_add for pg-init
    | pg-init cap_drop=["ALL"]     # cap_add: none - psql client only
PASS K-6c-static-openfga-migrate cap_drop ALL and a stated cap_add for openfga-migrate
    | openfga-migrate cap_drop=["ALL"]     # cap_add: none
PASS K-6c-static-openfga cap_drop ALL and a stated cap_add for openfga
    | openfga cap_drop=["ALL"]     # cap_add: none
PASS K-6c-static-otel-collector cap_drop ALL and a stated cap_add for otel-collector
    | otel-collector cap_drop=["ALL"]     # cap_add: none - runs as the image's uid 10001
PASS K-6c-static-kong cap_drop ALL and a stated cap_add for kong
    | kong cap_drop=["ALL"]     # cap_add: none - Kong listens on 8443 inside the container, no privileged port
PASS K-6c-static-otel-lgtm cap_drop ALL and a stated cap_add for otel-lgtm
    | otel-lgtm cap_drop=["ALL"]     # cap_add: none
PASS K-6c-static-otel-hostmetrics-health cap_drop ALL and a stated cap_add for otel-hostmetrics-health
    | otel-hostmetrics-health cap_drop=["ALL"]     # cap_add: none
PASS K-6c-static-keycloak cap_drop ALL and a stated cap_add for keycloak
    | keycloak cap_drop=["ALL"]     # cap_add: none
PASS K-6c-static-otel-collector-health cap_drop ALL and a stated cap_add for otel-collector-health
    | otel-collector-health cap_drop=["ALL"]     # cap_add: none
PASS B-4-static no service mounts the whole secrets folder
PASS X-exec every script run by path is executable and committed 100755
    | scripts/spike-check 100755 x
    | scripts/secrets-init 100755 x
    | scripts/up 100755 x
    | scripts/down 100755 x
    | scripts/cloud-dockerd untracked x
    | spike/spike-init.sh 100755 x
    | spike/kafka-init.spike.sh 100755 x
    | kafka/start.sh 100755 x
    | kafka/init.base.sh 100755 x
    | pg/pg-init.sh 100755 x
PASS B-1-files secrets-init writes every entry of platform/secrets.base.yaml
PASS B-1-once a second secrets-init run changes no file
PASS B-1-fga-env generated/fga.env exists and is empty
PASS B-1-ignored ./secrets and ./generated are git-ignored
PASS B-2 passwords alphanumeric, keys Ed25519, no trailing newline
    | edge_auth_signing_key (pem-key) checked
    | kong_tls (certificate) checked
    | postgres_password (password) checked
    | keycloak_db_password (password) checked
    | openfga_db_password (password) checked
    | monitor_db_password (password) checked
    | openfga_preshared_key (password) checked
    | openfga_config (config) checked
    | kafka_admin (password) checked
    | kafka_connect (password) checked
    | kafka_connect_producer (password) checked
    | kafka_svc_collector (password) checked
    | kafka_svc_spike (password) checked
    | keycloak_admin_password (password) checked
    | keycloak_conf (config) checked
    | grafana_admin_password (password) checked
PASS B-3 Kong's certificate says it is self-signed
    | subject=CN = setpiece self-signed
PASS B-4 ./secrets is 0700 and every file 0444
PASS B-4-declared-base each base service declares exactly its expected secret files
PASS B-4-declared-overlay each base and overlay service declares exactly its expected secret files
NOT-RUN B-4-mounts/B-5/B-6 per-container secret checks (no daemon or no project containers)
== group up-twice
PASS A-clean this project's containers, volumes and secret files removed
    | free -m before:
    |                total        used        free      shared  buff/cache   available
    | Mem:           16087         712        3627          13       12090       15374
    | Swap:              0           0           0
    | git status --short:
    |  M .planning/phases/01-host-and-gateway-proven/01-CONTEXT.md
    |  M spike/tests/overlay.sh
    |  M spike/tests/static.sh
    | ?? .github/workflows/stack.yml
    | ?? .planning/phases/01-host-and-gateway-proven/01-01-SUMMARY.md
    | ?? .planning/phases/01-host-and-gateway-proven/01-02-SUMMARY.md
    | ?? .planning/phases/01-host-and-gateway-proven/01-03-SUMMARY.md
    | ?? .planning/phases/01-host-and-gateway-proven/01-04-SUMMARY.md
    | ?? .planning/phases/01-host-and-gateway-proven/01-05-SUMMARY.md
    | ?? .planning/phases/01-host-and-gateway-proven/01-06-SUMMARY.md
    | ?? .planning/phases/01-host-and-gateway-proven/01-07-SUMMARY.md
    | ?? .planning/phases/01-host-and-gateway-proven/01-08-SUMMARY.md
    | ?? .planning/phases/01-host-and-gateway-proven/01-09-SUMMARY.md
    | ?? .planning/phases/01-host-and-gateway-proven/01-10-SUMMARY.md
    | ?? .planning/phases/01-host-and-gateway-proven/01-12-PLAN.md
    | ?? scripts/cloud-dockerd
    | ?? spike/tests/stats.sh
    | ?? spike/tests/up-twice.sh
PASS A-5 scripts/up refuses a Compose older than platform/compose.version and starts nothing
    | scripts/up exit 2; other docker calls: none
PASS A-1-up1 scripts/up from nothing
PASS A-2 no compose.services.yaml or fga/fga.mod, so neither is used
PASS A-3 secrets first, then postgres and openfga on the base, no one-shot on a --wait line
    | + docker compose -f compose.base.yaml up -d --wait --wait-timeout 300 postgres openfga
    | + docker compose -f compose.base.yaml up -d --wait --wait-timeout 600 kong edge-auth postgres openfga kafka connect keycloak otel-collector otel-hostmetrics otel-collector-health otel-hostmetrics-health otel-lgtm
PASS A-1-run1 every long-running container is healthy after run 1
    | setpiece-connect-1 healthy
    | setpiece-edge-auth-1 healthy
    | setpiece-kafka-1 healthy
    | setpiece-keycloak-1 healthy
    | setpiece-kong-1 healthy
    | setpiece-openfga-1 healthy
    | setpiece-otel-collector-1 no-check
    | setpiece-otel-collector-health-1 healthy
    | setpiece-otel-hostmetrics-1 no-check
    | setpiece-otel-hostmetrics-health-1 healthy
    | setpiece-otel-lgtm-1 healthy
    | setpiece-postgres-1 healthy
PASS A-1-up2 scripts/up a second time
    |  Container setpiece-openfga-1 Healthy 
    |  Container setpiece-postgres-1 Healthy 
    |  Container setpiece-otel-hostmetrics-health-1 Healthy 
PASS A-1-healthy every long-running container is healthy after run 2
    | setpiece-connect-1 healthy
    | setpiece-edge-auth-1 healthy
    | setpiece-kafka-1 healthy
    | setpiece-keycloak-1 healthy
    | setpiece-kong-1 healthy
    | setpiece-openfga-1 healthy
    | setpiece-otel-collector-1 no-check
    | setpiece-otel-collector-health-1 healthy
    | setpiece-otel-hostmetrics-1 no-check
    | setpiece-otel-hostmetrics-health-1 healthy
    | setpiece-otel-lgtm-1 healthy
    | setpiece-postgres-1 healthy
PASS A-1-not-recreated no container was recreated
PASS A-1-no-duplicates databases, roles, topics, users, ACLs, connectors, realm objects and cluster id unchanged
one-shots after run 1:
    | pg-init started=2026-12-07T23:09:40.284171875Z exit=0
    | openfga-migrate started=2026-12-07T23:09:41.099879046Z exit=0
    | kafka-init started=2026-12-07T23:09:54.936815525Z exit=0
one-shots after run 2:
    | pg-init started=2026-12-07T23:11:02.893924905Z exit=0
    | openfga-migrate started=2026-12-07T23:11:03.501487286Z exit=0
    | kafka-init started=2026-12-07T23:11:02.799928553Z exit=0
== group net
PASS J-1-members every network holds exactly the §4.12 members
    | edge: kong 
    | idp: edge-auth keycloak kong postgres 
    | services: edge-auth kafka kong openfga openfga-migrate otel-collector pg-init postgres 
    | data: connect kafka kafka-init postgres 
    | ops: kong otel-collector otel-hostmetrics otel-lgtm 
PASS J-1-internal idp and data are internal, the other three are not
    | edge internal=false
    | idp internal=true
    | services internal=false
    | data internal=true
    | ops internal=false
PASS J-1-connect connect is on data only
== group pg
PASS C-1 Postgres runs with logical WAL, 16 slots and senders, 10GB slot WAL cap
    | wal_level=logical
    | max_replication_slots=16
    | max_wal_senders=16
    | max_slot_wal_keep_size=10GB
PASS C-2 base databases and roles exist, monitor in pg_monitor, no public connect
    | databases: keycloak,openfga
    | roles: keycloak,monitor,openfga
    | monitor in pg_monitor: t
    | public connect: postgres=false,keycloak=false,openfga=false
PASS C-3 hba allowlist names only the base pairs, no replication for all, hba.d is a directory
    | local|{all}|{postgres}|peer
    | host|{all}|{postgres}|scram-sha-256
    | host|{keycloak}|{keycloak}|scram-sha-256
    | host|{openfga}|{openfga}|scram-sha-256
    | host|{postgres}|{monitor}|scram-sha-256
    | hba.d mount: /home/user/set-piece-project/pg/hba.d
PASS C-4 openfga waits on openfga-migrate, which waits on pg-init; pg-init exited 0
    | true
    | openfga=healthy pg-init exit=0
== group kafka
PASS D-1 Kafka healthy, no password in inspect, controller only on 127.0.0.1:9093
    | health=healthy
    | controller.quorum.voters=1@127.0.0.1:9093
    | listeners=SASL_PLAINTEXT://:9092,CONTROLLER://127.0.0.1:9093
    | cluster.id=1FaLkCyFTNWhNEgewisy9g
PASS D-2 ev.spike.example has 3 partitions, the five SCRAM users exist, ACLs equal the expected set
    | Topic: ev.spike.example	TopicId: RQcpL5c6TbisxqhcGAvTcQ	PartitionCount: 3	ReplicationFactor: 1	Configs: min.insync.replicas=1
    | users: admin connect connect-producer svc-collector svc-spike 
PASS D-3 connect waits on kafka-init, which exited 0
    | true
PASS D-4 connect healthy on data only, Debezium Postgres plugin loaded, GET /connectors 200
    | health=healthy networks=setpiece_data 
    | GET /connectors 200
== group secrets
PASS B-1-files secrets-init writes every entry of platform/secrets.base.yaml
PASS B-1-once a second secrets-init run changes no file
PASS B-1-fga-env generated/fga.env exists and is empty
PASS B-1-ignored ./secrets and ./generated are git-ignored
PASS B-2 passwords alphanumeric, keys Ed25519, no trailing newline
    | edge_auth_signing_key (pem-key) checked
    | kong_tls (certificate) checked
    | postgres_password (password) checked
    | keycloak_db_password (password) checked
    | openfga_db_password (password) checked
    | monitor_db_password (password) checked
    | openfga_preshared_key (password) checked
    | openfga_config (config) checked
    | kafka_admin (password) checked
    | kafka_connect (password) checked
    | kafka_connect_producer (password) checked
    | kafka_svc_collector (password) checked
    | kafka_svc_spike (password) checked
    | keycloak_admin_password (password) checked
    | keycloak_conf (config) checked
    | grafana_admin_password (password) checked
PASS B-3 Kong's certificate says it is self-signed
    | subject=CN = setpiece self-signed
PASS B-4 ./secrets is 0700 and every file 0444
PASS B-4-declared-base each base service declares exactly its expected secret files
PASS B-4-declared-overlay each base and overlay service declares exactly its expected secret files
PASS B-4-mounts-base every base container mounts only its own secret files
    | setpiece-connect-1: kafka_connect kafka_connect_producer 
    | setpiece-edge-auth-1: edge_auth_signing_key 
    | setpiece-kafka-1: kafka_admin kafka_connect kafka_connect_producer 
    | setpiece-kafka-init-1: kafka_admin kafka_svc_collector kafka_svc_spike 
    | setpiece-keycloak-1: keycloak_conf 
    | setpiece-kong-1: kong_tls.crt kong_tls.key 
    | setpiece-openfga-1: openfga_config 
    | setpiece-openfga-migrate-1: openfga_config 
    | setpiece-otel-collector-1: none
    | setpiece-otel-collector-health-1: none
    | setpiece-otel-hostmetrics-1: none
    | setpiece-otel-hostmetrics-health-1: none
    | setpiece-otel-lgtm-1: grafana_admin_password 
    | setpiece-pg-init-1: keycloak_db_password monitor_db_password openfga_db_password postgres_password 
    | setpiece-postgres-1: postgres_password 
PASS B-5-products Keycloak, OpenFGA and Kong read their secrets from files and are healthy
    | keycloak: healthy, mounts 1 secret file(s)
    | openfga: healthy, mounts 1 secret file(s)
    | kong: healthy, mounts 2 secret file(s)
PASS B-5-nonroot a container running as 65532 reads its mounted secret file
    | 40 bytes
PASS B-6 no secret value in any container's Env, Cmd, Entrypoint or Healthcheck
    | scanned 15 containers for: edge_auth_signing_key grafana_admin_password kafka_admin kafka_connect kafka_connect_producer kafka_svc_collector kafka_svc_spike keycloak_admin_password keycloak_conf keycloak_db_password kong_tls.crt kong_tls.key monitor_db_password openfga_config openfga_db_password openfga_preshared_key postgres_password 
== group overlay
PASS overlay-up test fixtures in place; base and overlay long-running services healthy
    | waiting on: connect echo edge-auth kafka keycloak kong openfga otel-collector otel-collector-health otel-hostmetrics otel-hostmetrics-health otel-lgtm postgres target-a target-b
    |  Container setpiece-otel-hostmetrics-1 Running 
    |  Container setpiece-otel-collector-1 Running 
    |  Container setpiece-otel-hostmetrics-health-1 Running 
    |  Container setpiece-otel-lgtm-1 Running 
    |  Container setpiece-postgres-1 Running 
    |  Container setpiece-kafka-1 Running 
    |  Container setpiece-kong-1 Running 
    |  Container setpiece-keycloak-1 Running 
    |  Container setpiece-edge-auth-1 Running 
    |  Container setpiece-otel-collector-health-1 Running 
    |  Container setpiece-openfga-1 Running 
    |  Container setpiece-target-b-1 Creating 
    |  Container setpiece-echo-1 Creating 
    |  Container setpiece-connect-1 Recreate 
    |  Container setpiece-target-a-1 Creating 
    |  Container setpiece-target-a-1 Created 
    |  Container setpiece-target-b-1 Created 
    |  Container setpiece-echo-1 Created 
    |  Container setpiece-connect-1 Recreated 
    |  Container setpiece-target-b-1 Starting 
    |  Container setpiece-kafka-1 Waiting 
    |  Container setpiece-postgres-1 Waiting 
    |  Container setpiece-target-a-1 Starting 
    |  Container setpiece-echo-1 Starting 
    |  Container setpiece-postgres-1 Healthy 
    |  Container setpiece-pg-init-1 Starting 
    |  Container setpiece-kafka-1 Healthy 
    |  Container setpiece-kafka-init-1 Starting 
    |  Container setpiece-target-b-1 Started 
    |  Container setpiece-target-a-1 Started 
    |  Container setpiece-echo-1 Started 
    |  Container setpiece-pg-init-1 Started 
    |  Container setpiece-pg-init-1 Waiting 
    |  Container setpiece-kafka-init-1 Started 
    |  Container setpiece-kafka-init-1 Waiting 
    |  Container setpiece-pg-init-1 Exited 
    |  Container setpiece-openfga-migrate-1 Starting 
    |  Container setpiece-openfga-migrate-1 Started 
    |  Container setpiece-openfga-migrate-1 Waiting 
    |  Container setpiece-openfga-migrate-1 Exited 
    |  Container setpiece-kafka-init-1 Exited 
    |  Container setpiece-connect-1 Starting 
    |  Container setpiece-connect-1 Started 
    |  Container setpiece-target-b-1 Waiting 
    |  Container setpiece-kafka-init-1 Waiting 
    |  Container setpiece-openfga-migrate-1 Waiting 
    |  Container setpiece-target-a-1 Waiting 
    |  Container setpiece-keycloak-1 Waiting 
    |  Container setpiece-otel-collector-health-1 Waiting 
    |  Container setpiece-otel-hostmetrics-1 Waiting 
    |  Container setpiece-pg-init-1 Waiting 
    |  Container setpiece-postgres-1 Waiting 
    |  Container setpiece-kong-1 Waiting 
    |  Container setpiece-edge-auth-1 Waiting 
    |  Container setpiece-echo-1 Waiting 
    |  Container setpiece-otel-collector-1 Waiting 
    |  Container setpiece-connect-1 Waiting 
    |  Container setpiece-otel-hostmetrics-health-1 Waiting 
    |  Container setpiece-otel-lgtm-1 Waiting 
    |  Container setpiece-kafka-1 Waiting 
    |  Container setpiece-openfga-1 Waiting 
    |  Container setpiece-openfga-migrate-1 Exited 
    |  Container setpiece-pg-init-1 Exited 
    |  Container setpiece-kafka-init-1 Exited 
    |  Container setpiece-otel-hostmetrics-1 Healthy 
    |  Container setpiece-otel-hostmetrics-health-1 Healthy 
    |  Container setpiece-edge-auth-1 Healthy 
    |  Container setpiece-kong-1 Healthy 
    |  Container setpiece-echo-1 Healthy 
    |  Container setpiece-postgres-1 Healthy 
    |  Container setpiece-otel-collector-1 Healthy 
    |  Container setpiece-kafka-1 Healthy 
    |  Container setpiece-target-b-1 Healthy 
    |  Container setpiece-openfga-1 Healthy 
    |  Container setpiece-otel-collector-health-1 Healthy 
    |  Container setpiece-otel-lgtm-1 Healthy 
    |  Container setpiece-keycloak-1 Healthy 
    |  Container setpiece-target-a-1 Healthy 
    |  Container setpiece-connect-1 Healthy 
    |  Container setpiece-spike-init-run-f76777725809 Creating 
    |  Container setpiece-spike-init-run-f76777725809 Created 
    | CREATE ROLE
    | CREATE ROLE
    | ALTER ROLE
    | ALTER ROLE
    | CREATE DATABASE
    | REVOKE
    | GRANT
    | You are now connected to database "spike" as user "postgres".
    | SET
    | CREATE TABLE
    | CREATE INDEX
    | CREATE TABLE
    | CREATE PUBLICATION
    | DO
    | ALTER TABLE
    |  Container setpiece-spike-kafka-init-run-fc8a5e85ce48 Creating 
    |  Container setpiece-spike-kafka-init-run-fc8a5e85ce48 Created 
    | WARNING: Due to limitations in metric names, topics with a period ('.') or underscore ('_') could collide. To avoid issues it is best to use either, but not both.
    | Created topic __debezium-heartbeat.cdc.spike.
    | WARNING: Due to limitations in metric names, topics with a period ('.') or underscore ('_') could collide. To avoid issues it is best to use either, but not both.
    | Created topic ev.other.example.
    | spike-kafka-init: done
    | t
    |  Container setpiece-kong-1 Restarting 
    |  Container setpiece-kong-1 Started 
    |  Container setpiece-kong-1 Running 
    |  Container setpiece-kong-1 Waiting 
    |  Container setpiece-kong-1 Healthy 
== group secrets
PASS B-1-files secrets-init writes every entry of platform/secrets.base.yaml
PASS B-1-once a second secrets-init run changes no file
PASS B-1-fga-env generated/fga.env exists and is empty
PASS B-1-ignored ./secrets and ./generated are git-ignored
PASS B-2 passwords alphanumeric, keys Ed25519, no trailing newline
    | edge_auth_signing_key (pem-key) checked
    | kong_tls (certificate) checked
    | postgres_password (password) checked
    | keycloak_db_password (password) checked
    | openfga_db_password (password) checked
    | monitor_db_password (password) checked
    | openfga_preshared_key (password) checked
    | openfga_config (config) checked
    | kafka_admin (password) checked
    | kafka_connect (password) checked
    | kafka_connect_producer (password) checked
    | kafka_svc_collector (password) checked
    | kafka_svc_spike (password) checked
    | keycloak_admin_password (password) checked
    | keycloak_conf (config) checked
    | grafana_admin_password (password) checked
PASS B-3 Kong's certificate says it is self-signed
    | subject=CN = setpiece self-signed
PASS B-4 ./secrets is 0700 and every file 0444
PASS B-4-declared-base each base service declares exactly its expected secret files
PASS B-4-declared-overlay each base and overlay service declares exactly its expected secret files
PASS B-4-mounts-base every base container mounts only its own secret files
    | setpiece-edge-auth-1: edge_auth_signing_key 
    | setpiece-kafka-1: kafka_admin kafka_connect kafka_connect_producer 
    | setpiece-kafka-init-1: kafka_admin kafka_svc_collector kafka_svc_spike 
    | setpiece-keycloak-1: keycloak_conf 
    | setpiece-kong-1: kong_tls.crt kong_tls.key 
    | setpiece-openfga-1: openfga_config 
    | setpiece-openfga-migrate-1: openfga_config 
    | setpiece-otel-collector-1: none
    | setpiece-otel-collector-health-1: none
    | setpiece-otel-hostmetrics-1: none
    | setpiece-otel-hostmetrics-health-1: none
    | setpiece-otel-lgtm-1: grafana_admin_password 
    | setpiece-pg-init-1: keycloak_db_password monitor_db_password openfga_db_password postgres_password 
    | setpiece-postgres-1: postgres_password 
PASS B-4-mounts-overlay every overlay container mounts only its own secret files
    | setpiece-connect-1: kafka_connect kafka_connect_producer spike_cdc 
    | setpiece-echo-1: none
    | setpiece-target-a-1: none
    | setpiece-target-b-1: none
PASS B-5-products Keycloak, OpenFGA and Kong read their secrets from files and are healthy
    | keycloak: healthy, mounts 1 secret file(s)
    | openfga: healthy, mounts 1 secret file(s)
    | kong: healthy, mounts 2 secret file(s)
PASS B-5-nonroot a container running as 65532 reads its mounted secret file
    | 40 bytes
PASS B-6 no secret value in any container's Env, Cmd, Entrypoint or Healthcheck
    | scanned 18 containers for: edge_auth_signing_key grafana_admin_password kafka_admin kafka_connect kafka_connect_producer kafka_svc_collector kafka_svc_spike keycloak_admin_password keycloak_conf keycloak_db_password kong_tls.crt kong_tls.key monitor_db_password openfga_config openfga_db_password openfga_preshared_key postgres_password spike_cdc spike_keycloak_user spike_owner 
== group k1
PASS F-1-one-port Kong publishes exactly one port mapping
PASS F-1-admin-off KONG_ADMIN_LISTEN=off in the container environment
PASS F-1-no-8001 nothing listens on 127.0.0.1:8001 in Kong's namespace
    | refused: ECONNREFUSED
PASS K-1a-headers echo saw the stub's Authorization, correlation id and budget, and none of the client's identity headers
    | true
PASS K-1d-xff forged X-Forwarded-For 1.2.3.4 did not reach the upstream; x-forwarded-for equals x-real-ip (xff='172.21.0.1', real='172.21.0.1')
PASS K-1a-body stub recorded the client's Authorization with route, method and path
    | true
PASS K-1d-hostile hostile Authorization a"b\c recorded byte-exact and answered 401 problem+json (status 401)
    | true
    | true
PASS K-1c-slow a stub that waits 3 s gives the client 503 (got 503)
PASS K-1c-down a stopped stub gives the client 503 (got 503)
PASS K-1c-recovered edge-auth is healthy again
PASS K-1e-limit 8 requests to the 5/minute route: at least 3 are 429 and exactly 5 reached the stub (429s: 3)
    | true
client a: 172.21.0.3 172.21.0.3 172.21.0.3 200,200,200,200,200,429,
client b: 172.21.0.4 172.21.0.4 172.21.0.4 200,200,200,200,200,429,
PASS K-1b-real-ip Kong saw each client's own address as x-real-ip (a=172.21.0.3/172.21.0.3, b=172.21.0.4/172.21.0.4)
PASS K-1b-forged-xff x-forwarded-for is the client's address alone despite a forged X-Forwarded-For (a=172.21.0.3, b=172.21.0.4)
PASS K-1b-bucket 6 calls with different forged X-Forwarded-For from one client end in 429 (a: 200,200,200,200,200,429,)
PASS K-1b-two-buckets a second client has its own bucket: its first 5 calls pass (b: 200,200,200,200,200,429,)
NOT-RUN K-1b-offhost a source off the Docker host, through the published port (host only; no .planning/phases/01-host-and-gateway-proven/k1b-HarrySurface.txt)
== group k2
PASS K-2-before both targets serve when healthy (a=10 b=10 err=0)
PASS K-2-out target-a's /readyz at 503 takes it out: only target-b serves (a=0 b=20 err=0)
PASS K-2-back target-a ready again: both serve (a=10 b=10 err=0)
FAIL K-2-passive-out target-a failing traffic is taken out after at most 2 errors (a=0 b=17 err=3)
PASS K-2-passive-back the active check brings target-a back once it stops failing (a=10 b=10 err=0)
== group k3
PASS K-3-register connector spike registered and RUNNING
    | {"name":"spike","type":"source"}
    | state RUNNING after 1x2 s
record: __debezium.context.connectorLogicalName:cdc.spike|~|__debezium.context.taskId:0|~|__debezium.context.connectorName:postgresql|~|__debezium.context.runId:01a252c8-f172-7fea-a3e8-8fe36bdbc957|~|id:feec1728-55be-42bb-b480-0b6250e170d5|~|ce_id:feec1728-55be-42bb-b480-0b6250e170d5|~|ce_type:spike.example.created|~|ce_subject:example/k3-1796685230|~|ce_time:2026-12-07T23:13:50.644934Z|~|ce_dataschema:https://schemas.setpiece.invalid/spike/example.created/1|~|ce_tenantid:0b9e5ab8-1f4e-4b55-9d6c-2c5c1c3a7e01|~|ce_aggregateversion:1|~|ce_correlationid:corr-feec1728-55be-42bb-b480-0b6250e170d5|~|ce_causationid:cause-feec1728-55be-42bb-b480-0b6250e170d5|~|ce_traceparent:00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01|~|ce_authtype:user|~|ce_authid:sub-k3|~|ce_authclaims:{"client_id": "edge, \"quoted\""}|~|ce_specversion:1.0|~|ce_source:spike|~|content-type:application/json=>k3-1796685230=>{"n":1,"note":"k3"}
PASS K-3-key key is the plain aggregateid (k3-1796685230)
PASS K-3-value value is the payload object, no schema envelope
    | true
PASS K-3-headers every ce_* column arrives as its header
    | ce_id: feec1728-55be-42bb-b480-0b6250e170d5
    | ce_type: spike.example.created
    | ce_subject: example/k3-1796685230
    | ce_dataschema: https://schemas.setpiece.invalid/spike/example.created/1
    | ce_tenantid: 0b9e5ab8-1f4e-4b55-9d6c-2c5c1c3a7e01
    | ce_correlationid: corr-feec1728-55be-42bb-b480-0b6250e170d5
    | ce_causationid: cause-feec1728-55be-42bb-b480-0b6250e170d5
    | ce_traceparent: 00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01
    | ce_authtype: user
    | ce_authid: sub-k3
    | ce_authclaims: {"client_id": "edge, \"quoted\""}
    | ce_aggregateversion: 1
    | ce_time: 2026-12-07T23:13:50.644934Z
PASS K-3-specversion ce_specversion is 1.0 (1.0)
PASS K-3-content-type content-type is application/json
PASS K-3-source exactly one ce_source and it is spike (1 x spike)
forged-row headers: __debezium.context.connectorLogicalName:cdc.spike|~|__debezium.context.taskId:0|~|__debezium.context.connectorName:postgresql|~|__debezium.context.runId:01a252c8-f172-7fea-a3e8-8fe36bdbc957|~|id:965bf1cb-2a3d-4907-9de2-5d332f26569b|~|ce_id:965bf1cb-2a3d-4907-9de2-5d332f26569b|~|ce_type:spike.example.created|~|ce_subject:example/k3-1796685230|~|ce_time:2026-12-07T23:14:11.221358Z|~|ce_dataschema:https://schemas.setpiece.invalid/spike/example.created/1|~|ce_tenantid:0b9e5ab8-1f4e-4b55-9d6c-2c5c1c3a7e01|~|ce_aggregateversion:2|~|ce_correlationid:corr-965bf1cb-2a3d-4907-9de2-5d332f26569b|~|ce_causationid:cause-965bf1cb-2a3d-4907-9de2-5d332f26569b|~|ce_traceparent:00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01|~|ce_authtype:user|~|ce_authid:sub-k3|~|ce_authclaims:{"client_id": "edge, \"quoted\""}|~|ce_specversion:1.0|~|ce_source:spike|~|content-type:application/json
PASS K-3-source-forged a row setting ce_source to 'forged' still arrives with one ce_source, spike
PASS K-3b-next the valid row after the foreign rows still arrives
PASS K-3b-other ev.other.example end offset unchanged (0 -> 0)
PASS K-3b-configs connect-configs end offset unchanged (4 -> 4)
PASS K-3c the heartbeat moves cdc_spike's confirmed_flush_lsn on a quiet database
    | interval 60000 ms, waited 130 s, confirmed_flush_lsn 0/2B1C400 -> 0/2B1D430
PASS K-3d after deleting the offsets, the re-snapshot delivers the rows in seq order
    | end offsets before re-snapshot: ev.spike.example:0:0 ev.spike.example:1:5 ev.spike.example:2:3 
    | state STOPPED after 2x2 s
    | {"message":"The Connect framework-managed offsets for this connector have been reset successfully. However, if this connector manages offsets externally, they will need to be manually reset in the system that the connector uses."}
    | state RUNNING after 1x2 s
    | re-snapshot ce_ids of k3d-1796685431: 4b11775c-c01f-43f9-8c92-27b3c97e284e 14a3d089-c9e9-4faa-ace4-1227a3e7cf53 76b67611-411d-48b6-9467-529bcae020f3 f349d2fc-1870-4edd-83cb-9ae7e0ec84bc d9a0f546-b9af-4b20-b964-f2fb516bf444 
== group k5
PASS K-5-deps the reader's dependencies are installed from the lockfile
PASS K-5 svc-spike reads the K-3 record with its key and headers
    | {"key":"k3-1796685230","value":"{\"n\":1,\"note\":\"k3\"}","headers":{"__debezium.context.connectorLogicalName":"cdc.spike","__debezium.context.taskId":"0","__debezium.context.connectorName":"postgresql","__debezium.context.runId":"01a252c8-f172-7fea-a3e8-8fe36bdbc957","id":"feec1728-55be-42bb-b480-0b6250e170d5","ce_id":"feec1728-55be-42bb-b480-0b6250e170d5","ce_type":"spike.example.created","ce_subject":"example/k3-1796685230","ce_time":"2026-12-07T23:13:50.644934Z","ce_dataschema":"https://schemas.setpiece.invalid/spike/example.created/1","ce_tenantid":"0b9e5ab8-1f4e-4b55-9d6c-2c5c1c3a7e01","ce_aggregateversion":"1","ce_correlationid":"corr-feec1728-55be-42bb-b480-0b6250e170d5","ce_causationid":"cause-feec1728-55be-42bb-b480-0b6250e170d5","ce_traceparent":"00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01","ce_authtype":"user","ce_authid":"sub-k3","ce_authclaims":"{\"client_id\": \"edge, \\\"quoted\\\"\"}","ce_specversion":"1.0","ce_source":"spike","content-type":"application/json"}}
    | true
PASS K-5-produce-refused svc-spike cannot produce to ev.spike.example
    | REFUSED TOPIC_AUTHORIZATION_FAILED
PASS K-5b-9093 kafka:9093 is not reachable from services
    | ECONNREFUSED
PASS K-5b-9092 kafka:9092 is reachable from services
    | connected
== group k4
PASS K-4-fixture spike-user's password set from a secret file
PASS E-1 realm setpiece has organisation spike-org with tenant_id and member spike-user
    | 
    | [{"alias":"spike-org","attributes":null}]
    | 
    | members: spike-user
    | 
    | attributes: {"tenant_id":["0b6f3f9e-5d1c-4c11-9a0e-000000000001"]}
PASS E-2 keycloak is on idp only
decoded token: {"header":{"alg":"RS256","typ":"at+jwt","kid":"_J0ZuCEHtrW_eOtZUVacUqJ5tGiuHA2Wm2gXb7I85A4"},"claims":{"iss":"http://keycloak:8080/realms/setpiece","aud":"edge","azp":"edge","client_id":"edge","typ":"Bearer","organization":{"spike-org":{"tenant_id":["0b6f3f9e-5d1c-4c11-9a0e-000000000001"]}},"sub":"24acc231-5774-44e4-9f9a-5e9f81e3347b"}}
PASS K-4-typ header typ is at+jwt
    | true
PASS K-4-aud aud is edge or contains it
    | true
PASS K-4-client_id client_id claim is edge
    | true
PASS K-4-tenant_id tenant_id at organization["spike-org"].tenant_id[0] (the path Phase 2 reads)
    | true
== group telemetry
PASS I-1-collector Collector non-root, no capability, only its config mounted, port on 127.0.0.1, logs local
    | user=10001:10001 capadd=null capdrop=["ALL"] log=local mounts=["/etc/otelcol/config.yaml"] ports={"24224/tcp":[{"HostIp":"127.0.0.1","HostPort":"24224"}]}
PASS I-1-hostmetrics host-metrics Collector on ops only, own uid, no host mounts, logs through fluentd
    | networks=["setpiece_ops"] mounts=["/home/user/set-piece-project/otel/hostmetrics.yaml"] log=fluentd user=10002:10002
    | other containers with uid 10002:10002: none
PASS I-1-lgtm otel-lgtm logs with the local driver
PASS A-8-sidecar both Collector health sidecars are healthy
    | otel-collector-health: healthy, network_mode container:95100c91cadce66a37a8a1c2216f5892c3243164b35bf74527c9dc8846d63d30; otel-collector's own health: absent
    | otel-hostmetrics-health: healthy, network_mode container:d6838c30e9a4cf60d2372dac50a11655452fcb0499e8de5f3d26a1162be51736; otel-hostmetrics's own health: absent
PASS I-2-starts a container started while the Collector is down is running
PASS I-2-arrives its lines reach Loki once the Collector is back
    | 2 lines with the marker after 1x5 s
PASS I-3-retention Prometheus keeps metrics 35 days (5w; Prometheus prints 35d as 5w)
PASS I-3-logs-retention Loki keeps logs 7 days
    |   retention_enabled: true
    |   retention_period: 1w
    |   retention_period: 0s
PASS I-3-traces-retention Tempo keeps traces 7 days
    |                 block_retention: 336h0m0s
    |                 compacted_block_retention: 1h0m0s
    |         block_retention: 168h0m0s
    |         compacted_block_retention: 1h0m0s
PASS I-3-recreate a metric pushed before force-recreate otel-lgtm is still there after
    | push: 200
    | spike_marker_14795 still there after the recreate
PASS I-4-local otel-lgtm publishes only on 127.0.0.1 (3000/tcp -> 127.0.0.1:3000 )
PASS I-4-anon-off anonymous /api/org is 401
PASS I-4-admin-from-file admin signs in with the password from the secret file
    | status 200
== group k6
PASS K-6 no source on services or ops, nor keycloak, reaches Connect's REST API
    | setpiece-otel-lgtm-1 -> connect:8083 ENOTFOUND
    | setpiece-otel-lgtm-1 -> 172.20.0.4:8083 timeout
    | setpiece-target-a-1 -> connect:8083 ENOTFOUND
    | setpiece-target-a-1 -> 172.20.0.4:8083 timeout
    | setpiece-target-b-1 -> connect:8083 ENOTFOUND
    | setpiece-target-b-1 -> 172.20.0.4:8083 timeout
    | setpiece-echo-1 -> connect:8083 ENOTFOUND
    | setpiece-echo-1 -> 172.20.0.4:8083 timeout
    | setpiece-kong-1 -> connect:8083 ENOTFOUND
    | setpiece-kong-1 -> 172.20.0.4:8083 timeout
    | setpiece-otel-collector-1 -> connect:8083 ENOTFOUND
    | setpiece-otel-collector-1 -> 172.20.0.4:8083 timeout
    | setpiece-otel-hostmetrics-1 -> connect:8083 ENOTFOUND
    | setpiece-otel-hostmetrics-1 -> 172.20.0.4:8083 timeout
    | setpiece-edge-auth-1 -> connect:8083 ENOTFOUND
    | setpiece-edge-auth-1 -> 172.20.0.4:8083 timeout
    | setpiece-openfga-1 -> connect:8083 ENOTFOUND
    | setpiece-openfga-1 -> 172.20.0.4:8083 timeout
    | setpiece-keycloak-1 -> connect:8083 EAI_AGAIN
    | setpiece-keycloak-1 -> 172.20.0.4:8083 ENETUNREACH
    | k6-standin-services -> connect:8083 ENOTFOUND
    | k6-standin-services -> 172.20.0.4:8083 timeout
    | k6-standin-ops -> connect:8083 ENOTFOUND
    | k6-standin-ops -> 172.20.0.4:8083 timeout
PASS K-6-control a container on data reaches Connect's REST API by name and address
    | connected
    | connected
PASS K-6-9093 no source, a data stand-in included, reaches Kafka's controller port
    | setpiece-otel-lgtm-1 -> kafka:9093 ENOTFOUND
    | setpiece-otel-lgtm-1 -> 172.18.0.5:9093 timeout
    | setpiece-otel-lgtm-1 -> 172.20.0.3:9093 timeout
    | setpiece-target-a-1 -> kafka:9093 ECONNREFUSED
    | setpiece-target-a-1 -> 172.18.0.5:9093 ECONNREFUSED
    | setpiece-target-a-1 -> 172.20.0.3:9093 timeout
    | setpiece-target-b-1 -> kafka:9093 ECONNREFUSED
    | setpiece-target-b-1 -> 172.18.0.5:9093 ECONNREFUSED
    | setpiece-target-b-1 -> 172.20.0.3:9093 timeout
    | setpiece-echo-1 -> kafka:9093 ECONNREFUSED
    | setpiece-echo-1 -> 172.18.0.5:9093 ECONNREFUSED
    | setpiece-echo-1 -> 172.20.0.3:9093 timeout
    | setpiece-kong-1 -> kafka:9093 ECONNREFUSED
    | setpiece-kong-1 -> 172.18.0.5:9093 ECONNREFUSED
    | setpiece-kong-1 -> 172.20.0.3:9093 timeout
    | setpiece-otel-collector-1 -> kafka:9093 ECONNREFUSED
    | setpiece-otel-collector-1 -> 172.18.0.5:9093 ECONNREFUSED
    | setpiece-otel-collector-1 -> 172.20.0.3:9093 timeout
    | setpiece-otel-hostmetrics-1 -> kafka:9093 ENOTFOUND
    | setpiece-otel-hostmetrics-1 -> 172.18.0.5:9093 timeout
    | setpiece-otel-hostmetrics-1 -> 172.20.0.3:9093 timeout
    | setpiece-edge-auth-1 -> kafka:9093 ECONNREFUSED
    | setpiece-edge-auth-1 -> 172.18.0.5:9093 ECONNREFUSED
    | setpiece-edge-auth-1 -> 172.20.0.3:9093 timeout
    | setpiece-openfga-1 -> kafka:9093 ECONNREFUSED
    | setpiece-openfga-1 -> 172.18.0.5:9093 ECONNREFUSED
    | setpiece-openfga-1 -> 172.20.0.3:9093 timeout
    | setpiece-keycloak-1 -> kafka:9093 EAI_AGAIN
    | setpiece-keycloak-1 -> 172.18.0.5:9093 ENETUNREACH
    | setpiece-keycloak-1 -> 172.20.0.3:9093 ENETUNREACH
    | k6-standin-services -> kafka:9093 ECONNREFUSED
    | k6-standin-services -> 172.18.0.5:9093 ECONNREFUSED
    | k6-standin-services -> 172.20.0.3:9093 timeout
    | k6-standin-ops -> kafka:9093 ENOTFOUND
    | k6-standin-ops -> 172.18.0.5:9093 timeout
    | k6-standin-ops -> 172.20.0.3:9093 timeout
    | k6-standin-data -> kafka:9093 ECONNREFUSED
    | k6-standin-data -> 172.18.0.5:9093 ENETUNREACH
    | k6-standin-data -> 172.20.0.3:9093 ECONNREFUSED
PASS K-6-9093-control kafka:9092 is reachable from services, and 9093 listens inside Kafka
    | connected
    | connected
PASS K-6b the Collectors mount no Docker socket, container logs or secrets, and add no capability
    | otel-collector: mounts=["/home/user/set-piece-project/otel/collector.yaml"] capadd=null
    | otel-hostmetrics: mounts=["/home/user/set-piece-project/otel/hostmetrics.yaml"] capadd=null
PASS K-6c no long-running container holds CAP_NET_RAW
    | setpiece-connect-1 capadd=[] CapBnd=0000000000000000
    | setpiece-echo-1 capadd=[] CapBnd=0000000000000000
    | setpiece-edge-auth-1 capadd=[] CapBnd=0000000000000000
    | setpiece-kafka-1 capadd=[] CapBnd=0000000000000000
    | setpiece-keycloak-1 capadd=[] CapBnd=0000000000000000
    | setpiece-kong-1 capadd=[] CapBnd=0000000000000000
    | setpiece-openfga-1 capadd=[] CapBnd=0000000000000000
    | setpiece-otel-collector-1 capadd=[] CapBnd=0000000000000000
    | setpiece-otel-collector-health-1 capadd=[] CapBnd=0000000000000000
    | setpiece-otel-hostmetrics-1 capadd=[] CapBnd=0000000000000000
    | setpiece-otel-hostmetrics-health-1 capadd=[] CapBnd=0000000000000000
    | setpiece-otel-lgtm-1 capadd=[] CapBnd=0000000000000000
    | setpiece-postgres-1 capadd=[CAP_CHOWN CAP_DAC_OVERRIDE CAP_FOWNER CAP_SETGID CAP_SETUID] CapBnd=00000000000000cb
    | setpiece-target-a-1 capadd=[] CapBnd=0000000000000000
    | setpiece-target-b-1 capadd=[] CapBnd=0000000000000000
PASS K-6d every image in the config and every running container is pinned by digest
    | setpiece-otel-lgtm-1 grafana/otel-lgtm@sha256:79dbbe04d810bfe93fd0310610a1643ba4ed420e7432143a810e71e9cba2541e
    | setpiece-otel-collector-health-1 node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | setpiece-connect-1 quay.io/debezium/connect@sha256:b9b983eda59570c526ddffa86ff73e56c53180d2676158ba5a5184cfd1b59a79
    | setpiece-target-a-1 node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | setpiece-target-b-1 node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | setpiece-echo-1 node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | setpiece-otel-hostmetrics-health-1 node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | setpiece-kong-1 kong@sha256:e9b87ddd0e6087792586e2cbba5ce91eadcbdd3d3673249aa4606f7207408c0d
    | setpiece-otel-collector-1 otel/opentelemetry-collector-contrib@sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f
    | setpiece-otel-hostmetrics-1 otel/opentelemetry-collector-contrib@sha256:3e18fe04181de50bdd72e23ad4a4d6214b54351e63d496f1c58127cc4541ad7f
    | setpiece-kafka-1 apache/kafka@sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f
    | setpiece-edge-auth-1 node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996
    | setpiece-keycloak-1 quay.io/keycloak/keycloak@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3
    | setpiece-openfga-1 openfga/openfga@sha256:2a1b4ef95f2f27e6d420f11cf14390b4f537e699de8d18b6a07d8b355e11cf02
    | setpiece-postgres-1 postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
== group stats
PASS A-6 docker stats has a row for every running project container
    | NAME	CPU	MEM USAGE / LIMIT	MEM %
    | setpiece-otel-lgtm-1	3.46%	449.9MiB / 15.71GiB	2.80%
    | setpiece-otel-collector-health-1	0.00%	8.938MiB / 15.71GiB	0.06%
    | setpiece-connect-1	0.85%	751MiB / 15.71GiB	4.67%
    | setpiece-target-a-1	0.05%	22.12MiB / 15.71GiB	0.14%
    | setpiece-target-b-1	0.05%	21.66MiB / 15.71GiB	0.13%
    | setpiece-echo-1	0.01%	16.09MiB / 15.71GiB	0.10%
    | setpiece-otel-hostmetrics-health-1	8.08%	9.543MiB / 15.71GiB	0.06%
    | setpiece-kong-1	0.55%	182.3MiB / 15.71GiB	1.13%
    | setpiece-otel-collector-1	0.29%	43.03MiB / 15.71GiB	0.27%
    | setpiece-otel-hostmetrics-1	0.12%	45MiB / 15.71GiB	0.28%
    | setpiece-kafka-1	1.44%	437MiB / 15.71GiB	2.72%
    | setpiece-edge-auth-1	0.01%	17.2MiB / 15.71GiB	0.11%
    | setpiece-keycloak-1	0.25%	723.8MiB / 15.71GiB	4.50%
    | setpiece-openfga-1	0.04%	14.27MiB / 15.71GiB	0.09%
    | setpiece-postgres-1	5.08%	123.9MiB / 15.71GiB	0.77%
    | project total: 2866 MiB
    | free -m after:
    |                total        used        free      shared  buff/cache   available
    | Mem:           16087        3563         373          73       12554       12524
    | Swap:              0           0           0
    | other containers on this host: 15 running in all, 15 of them this project's
    | setpiece-kafka-1: KAFKA_HEAP_OPTS=-Xms512m -Xmx512m 
    | setpiece-connect-1: KAFKA_HEAP_OPTS=-Xms512m -Xmx512m 
    | setpiece-keycloak-1: JAVA_OPTS_KC_HEAP=-Xms256m -Xmx768m 
    | setpiece-kong-1: KONG_NGINX_WORKER_PROCESSES=2 
RESULT: 147 PASS, 1 FAIL, 2 NOT-RUN

== rerun: scripts/spike-check k2 (corrected K-2-passive-out bound)
HOST-TOOLS bash=/usr/bin/bash
HOST-TOOLS curl=/usr/bin/curl
HOST-TOOLS openssl=/usr/bin/openssl
HOST-TOOLS awk=/usr/bin/awk
HOST-TOOLS jq=/usr/bin/jq
HOST-TOOLS docker=/usr/bin/docker
== group k2
PASS K-2-before both targets serve when healthy (a=10 b=10 err=0 seq=BABABABABABABABABABA)
PASS K-2-out target-a's /readyz at 503 takes it out: only target-b serves (a=0 b=20 err=0 seq=BBBBBBBBBBBBBBBBBBBB)
PASS K-2-back target-a ready again: both serve (a=10 b=10 err=0 seq=ABABABABABABABABABAB)
PASS K-2-passive-out target-a failing traffic is taken out: at most 4 errors, then only target-b for the last 10 (a=0 b=18 err=2 seq=EBEBBBBBBBBBBBBBBBBB)
PASS K-2-passive-back the active check brings target-a back once it stops failing (a=10 b=10 err=0 seq=BABABABABABABABABABA)
RESULT: 5 PASS, 0 FAIL, 0 NOT-RUN
```
