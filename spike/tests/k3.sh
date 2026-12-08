# shellcheck shell=bash
# Group k3: a hand-made outbox reaches Kafka through Debezium with the §4.2 headers (K-3 to K-3d).
# Needs the overlay group first. Sets K3_CE_ID for the k5 group.

k3_sql() { docker exec -u postgres setpiece-postgres-1 psql -d "${2:-spike}" -v ON_ERROR_STOP=1 -tAc "$1"; }
k3_rest() {  # <method> <path> [body file]
  if [ -n "${3:-}" ]; then
    docker exec -i setpiece-connect-1 curl -sS -X "$1" -H 'Content-Type: application/json' --data-binary @- "localhost:8083$2" < "$3"
  else
    docker exec setpiece-connect-1 curl -sS -X "$1" "localhost:8083$2"
  fi
}
k3_kx() { docker exec setpiece-kafka-1 "/opt/kafka/bin/$1" --bootstrap-server kafka:9092 --command-config /tmp/admin.properties "${@:2}"; }
# k3_consume <topic> [partition offset]: one line per record, "headers=>key=>value", headers joined by |~|.
k3_consume() {
  local from=(--from-beginning)
  [ -n "${2:-}" ] && from=(--partition "$2" --offset "$3")
  k3_kx kafka-console-consumer.sh --topic "$1" "${from[@]}" --timeout-ms 15000 \
    --formatter-property print.key=true --formatter-property print.headers=true \
    --formatter-property 'headers.separator=|~|' --formatter-property 'key.separator==>' \
    --formatter-property 'headers.key.separator=:' 2>/dev/null
}
k3_end() { k3_kx kafka-get-offsets.sh --topic "$1" 2>/dev/null | awk -F: '{s += $3} END {print s + 0}'; }
k3_state() { k3_rest GET /connectors/spike/status | jq -r '[.connector.state] + [.tasks[]?.state] | join(",")'; }
k3_wait_state() {  # <state>
  local i s
  for i in $(seq 1 60); do
    s=$(k3_state 2>/dev/null); [ "$s" = "$1,$1" ] || [ "$s" = "$1" ] && { echo "state $s after ${i}x2 s"; return 0; }
    sleep 2
  done
  echo "state $s, wanted $1"; return 1
}
k3_insert() {  # <ce_id> <topic> <aggregateid> <seq-ish version> [forged]
  local forged=${5:+"'$5'"}
  k3_sql "set role spike_owner; insert into chassis_outbox (id, kind, topic, aggregatetype, aggregateid, type, payload,
    ce_subject, ce_dataschema, ce_tenantid, ce_aggregateversion, ce_correlationid, ce_causationid, ce_traceparent,
    ce_authtype, ce_authid, ce_authclaims, ce_forged) values ('$1', 'event', '$2', 'example', '$3', 'spike.example.created',
    '{\"n\": $4, \"note\": \"k3\"}', 'example/$3', 'https://schemas.setpiece.invalid/spike/example.created/1',
    '0b9e5ab8-1f4e-4b55-9d6c-2c5c1c3a7e01', $4, 'corr-$1', 'cause-$1', '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01',
    'user', 'sub-k3', '{\"client_id\": \"edge, \\\"quoted\\\"\"}', ${forged:-null})" > /dev/null
}
k3_find() {  # <topic> <ce_id>: wait up to 60 s for the record
  local i line
  for i in 1 2 3 4; do
    line=$(k3_consume "$1" | grep -F "|~|ce_id:$2|~|" | head -n1)
    [ -n "$line" ] && { printf '%s\n' "$line"; return 0; }
  done
  return 1
}
k3_hdr() { printf '%s\n' "${1%%=>*}" | sed 's/|~|/\n/g' | sed -n "s/^$2://p"; }
k3_hdr_count() { printf '%s\n' "${1%%=>*}" | sed 's/|~|/\n/g' | grep -c "^$2:"; }
k3_key() { local r=${1#*=>}; printf '%s\n' "${r%%=>*}"; }
k3_val() { local r=${1#*=>}; printf '%s\n' "${r#*=>}"; }

k3_register() {
  k3_rest PUT /connectors/spike/config spike/connect-spike.json | jq -c '{name, type}' || return 1
  k3_wait_state RUNNING
}
k3_p_headers() {  # <record> <ce_id> <aggregateid>
  local r=$1 bad=0 h want got
  for h in ce_id:"$2" ce_type:spike.example.created ce_subject:"example/$3" \
    ce_dataschema:https://schemas.setpiece.invalid/spike/example.created/1 ce_tenantid:0b9e5ab8-1f4e-4b55-9d6c-2c5c1c3a7e01 \
    ce_correlationid:"corr-$2" ce_causationid:"cause-$2" ce_traceparent:00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01 \
    ce_authtype:user ce_authid:sub-k3 'ce_authclaims:{"client_id": "edge, \"quoted\""}'; do
    want=${h#*:}; got=$(k3_hdr "$r" "${h%%:*}")
    echo "${h%%:*}: $got"
    [ "$got" = "$want" ] || { echo "  wanted: $want"; bad=1; }
  done
  got=$(k3_hdr "$r" ce_aggregateversion); echo "ce_aggregateversion: $got"; [ "$((got))" -eq 1 ] || bad=1
  got=$(k3_hdr "$r" ce_time); echo "ce_time: $got"
  date -d "$got" > /dev/null 2>&1 || bad=1
  return "$bad"
}

check K-3-register "connector spike registered and RUNNING" k3_register

K3_CE_ID=$(cat /proc/sys/kernel/random/uuid)
_agg="k3-$(date +%s)"
k3_insert "$K3_CE_ID" ev.spike.example "$_agg" 1
_rec=$(k3_find ev.spike.example "$K3_CE_ID")
echo "record: $_rec"
check K-3-key "key is the plain aggregateid ($(k3_key "$_rec"))" test "$(k3_key "$_rec")" = "$_agg"
check K-3-value "value is the payload object, no schema envelope" \
  jq -e '.n == 1 and .note == "k3" and (has("schema") | not) and (has("payload") | not)' <<< "$(k3_val "$_rec")"
check K-3-headers "every ce_* column arrives as its header" k3_p_headers "$_rec" "$K3_CE_ID" "$_agg"
check K-3-specversion "ce_specversion is 1.0 ($(k3_hdr "$_rec" ce_specversion))" test "$(k3_hdr "$_rec" ce_specversion)" = 1.0
check K-3-content-type "content-type is application/json" test "$(k3_hdr "$_rec" content-type)" = application/json
check K-3-source "exactly one ce_source and it is spike ($(k3_hdr_count "$_rec" ce_source) x $(k3_hdr "$_rec" ce_source))" \
  test "$(k3_hdr_count "$_rec" ce_source):$(k3_hdr "$_rec" ce_source)" = 1:spike

_id=$(cat /proc/sys/kernel/random/uuid)
k3_insert "$_id" ev.spike.example "$_agg" 2 forged
_rec=$(k3_find ev.spike.example "$_id")
echo "forged-row headers: ${_rec%%=>*}"
check K-3-source-forged "a row setting ce_source to 'forged' still arrives with one ce_source, spike" \
  test "$(k3_hdr_count "$_rec" ce_source):$(k3_hdr "$_rec" ce_source)" = 1:spike

# K-3b: rows naming another service's topic or Connect's own topic are dropped.
_o1=$(k3_end ev.other.example); _o2=$(k3_end connect-configs)
k3_insert "$(cat /proc/sys/kernel/random/uuid)" ev.other.example "$_agg-b" 1
k3_insert "$(cat /proc/sys/kernel/random/uuid)" connect-configs "$_agg-c" 1
_id=$(cat /proc/sys/kernel/random/uuid)
k3_insert "$_id" ev.spike.example "$_agg" 3
_rec=$(k3_find ev.spike.example "$_id")
check K-3b-next "the valid row after the foreign rows still arrives" test -n "$_rec"
check K-3b-other "ev.other.example end offset unchanged ($_o1 -> $(k3_end ev.other.example))" test "$(k3_end ev.other.example)" = "$_o1"
check K-3b-configs "connect-configs end offset unchanged ($_o2 -> $(k3_end connect-configs))" test "$(k3_end connect-configs)" = "$_o2"

# K-3c: on a quiet spike database, the heartbeat keeps cdc_spike moving while other databases write WAL.
k3_lsn() { k3_sql "select confirmed_flush_lsn from pg_replication_slots where slot_name = 'cdc_spike'" postgres; }
k3_c() {
  local before after interval wait pid
  interval=$(jq -r '."heartbeat.interval.ms"' spike/connect-spike.json)
  wait=$((interval * 2 / 1000 + 10))
  k3_sql "create table if not exists k3c_scratch (at timestamptz)" postgres > /dev/null
  before=$(k3_lsn)
  ( end=$((SECONDS + wait)); while [ "$SECONDS" -lt "$end" ]; do
      k3_sql "insert into k3c_scratch select now() from generate_series(1, 1000)" postgres > /dev/null; sleep 1
    done ) &
  pid=$!
  wait "$pid"
  after=$(k3_lsn)
  echo "interval ${interval} ms, waited ${wait} s, confirmed_flush_lsn $before -> $after"
  [ "$(k3_sql "select '$after'::pg_lsn > '$before'::pg_lsn" postgres)" = t ]
}
check K-3c "the heartbeat moves cdc_spike's confirmed_flush_lsn on a quiet database" k3_c

# K-3d: after the offsets are deleted, the re-snapshot comes out in seq order.
k3_d() {
  local agg ids=() i id start out got
  agg="k3d-$(date +%s)"
  for i in 1 2 3 4 5; do id=$(cat /proc/sys/kernel/random/uuid); ids+=("$id"); k3_insert "$id" ev.spike.example "$agg" "$i"; done
  k3_find ev.spike.example "${ids[4]}" > /dev/null || { echo "5th row never arrived"; return 1; }
  start=$(k3_kx kafka-get-offsets.sh --topic ev.spike.example 2>/dev/null)
  echo "end offsets before re-snapshot: $(tr '\n' ' ' <<< "$start")"
  k3_rest PUT /connectors/spike/stop > /dev/null; k3_wait_state STOPPED || return 1
  k3_rest DELETE /connectors/spike/offsets | jq -c . || return 1
  k3_rest PUT /connectors/spike/resume > /dev/null; k3_wait_state RUNNING || return 1
  sleep 10
  # The key decides the partition, so all five rows of one aggregate are in one partition.
  out=""
  while IFS=: read -r _ p o; do
    out+=$(k3_consume ev.spike.example "$p" "$o" | grep -F "=>$agg=>")$'\n'
  done <<< "$start"
  got=$(printf '%s' "$out" | grep -o '|~|ce_id:[^|]*' | cut -d: -f2 | tr '\n' ' ')
  echo "re-snapshot ce_ids of $agg: $got"
  [ "$got" = "${ids[*]} " ]
}
check K-3d "after deleting the offsets, the re-snapshot delivers the rows in seq order" k3_d
unset _agg _rec _id _o1 _o2
