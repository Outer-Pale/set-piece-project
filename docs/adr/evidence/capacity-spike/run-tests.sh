#!/usr/bin/env bash
# Capacity spike tests. Run from this folder after `docker compose up -d --wait`.
# Prints one line per check and exits 1 if any check fails.
# On Git Bash for Windows, MSYS_NO_PATHCONV stops paths inside containers being rewritten.
export MSYS_NO_PATHCONV=1
set -u
failures=0

psql_db() { docker compose exec -T postgres psql -U postgres -d "$1" -Atqc "$2"; }
kafka() { docker compose exec -T kafka "/opt/kafka/bin/$1" --bootstrap-server localhost:9092 "${@:2}"; }
connect() { docker compose exec -T connect curl -s "$@"; }
check() { if [ "$2" = "$3" ]; then echo "ok    $1 ($2)"; else echo "FAIL  $1 (got $2, wanted $3)"; failures=$((failures + 1)); fi; }
read_topic() { kafka kafka-console-consumer.sh --topic "$1" --from-beginning --timeout-ms 6000 "${@:2}" 2>/dev/null; }
wait_running() {
  for _ in $(seq 1 40); do
    connect "http://localhost:8083/connectors/outbox-$1/status" | grep -q '"tasks":\[{"id":0,"state":"RUNNING"' && return 0
    sleep 3
  done
  return 1
}
register() { # service, heartbeat interval
  sed -e "s/__SVC__/$1/g" -e "s/__HEARTBEAT__/$2/" connector.template.json |
    connect -o /dev/null -X PUT -H 'content-type: application/json' --data-binary @- "http://localhost:8083/connectors/outbox-$1/config"
}
outbox_insert() { # service, thing id, version
  psql_db "$1" "SET ROLE $1_app; BEGIN; SELECT set_config('app.tenant', 'tenant-1', true); INSERT INTO outbox (aggregatetype, aggregateid, type, payload, tenant, actor, aggregate_version, correlation_id) VALUES ('note', '$2', 'note.changed.v1', '{\"n\":$3}', 'tenant-1', 'person-9', $3, 'corr-$3'); COMMIT;" > /dev/null
}
URL=http://127.0.0.1:18000/api/svc-a/things
gateway() { curl -s -o /dev/null -w '%{http_code}' "$@" "$URL"; }
GOOD='cookie: __Host-session=good'
from_platform() { docker compose exec -T svc-a sh -c "$1"; }
retained() { psql_db postgres "SELECT pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)::bigint / 1048576 FROM pg_replication_slots WHERE slot_name = '$1_outbox'"; }

echo "--- 1. networks and admin interfaces, from a platform container"
check "Kafka Connect cannot be reached" "$(from_platform 'nc -w 3 -z connect 8083 2> /dev/null; echo $?')" "1"
# The port is tested, not the name: a name can resolve through the host's own DNS when no container answers to it.
check "MongoDB cannot be reached" "$(from_platform 'nc -w 3 -z mongo 27017 2> /dev/null; echo $?')" "1"
check "Keycloak cannot be reached" "$(from_platform 'nc -w 3 -z keycloak 8080 2> /dev/null; echo $?')" "1"
check "Kafka's controller port is closed" "$(from_platform 'nc -w 3 -z kafka 9093 2> /dev/null; echo $?')" "1"
check "Kafka's client port is open" "$(from_platform 'nc -w 3 -z kafka 9092 2> /dev/null; echo $?')" "0"
check "OpenFGA refuses a call with no key" "$(from_platform 'wget -T 3 -q -S -O /dev/null http://openfga:8080/stores 2>&1 | grep -q "HTTP/1.1 401" && echo refused || echo allowed')" "refused"
check "OpenFGA accepts the preshared key" "$(from_platform 'wget -T 3 -q -O - --header "Authorization: Bearer spike-openfga-key" http://openfga:8080/stores | grep -c stores')" "1"

echo "--- 2. topics created ahead (automatic creation is off), then eight connectors"
for n in 1 2 3 4 5 6 7 8; do
  for name in "evt.svc_$n.note" "cdc.svc_$n.public.heartbeat" "__debezium-heartbeat.cdc.svc_$n"; do
    kafka kafka-topics.sh --create --if-not-exists --topic "$name" --partitions 1 --replication-factor 1 > /dev/null 2>&1
  done
  register "svc_$n" 5000
