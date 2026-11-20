#!/bin/bash
# Recovery spike: what Compose will not do. Every 20 s it restarts failed connector tasks through
# Kafka Connect's REST interface and drops replication slots that Postgres has marked lost, so that
# the connector re-reads its outbox (snapshot.mode=when_needed). It holds only the replication role.
# The password comes from a mounted secret file. It is read here, not passed in the container's environment.
PGPASSWORD="$(cat /run/secrets/debezium_password)"
export PGPASSWORD
http() { # method path
  exec 3<>/dev/tcp/connect/8083 || return 1
  printf '%s %s HTTP/1.1\r\nHost: connect\r\nContent-Length: 0\r\nConnection: close\r\n\r\n' "$1" "$2" >&3
  cat <&3
  exec 3<&-
}
while true; do
  for database in svc_1 svc_2; do
    for slot in $(psql -h postgres -U debezium -d "$database" -Atc "SELECT slot_name FROM pg_replication_slots WHERE database = current_database() AND wal_status = 'lost' AND NOT active" 2>/dev/null); do
      psql -h postgres -U debezium -d "$database" -Atc "SELECT pg_drop_replication_slot('$slot')" > /dev/null 2>&1 && echo "$(date -u +%T) dropped lost slot $slot"
    done
  done
  status=$(http GET '/connectors?expand=status' 2>/dev/null)
  for name in $(printf '%s' "$status" | grep -o '"name":"[^"]*"' | sort -u | cut -d'"' -f4); do
    if printf '%s' "$status" | grep -o "\"name\":\"$name\".*" | grep -q '"state":"FAILED"'; then
      http POST "/connectors/$name/restart?includeTasks=true&onlyFailed=true" > /dev/null 2>&1 && echo "$(date -u +%T) restarted failed tasks of $name"
    fi
  done
  sleep 20
done
