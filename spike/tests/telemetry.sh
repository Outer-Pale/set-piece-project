# shellcheck shell=bash
# Group telemetry: the Collector rules, late logs, retention and recreate, Grafana local only (I-1 to I-4).

tl_in() { docker exec setpiece-otel-lgtm-1 curl -sS "$@"; }
tl_port() { local v; v=$(awk -F= -v k="$1" '$1 == k {print $2}' .env 2>/dev/null | tail -n1); printf '%s' "${v:-$2}"; }

tl_i1_collector() {
  local j
  j=$(docker inspect setpiece-otel-collector-1)
  jq -r '.[0] | "user=\(.Config.User) capadd=\(.HostConfig.CapAdd) capdrop=\(.HostConfig.CapDrop) log=\(.HostConfig.LogConfig.Type) mounts=\([.Mounts[].Destination]) ports=\(.HostConfig.PortBindings)"' <<< "$j"
  jq -e '.[0] | (.Config.User | test("^[1-9]")) and ((.HostConfig.CapAdd // []) | length == 0)
    and (.HostConfig.CapDrop | index("ALL") != null) and .HostConfig.LogConfig.Type == "local"
    and ([.Mounts[].Destination] | sort == ["/etc/otelcol/config.yaml", "/run/secrets/kafka_svc_collector", "/run/secrets/monitor_db_password"])
    and ([.HostConfig.PortBindings[][] | .HostIp] | all(. == "127.0.0.1"))' <<< "$j" > /dev/null
}
tl_i1_hostmetrics() {
  local j uid others
  j=$(docker inspect setpiece-otel-hostmetrics-1)
  uid=$(jq -r '.[0].Config.User' <<< "$j")
  others=$(docker ps -q --filter label=com.docker.compose.project=setpiece | xargs docker inspect -f '{{.Name}} {{.Config.User}}' | grep -v otel-hostmetrics-1 | awk -v u="$uid" '$2 == u')
  jq -r '.[0] | "networks=\([.NetworkSettings.Networks | keys[]]) mounts=\([.Mounts[] | .Source]) log=\(.HostConfig.LogConfig.Type) user=\(.Config.User)"' <<< "$j"
  echo "other containers with uid $uid: ${others:-none}"
  [ -z "$others" ] && jq -e '.[0] | ([.NetworkSettings.Networks | keys[]] == ["setpiece_ops"])
    and ([.Mounts[] | .Source] | all(test("/proc|docker.sock|/var/lib/docker/containers|/secrets") | not))
    and .HostConfig.LogConfig.Type == "fluentd"' <<< "$j" > /dev/null
}
tl_sidecars() {
  local c h m bad=0
  for c in otel-collector otel-hostmetrics; do
    h=$(docker inspect -f '{{.State.Health.Status}}' "setpiece-$c-health-1")
    m=$(docker inspect -f '{{.HostConfig.NetworkMode}}' "setpiece-$c-health-1")
    echo "$c-health: $h, network_mode $m; $c's own health: $(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}absent{{end}}' "setpiece-$c-1")"
    [ "$h" = healthy ] || bad=1
  done
  return "$bad"
}

check I-1-collector "Collector non-root, no capability, only its config and its own two secrets mounted, port on 127.0.0.1, logs local" tl_i1_collector
check I-1-hostmetrics "host-metrics Collector on ops only, own uid, no host mounts, logs through fluentd" tl_i1_hostmetrics
check I-1-lgtm "otel-lgtm logs with the local driver" test "$(docker inspect -f '{{.HostConfig.LogConfig.Type}}' setpiece-otel-lgtm-1)" = local
check A-8-sidecar "both Collector health sidecars are healthy" tl_sidecars

# I-2: a container started while the Collector is down starts, and its lines arrive later.
_marker="late-$(date +%s)-$RANDOM"
_fport=$(tl_port FLUENT_PORT 24224)
dc stop otel-collector > /dev/null 2>&1
docker rm -f spike-late-logger > /dev/null 2>&1
docker run -d --name spike-late-logger --log-driver fluentd \
  --log-opt "fluentd-address=tcp://127.0.0.1:$_fport" --log-opt fluentd-async=true --log-opt mode=non-blocking \
  --log-opt tag=spike-late-logger "$NODE_IMAGE" node -e "setInterval(() => console.log('$_marker'), 5000)" > /dev/null
sleep 3
check I-2-starts "a container started while the Collector is down is running" \
  test "$(docker inspect -f '{{.State.Running}}' spike-late-logger)" = true
dc up -d otel-collector > /dev/null 2>&1
dc up -d --force-recreate otel-collector-health > /dev/null 2>&1
tl_i2_arrives() {
  local i n
  for i in $(seq 1 36); do
    n=$(tl_in -G localhost:3100/loki/api/v1/query_range --data-urlencode "query={service_name=~\".+\"} |= \"$_marker\"" \
      --data-urlencode "since=15m" | jq '[.data.result[].values[]] | length')
    [ "${n:-0}" -gt 0 ] && { echo "$n lines with the marker after ${i}x5 s"; return 0; }
    sleep 5
  done
  echo "no line with the marker after 180 s"; return 1
}
check I-2-arrives "its lines reach Loki once the Collector is back" tl_i2_arrives
docker rm -f spike-late-logger > /dev/null 2>&1