done
running=0; for n in 1 2 3 4 5 6 7 8; do wait_running "svc_$n" && running=$((running + 1)); done
check "connectors running" "$running" "8"
check "Connect's REST interface returns the placeholder, not the password" "$(connect http://localhost:8083/connectors/outbox-svc_1/config | grep -c 'file:/run/secrets/debezium_properties:password')" "1"

echo "--- 3. the envelope, from an outbox under forced row-level security"
outbox_insert svc_1 note-1 1
sleep 6
record=$(read_topic evt.svc_1.note --formatter-property print.key=true --formatter-property print.headers=true | head -1)
check "the row arrives, keyed by the thing's id" "$(echo "$record" | grep -c $'\tnote-1\t')" "1"
for header in ce_specversion ce_id ce_type:note.changed.v1 ce_source:/svc_1 ce_subject:note-1 ce_time ce_dataschema ce_tenant:tenant-1 ce_authid:person-9 ce_aggregateversion:1 ce_correlationid:corr-1 ce_causationid ce_traceparent; do
  check "header $header" "$(echo "$record" | grep -c "$header")" "1"
done
check "a write for another tenant is refused by the outbox policy" "$(psql_db svc_1 "SET ROLE svc_1_app; BEGIN; SELECT set_config('app.tenant', 'tenant-1', true); INSERT INTO outbox (aggregatetype, aggregateid, type, payload, tenant, actor, correlation_id) VALUES ('note', 'x', 't', '{}', 'tenant-2', 'p', 'c'); COMMIT;" 2>&1 | grep -c 'row-level security')" "1"

echo "--- 4. what the replication role can read"
psql_db svc_1 "SELECT pg_create_logical_replication_slot('probe', 'test_decoding')" > /dev/null
psql_db svc_1 "SET ROLE svc_1_app; BEGIN; SELECT set_config('app.tenant', 'tenant-1', true); INSERT INTO secret_notes VALUES ('tenant-1', 1, 'board paper'); COMMIT;" > /dev/null
check "a plain SELECT on a table it has no grant on is refused" "$(docker compose exec -T -e PGPASSWORD=spike-debezium postgres psql -h localhost -U debezium -d svc_1 -Atc 'SELECT count(*) FROM secret_notes' 2>&1 | grep -c 'permission denied')" "1"
check "but it reads the same row through the change log" "$(docker compose exec -T -e PGPASSWORD=spike-debezium postgres psql -h localhost -U debezium -d svc_1 -Atc "SELECT data FROM pg_logical_slot_get_changes('probe', NULL, NULL)" 2>&1 | grep -c 'board paper')" "1"
psql_db svc_1 "SELECT pg_drop_replication_slot('probe')" > /dev/null

check "the replication role cannot connect to Keycloak's database" "$(docker compose exec -T postgres psql -U debezium -d keycloak -Atqc 'SELECT 1' 2>&1 | grep -c 'permission denied for database')" "1"
check "the replication role cannot connect to OpenFGA's database" "$(docker compose exec -T postgres psql -U debezium -d openfga -Atqc 'SELECT 1' 2>&1 | grep -c 'permission denied for database')" "1"

echo "--- 5. the connector stopped, and its slot dropped, while writes continue"
outbox_insert svc_2 note-2 1
sleep 6
docker compose stop connect > /dev/null 2>&1
psql_db svc_2 "SELECT pg_drop_replication_slot('svc_2_outbox')" > /dev/null
outbox_insert svc_2 note-2 2
outbox_insert svc_2 note-2 3
outbox_insert svc_3 note-3 1
outbox_insert svc_3 note-3 2
docker compose start connect > /dev/null 2>&1
wait_running svc_2; wait_running svc_3; sleep 15
check "slot kept: the rows written while the connector was stopped arrive once, in order" "$(read_topic evt.svc_3.note | tr -d '\n')" '{"n":1}{"n":2}'
check "slot dropped: the outbox is re-read and nothing is lost" "$(read_topic evt.svc_2.note | tr -d '\n')" '{"n":1}{"n":1}{"n":2}{"n":3}'

