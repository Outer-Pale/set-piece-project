#!/usr/bin/env bash
# Recovery spike tests. Run from this folder after `docker compose up -d --wait`.
# Prints one line per check and exits 1 if any check fails.
export MSYS_NO_PATHCONV=1
set -u
failures=0

psql_db() { docker compose exec -T postgres psql -U postgres -d "$1" -Atqc "$2"; }
kafka() { docker compose exec -T kafka "/opt/kafka/bin/$1" --bootstrap-server localhost:9092 "${@:2}"; }
connect() { docker compose exec -T connect curl -s "$@"; }
check() { if [ "$2" = "$3" ]; then echo "ok    $1 ($2)"; else echo "FAIL  $1 (got $2, wanted $3)"; failures=$((failures + 1)); fi; }
task_state() { connect "http://localhost:8083/connectors/outbox-$1/status" | grep -o '"tasks":\[{"id":0,"state":"[A-Z]*"' | grep -o '[A-Z]*"$' | tr -d '"'; }
wait_state() { # service, wanted state, seconds
  for _ in $(seq 1 $(( $3 / 3 ))); do [ "$(task_state "$1")" = "$2" ] && return 0; sleep 3; done
  return 1
}
insert() { psql_db "$1" "SET ROLE $1_app; INSERT INTO outbox (aggregatetype, aggregateid, type, payload) VALUES ('note', 'note-1', 'note.changed.v1', '{\"n\":$2}');" > /dev/null; }
topic() { kafka kafka-console-consumer.sh --topic "evt.$1.note" --from-beginning --timeout-ms 6000 2>/dev/null | tr -d '\n'; }

echo "--- 0. set-up"
for svc in svc_1 svc_2; do
  for name in "evt.$svc.note" "cdc.$svc.public.heartbeat" "__debezium-heartbeat.cdc.$svc"; do
    kafka kafka-topics.sh --create --if-not-exists --topic "$name" --partitions 1 --replication-factor 1 > /dev/null 2>&1
  done
  sed "s/__SVC__/$svc/g" connector.template.json | connect -o /dev/null -X PUT -H 'content-type: application/json' --data-binary @- "http://localhost:8083/connectors/outbox-$svc/config"
done
wait_state svc_1 RUNNING 90; wait_state svc_2 RUNNING 90
insert svc_1 1; sleep 6
check "a first row is delivered" "$(topic svc_1)" '{"n":1}'

echo "--- 1. admin surfaces from the platform network"
check "Kafka's controller port is closed to the platform network" "$(docker compose exec -T probe bash -c 'timeout 3 bash -c "</dev/tcp/kafka/9093" 2>/dev/null; echo $?')" "1"
check "Kafka's client port is open to the platform network" "$(docker compose exec -T probe bash -c 'timeout 3 bash -c "</dev/tcp/kafka/9092" 2>/dev/null; echo $?')" "0"
check "the superuser cannot sign in from the platform network" "$(docker compose exec -T -e PGPASSWORD=spike-postgres-password probe psql -h postgres -U postgres -d svc_1 -c 'select 1' 2>&1 | grep -c 'pg_hba.conf rejects')" "1"
check "the replication role cannot sign in from the platform network" "$(docker compose exec -T -e PGPASSWORD=spike-debezium probe psql -h postgres -U debezium -d svc_1 -c 'select 1' 2>&1 | grep -c 'pg_hba.conf rejects')" "1"
check "a service role can sign in from the platform network" "$(docker compose exec -T -e PGPASSWORD=spike-app probe psql -h postgres -U svc_1_app -d svc_1 -Atc 'select 1' 2>&1)" "1"
# The port is tested, not the name: a name can resolve through the host's own DNS when no container answers to it.
check "Kafka Connect cannot be reached from the platform network" "$(docker compose exec -T probe bash -c 'timeout 3 bash -c "</dev/tcp/connect/8083" 2>/dev/null && echo reached || echo unreachable')" "unreachable"

slot() { psql_db postgres "SELECT $2 FROM pg_replication_slots WHERE slot_name = '$1_outbox'"; }

echo "--- 2. a database outage of ninety seconds"
docker compose stop postgres > /dev/null 2>&1
sleep 90
check "the connector task does not fail while the database is away" "$(task_state svc_1)" "RUNNING"
docker compose start postgres > /dev/null 2>&1
for _ in $(seq 1 40); do [ "$(slot svc_1 active 2>/dev/null)" = "t" ] && break; sleep 3; done
check "it reconnects by itself when the database returns" "$(slot svc_1 active)" "t"
insert svc_1 2; sleep 8
check "and publishing resumes" "$(topic svc_1)" '{"n":1}{"n":2}'

echo "--- 3. a replication slot lost to the size cap, with the supervisor stopped"
docker compose stop supervisor connect > /dev/null 2>&1
insert svc_2 1
psql_db svc_2 "INSERT INTO scratch (pad) SELECT repeat(md5(g::text), 40) FROM generate_series(1, 120000) g; CHECKPOINT;" > /dev/null
psql_db svc_2 "INSERT INTO scratch (pad) SELECT repeat(md5(g::text), 40) FROM generate_series(1, 20000) g; CHECKPOINT;" > /dev/null
check "Postgres marks the slot lost and keeps it" "$(slot svc_2 wal_status)" "lost"
insert svc_2 2
docker compose start connect > /dev/null 2>&1
wait_state svc_2 RUNNING 120; sleep 45
check "Kafka Connect reports the task as running" "$(task_state svc_2)" "RUNNING"
check "but the slot is not in use" "$(slot svc_2 active)" "f"
check "and nothing has been published" "$(topic svc_2)" ""
check "while Compose calls the container healthy" "$(docker compose ps connect --format '{{.Health}}')" "healthy"

echo "--- 4. the same, with the supervisor"
docker compose start supervisor > /dev/null 2>&1
for _ in $(seq 1 40); do [ "$(slot svc_2 active 2>/dev/null)" = "t" ] && break; sleep 3; done
check "the supervisor drops the lost slot and the connector takes a new one" "$(slot svc_2 'wal_status, active')" "reserved|t"
sleep 15
check "the outbox is re-read in commit order and nothing is lost" "$(topic svc_2)" '{"n":1}{"n":2}'
check "the neighbour, whose slot was lost with it, re-sends in order too" "$(topic svc_1)" '{"n":1}{"n":2}{"n":1}{"n":2}'
docker compose logs supervisor 2>/dev/null | grep -E "dropped|restarted" | sed 's/^[^|]*| /      supervisor: /' | tail -4

echo "--- 5. capabilities"
check "every container runs with all capabilities dropped" "$(docker compose ps -q | xargs docker inspect --format '{{.HostConfig.CapDrop}}' | grep -c 'ALL')" "5"
docker compose ps -q | xargs docker inspect --format '      {{.Name}} adds back {{.HostConfig.CapAdd}}'

if [ "$failures" -gt 0 ]; then echo "$failures check(s) failed"; exit 1; fi
echo "all checks passed"