# O-1, O-2 (plan 06-06): the Collector measures slot lag as `monitor` and consumer lag as `svc-collector` itself.
# K-3 made a slot and K-5 a consumer group earlier in `all`. Scraped every 15 s, so allow two minutes.
tl_series() {
  local i out
  for i in $(seq 1 24); do
    out=$(tl_in -G localhost:9090/api/v1/series --data-urlencode "match[]={__name__=~\"$1\"}" | jq -c '[.data[] | del(.service_name, .service_instance_id, .job, .instance)] | .[:3]')
    [ "$out" != "[]" ] && [ -n "$out" ] && { echo "$out"; return 0; }
    sleep 5
  done
  echo "no series matching $1 after 120 s"; return 1
}
tl_slot() { tl_series 'postgresql_replication_slot_lag.*' && tl_series 'postgresql_replication_slot_max_wal_keep_size.*'; }
check O-1-slot-lag "the Collector reports replication slot lag and the slot size limit" tl_slot
# Lag needs a group with committed offsets (K-5's reader commits none): read one record as a probe group.
tl_lag_group() {
  docker exec setpiece-kafka-1 /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server kafka:9092 \
    --consumer.config /tmp/admin.properties --topic ev.spike.example --group spike-lag-probe --from-beginning \
    --max-messages 1 --timeout-ms 15000 > /dev/null 2>&1
  tl_series 'kafka_consumer_group_lag.*'
}
check O-2-consumer-lag "the Collector reports Kafka consumer group lag" tl_lag_group

# O-3 (plan 06-09): the alert rules load from their file and evaluate without error. A bad rule file stops
# Grafana from starting at all, so this also guards otel-lgtm's health.
tl_rules() {
  local p i out
  p=$(cat secrets/grafana_admin_password)
  for i in $(seq 1 20); do
    out=$(curl -s -u "admin:$p" "127.0.0.1:$(tl_port GRAFANA_PORT 3000)/api/prometheus/grafana/api/v1/rules" \
      | jq -r '.data.groups[] | select(.name == "setpiece") | .rules[] | "\(.name): health \(.health), \(.state)"')
    [ "$(grep -c 'health ok' <<<"$out")" = 3 ] && { echo "$out"; return 0; }
    sleep 5
  done
  echo "${out:-no setpiece rule group}"; return 1
}
check O-3-rules "Grafana loads the three alert rules from grafana/alerting and evaluates them" tl_rules

# I-3: retention as configured, and data survives a recreate. The -q greps read a here-string, not a pipe:
# under pipefail an early-exiting grep -q could fail the check on printf's broken pipe.
tl_flag() { tl_in localhost:9090/api/v1/status/flags | jq -r '.data["storage.tsdb.retention.time"]'; }
check I-3-retention "Prometheus keeps metrics 35 days ($(tl_flag); Prometheus prints 35d as 5w)" bash -c "case \"$(tl_flag)\" in 35d|5w) true ;; *) false ;; esac"
tl_loki() {
  local c
  c=$(tl_in localhost:3100/config)
  printf '%s\n' "$c" | grep -E '^\s*(retention_enabled|retention_period):'
  grep -Eq '^\s*retention_enabled: true' <<<"$c" && grep -Eq '^\s*retention_period: (168h|1w|7d)' <<<"$c"
}
check I-3-logs-retention "Loki keeps logs 7 days" tl_loki
tl_tempo() {
  local c
  c=$(tl_in localhost:3200/status/config)
  printf '%s\n' "$c" | grep -E 'block_retention'
  grep -Eq 'block_retention: (168h0m0s|168h|1w)' <<<"$c"
}
check I-3-traces-retention "Tempo keeps traces 7 days" tl_tempo
_metric="spike_marker_$RANDOM"
tl_push() {
  docker exec -i setpiece-otel-lgtm-1 curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' \
    --data-binary @- localhost:4318/v1/metrics <<JSON
{"resourceMetrics":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"spike"}}]},
 "scopeMetrics":[{"metrics":[{"name":"$_metric","gauge":{"dataPoints":[{"asDouble":1,"timeUnixNano":"$(date +%s%N)"}]}}]}]}]}
JSON
}
tl_has_metric() {
  local i
  for i in $(seq 1 24); do
    tl_in -G localhost:9090/api/v1/series --data-urlencode "match[]={__name__=~\"$_metric.*\"}" | jq -e '.data | length > 0' > /dev/null && return 0
    sleep 5
  done
  return 1
}
tl_recreate() {
  echo "push: $(tl_push)"
  tl_has_metric || { echo "marker metric never arrived"; return 1; }
  dc up -d --force-recreate otel-lgtm > /dev/null 2>&1
  dc up -d --wait otel-lgtm > /dev/null 2>&1 || return 1
  tl_has_metric && echo "$_metric still there after the recreate"
}
check I-3-recreate "a metric pushed before force-recreate otel-lgtm is still there after" tl_recreate

# I-4: Grafana on 127.0.0.1 only, anonymous off, admin password from the secret file.
_gport=$(tl_port GRAFANA_PORT 3000)
check I-4-local "otel-lgtm publishes only on 127.0.0.1 ($(docker port setpiece-otel-lgtm-1 | tr '\n' ' '))" \
  bash -c '! docker port setpiece-otel-lgtm-1 | grep -qv "127.0.0.1:"'
check I-4-anon-off "anonymous /api/org is 401" \
  test "$(curl -s -o /dev/null -w '%{http_code}' "127.0.0.1:$_gport/api/org")" = 401
tl_admin() {
  local code
  code=$({ printf 'user = "admin:'; cat secrets/grafana_admin_password; printf '"\n'; } \
    | curl -s -o /dev/null -w '%{http_code}' -K - "127.0.0.1:$_gport/api/user")
  echo "status $code"; [ "$code" = 200 ]
}
check I-4-admin-from-file "admin signs in with the password from the secret file" tl_admin
unset _marker _fport _metric _gport