echo "--- 6. gateway"
check "valid session" "$(gateway -H "$GOOD")" "200"
check "unknown session" "$(gateway -H 'cookie: __Host-session=nope')" "401"
check "no session" "$(gateway)" "401"
check "edge-auth answers 500" "$(gateway -H 'cookie: __Host-session=make-edge-auth-fail')" "503"
check "a changing request with the fixed header and the platform's origin" "$(gateway -X POST -H "$GOOD" -H 'x-platform-request: 1' -H 'origin: https://platform.example')" "200"
check "a changing request with no fixed header" "$(gateway -X POST -H "$GOOD" -H 'origin: https://platform.example')" "403"
check "a changing request from a foreign origin" "$(gateway -X POST -H "$GOOD" -H 'x-platform-request: 1' -H 'origin: https://evil.example')" "403"
seen=$(curl -s -H "$GOOD" -H 'x-user-id: forged' -H 'x-tenant: forged' -H 'traceparent: 00-aaaa-bbbb-01' -H 'x-correlation-id: forged' -H 'authorization: Bearer forged' -H 'if-match: "3"' "$URL")
check "the service sees the internal token" "$(echo "$seen" | grep -c '"authorization":"Bearer internal-for-svc-a"')" "1"
check "nothing off the allowlist reaches the service, the cookie included" "$(echo "$seen" | grep -c -E 'x-user-id|x-tenant|"traceparent":"00-aaaa|x-correlation-id|"cookie"|forged')" "0"
check "an allowed header passes" "$(echo "$seen" | grep -c 'if-match')" "1"
flood=(); for i in $(seq 1 99); do flood+=(-H "x-filler-$i: v"); done
flooded=$(curl -s -H "$GOOD" "${flood[@]}" -H 'x-user-id: forged-after-flood' "$URL")
check "a forged header sent behind 99 others does not reach the service" "$(echo "$flooded" | grep -c 'forged-after-flood')" "0"
docker compose stop svc-a > /dev/null 2>&1; sleep 8
check "service stopped, edge-auth up: 503 from the gateway's health check" "$(gateway -H "$GOOD")" "503"
# How long the gateway takes to answer 200 again, measured from now, up to a minute.
back_within() {
  local began; began=$(date +%s)
  for _ in $(seq 1 60); do
    if [ "$(gateway -H "$GOOD")" = "200" ]; then echo $(( $(date +%s) - began )); return 0; fi
    sleep 1
  done
  echo none
}
docker compose start svc-a > /dev/null 2>&1
took=$(back_within)
echo "      a restarted service answered through the gateway after $took s"
check "service back within 20 s" "$([ "$took" != none ] && [ "$took" -le 20 ] && echo yes || echo no)" "yes"
# A deploy replaces the container, which gives it a new address. The gateway has to find it.
docker compose up -d --force-recreate --no-deps svc-a > /dev/null 2>&1
took=$(back_within)
echo "      a replaced container answered through the gateway after $took s"
# Kong waits about 30 s before it asks again for a name that had no address for a moment, as a
# replaced container's does. None of its DNS settings shortens that.
check "a replaced container is found within 45 s, with no restart of the gateway" "$([ "$took" != none ] && [ "$took" -le 45 ] && echo yes || echo no)" "yes"
docker compose stop edge-auth > /dev/null 2>&1; sleep 3
check "edge-auth stopped, service up: 503, nothing passed through" "$(gateway -H "$GOOD")" "503"
docker compose start edge-auth > /dev/null 2>&1; sleep 8
identity() { curl -s -H 'host: id.platform.example' "http://127.0.0.1:18000$1"; }
routed() { identity "$1" | grep -q 'no Route matched' && echo no || echo yes; }
check "the platform realm's sign-in path is routed on its own host name, with no session" "$(routed /realms/platform/protocol/openid-connect/auth)" "yes"
check "the realm's discovery document has no route" "$(routed /realms/platform/.well-known/openid-configuration)" "no"
check "the token endpoint has no route" "$(routed /realms/platform/protocol/openid-connect/token)" "no"
check "registration has no route" "$(routed /realms/platform/protocol/openid-connect/registrations)" "no"
check "the account console has no route" "$(routed /realms/platform/account)" "no"
check "the administrators' realm has no route" "$(curl -s -o /dev/null -w '%{http_code}' -H 'host: id.platform.example' http://127.0.0.1:18000/realms/master/protocol/openid-connect/auth)" "404"
answer=$(curl -s -D - -o /dev/null -H "$GOOD" "$URL")
check "a service's response tells the browser not to guess its type" "$(echo "$answer" | grep -ci 'x-content-type-options: nosniff')" "1"
check "a service's response cannot run as a page" "$(echo "$answer" | grep -ci "content-security-policy: default-src 'none'; sandbox")" "1"
check "the service's own, looser policy is gone" "$(echo "$answer" | grep -ci 'unsafe-inline')" "0"
check "a cookie set by a service does not reach the browser" "$(echo "$answer" | grep -ci '^set-cookie')" "0"
check "Keycloak's admin paths have no route" "$(curl -s -o /dev/null -w '%{http_code}' -H 'host: id.platform.example' http://127.0.0.1:18000/admin/master/console/)" "404"

