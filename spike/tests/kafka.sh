# shellcheck shell=bash
# Group kafka: the broker, kafka-init and the Connect worker (spec D-1 to D-4).

kx() { docker exec setpiece-kafka-1 "/opt/kafka/bin/$1" --bootstrap-server kafka:9092 --command-config /tmp/admin.properties "${@:2}"; }

kf_d1() {
  local h c leak
  h=$(docker inspect -f '{{.State.Health.Status}}' setpiece-kafka-1); echo "health=$h"
  [ "$h" = healthy ] || return 1
  leak=0
  for f in kafka_admin kafka_connect kafka_connect_producer; do
    docker inspect -f '{{json .Config.Cmd}}{{json .Config.Entrypoint}}{{json .Config.Env}}' setpiece-kafka-1 \
      | grep -qF "$(cat "secrets/$f")" && { echo "$f in inspect"; leak=1; }
  done
  [ "$leak" -eq 0 ] || return 1
  c=$(docker exec setpiece-kafka-1 grep -E '^(listeners|controller.quorum.voters)=' /tmp/server.properties); echo "$c"
  printf '%s\n' "$c" | grep -q 'CONTROLLER://127.0.0.1:9093' || return 1
  echo "cluster.id=$(docker exec setpiece-kafka-1 cat /var/lib/kafka/data/cluster.id)"
}
kf_d2() {
  local d u acls
  d=$(kx kafka-topics.sh --describe --topic ev.spike.example | head -n1); echo "$d"
  printf '%s\n' "$d" | grep -q 'PartitionCount: 3' || return 1
  u=$(kx kafka-configs.sh --describe --entity-type users | sed -n "s/^SCRAM credential configs for user-principal '\([^']*\)'.*/\1/p" | sort | tr '\n' ' ')
  echo "users: $u"
  [ "$u" = "admin connect connect-producer svc-collector svc-spike " ] || return 1
  acls=$(kx kafka-acls.sh --list | awk '
    /^Current ACLs for resource/ { match($0, /resourceType=[A-Z_]+/); rt = substr($0, RSTART + 13, RLENGTH - 13)
      match($0, /name=[^,]+/); nm = substr($0, RSTART + 5, RLENGTH - 5)
      match($0, /patternType=[A-Z]+/); pt = substr($0, RSTART + 12, RLENGTH - 12) }
    /\(principal=/ { match($0, /principal=[^,]+/); pr = substr($0, RSTART + 10, RLENGTH - 10)
      match($0, /operation=[A-Z_]+/); op = substr($0, RSTART + 10, RLENGTH - 10)
      print pr, op, rt, pt, nm }' | sort)
  diff <(printf '%s\n' "$acls") <(sort spike/expected-acls.txt)
}
kf_d3() {
  dc config --format json | jq -e '.services.connect.depends_on["kafka-init"].condition == "service_completed_successfully"' \
    && [ "$(docker inspect -f '{{.State.ExitCode}}' setpiece-kafka-init-1)" = 0 ]
}
kf_d4() {
  local h n p c
  h=$(docker inspect -f '{{.State.Health.Status}}' setpiece-connect-1)
  n=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' setpiece-connect-1)
  echo "health=$h networks=$n"
  [ "$h" = healthy ] && [ "$n" = "setpiece_data " ] || return 1
  p=$(docker exec setpiece-connect-1 curl -sS localhost:8083/connector-plugins)
  printf '%s\n' "$p" | grep -q 'io.debezium.connector.postgresql.PostgresConnector' || { echo "$p"; return 1; }
  c=$(docker exec setpiece-connect-1 curl -sS -o /dev/null -w '%{http_code}' localhost:8083/connectors); echo "GET /connectors $c"
  [ "$c" = 200 ]
}

check D-1 "Kafka healthy, no password in inspect, controller only on 127.0.0.1:9093" kf_d1
check D-2 "ev.spike.example has 3 partitions, the five SCRAM users exist, ACLs equal the expected set" kf_d2
check D-3 "connect waits on kafka-init, which exited 0" kf_d3
check D-4 "connect healthy on data only, Debezium Postgres plugin loaded, GET /connectors 200" kf_d4