echo "--- 7. remove every container, keep the volumes, start again"
outbox_insert svc_4 note-4 1
sleep 6
docker compose down > /dev/null 2>&1
start=$(date +%s)
docker compose up -d --wait --wait-timeout 420 > /dev/null 2>&1
echo "      down and up to healthy: $(( $(date +%s) - start )) s"
running=0; for n in 1 2 3 4 5 6 7 8; do wait_running "svc_$n" && running=$((running + 1)); done
check "connectors running after recreate, with no re-registration" "$running" "8"
outbox_insert svc_4 note-4 2
sleep 8
check "earlier record still there, new one arrived once" "$(read_topic evt.svc_4.note | tr -d '\n')" '{"n":1}{"n":2}'

echo "--- 8. a quiet database beside a busy one, with and without a heartbeat"
register svc_8 0; sleep 12
psql_db svc_1 "CREATE TABLE IF NOT EXISTS scratch (id bigserial PRIMARY KEY, pad text); INSERT INTO scratch (pad) SELECT repeat(md5(g::text), 40) FROM generate_series(1, 200000) g;" > /dev/null
sleep 80
with=$(retained svc_7); without=$(retained svc_8)
echo "      change log held by a quiet database's slot: ${with} MB with a heartbeat, ${without} MB without"
check "with a heartbeat the slot holds under 20 MB" "$([ "$with" -lt 20 ] && echo yes || echo no)" "yes"
check "without one it holds over 200 MB" "$([ "$without" -gt 200 ] && echo yes || echo no)" "yes"
register svc_8 5000

echo "--- 9. a Kafka client with no native add-on, on Node.js 26"
kafka kafka-topics.sh --create --if-not-exists --topic spike.client --partitions 1 --replication-factor 1 > /dev/null 2>&1
client=$(docker run --rm --network adr-capacity-spike_platform -v "$(pwd -W 2>/dev/null || pwd)/client-test.mjs:/work/client-test.mjs:ro" -w /work/run node:26-alpine sh -c "cp ../client-test.mjs . && npm init -y > /dev/null && npm install --silent @platformatic/kafka@2.17.0 > /dev/null 2>&1; node client-test.mjs" 2>&1 | tail -1)
echo "      $client"
check "it produces and consumes" "$(echo "$client" | grep -c '^received [1-9]')" "1"

echo "--- 10. memory, three minutes after the last change"
sleep 150
docker stats --no-stream --format '{{.Name}}|{{.MemUsage}}' | grep adr-capacity-spike | sed 's/adr-capacity-spike-//; s/-1|/|/' | sort | tee /tmp/spike-mem.txt
awk -F'|' '{ v = $2; n = v + 0; if (v ~ /^[0-9.]+GiB/) n *= 1024; total += n } END { printf "total in use: %d MiB\n", total }' /tmp/spike-mem.txt
echo "connections in use: $(psql_db postgres "SELECT count(*) FROM pg_stat_activity WHERE backend_type IN ('client backend', 'walsender')")"
check "every container runs with all capabilities dropped" "$(docker compose ps -q | xargs docker inspect --format '{{.HostConfig.CapDrop}}' | grep -c 'ALL')" "$(docker compose ps -q | wc -l | tr -d ' ')"

if [ "$failures" -gt 0 ]; then echo "$failures check(s) failed"; exit 1; fi
echo "all checks passed"
