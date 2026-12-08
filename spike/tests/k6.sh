# shellcheck shell=bash
# Group k6: isolation and hardening across the finished base (K-6, K-6b, K-6c, K-6d).

K6_PROBE='const [h,p]=[process.argv[1],+process.argv[2]];const s=require("node:net").connect(p,h);s.setTimeout(2000);
s.on("connect",()=>{console.log("connected");process.exit(0)});s.on("timeout",()=>{console.log("timeout");process.exit(1)});
s.on("error",e=>{console.log(e.code);process.exit(1)})'

k6_try() {  # <network spec> <host> <port>: prints the result, exits 0 when it connects
  docker run --rm --network "$1" "$NODE_IMAGE" node -e "$K6_PROBE" "$2" "$3"
}
k6_ip() { docker inspect -f "{{(index .NetworkSettings.Networks \"setpiece_$2\").IPAddress}}" "setpiece-$1-1"; }
k6_nets() { docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$1"; }

# Sources: running base containers on services or ops and not on data, keycloak, and two fresh stand-ins.
k6_sources() {
  local c n
  for c in $(docker ps --filter label=com.docker.compose.project=setpiece --format '{{.Names}}'); do
    n=$(k6_nets "$c")
    case "$n" in *setpiece_data*) continue ;; esac
    case "$n" in *setpiece_services*|*setpiece_ops*) echo "container:$c" ;; esac
  done
  echo "container:setpiece-keycloak-1"
  echo "container:k6-standin-services"
  echo "container:k6-standin-ops"
}
k6_standins() {
  local n
  for n in services ops data; do
    docker rm -f "k6-standin-$n" > /dev/null 2>&1
    docker run -d --name "k6-standin-$n" --network "setpiece_$n" "$NODE_IMAGE" sleep 600 > /dev/null
  done
}
k6_closed() {  # <port> <sources...> -- <targets...>: every attempt must fail
  local port=$1 s t r bad=0 srcs=() tgts=()
  shift
  while [ "$1" != -- ]; do srcs+=("$1"); shift; done; shift
  tgts=("$@")
  for s in "${srcs[@]}"; do
    for t in "${tgts[@]}"; do
      r=$(k6_try "$s" "$t" "$port")
      echo "${s#container:} -> $t:$port $r"
      [ "$r" = connected ] && bad=1
    done
  done
  return "$bad"
}

k6_standins
mapfile -t _src < <(k6_sources)
_cip=$(k6_ip connect data)
check K-6 "no source on services or ops, nor keycloak, reaches Connect's REST API" \
  k6_closed 8083 "${_src[@]}" -- connect "$_cip"
check K-6-control "a container on data reaches Connect's REST API by name and address" \
  bash -c "docker run --rm --network setpiece_data $NODE_IMAGE node -e '$K6_PROBE' connect 8083 && docker run --rm --network setpiece_data $NODE_IMAGE node -e '$K6_PROBE' $_cip 8083"
check K-6-9093 "no source, a data stand-in included, reaches Kafka's controller port" \
  k6_closed 9093 "${_src[@]}" container:k6-standin-data -- kafka "$(k6_ip kafka services)" "$(k6_ip kafka data)"
check K-6-9093-control "kafka:9092 is reachable from services, and 9093 listens inside Kafka" \
  bash -c "docker run --rm --network setpiece_services $NODE_IMAGE node -e '$K6_PROBE' kafka 9092 && docker run --rm --network container:setpiece-kafka-1 $NODE_IMAGE node -e '$K6_PROBE' 127.0.0.1 9093"
docker rm -f k6-standin-services k6-standin-ops k6-standin-data > /dev/null 2>&1
unset _src _cip

k6_b() {
  local c j bad=0
  for c in otel-collector otel-hostmetrics; do
    j=$(docker inspect "setpiece-$c-1")
    jq -r --arg c "$c" '.[0] | "\($c): mounts=\([.Mounts[].Source]) capadd=\(.HostConfig.CapAdd)"' <<< "$j"
    # The OTel Collector holds its own two secret files for the slot and consumer-lag receivers (06-06); never the
    # secrets folder or another's file (K-6 "can read its own mounted secrets and no other's").
    own='[]'
    [ "$c" = otel-collector ] && own=$(jq -nc --arg s "$ROOT/secrets" '[$s + "/monitor_db_password", $s + "/kafka_svc_collector"]')
    jq -e --arg s "$ROOT/secrets" --argjson own "$own" '.[0] | ([.Mounts[].Source] | all(. != "/var/run/docker.sock" and (startswith("/var/lib/docker/containers") | not)
        and ((startswith($s) | not) or (. as $m | $own | index($m) != null))))
      and ((.HostConfig.CapAdd // []) | length == 0)' <<< "$j" > /dev/null || bad=1
  done
  return "$bad"
}
check K-6b "the Collectors mount no Docker socket, container logs or secrets beyond their own, and add no capability" k6_b

k6_c() {
  local c bnd bad=0
  for c in $(docker ps --filter label=com.docker.compose.project=setpiece --format '{{.Names}}' | sort); do
    bnd=$(docker run --rm --pid "container:$c" "$NODE_IMAGE" sh -c 'sed -n "s/^CapBnd:\t//p" /proc/1/status')
    echo "$c capadd=$(docker inspect -f '{{.HostConfig.CapAdd}}' "$c") CapBnd=$bnd"
    [ $(( 0x$bnd >> 13 & 1 )) -eq 0 ] || { echo "  NET_RAW in the bounding set"; bad=1; }
  done
  return "$bad"
}
check K-6c "no long-running container holds CAP_NET_RAW" k6_c

k6_d() {
  local imgs want running bad=0 c i
  imgs=$(dco config --images) || return 1
  want=$(dco config --format json | jq -r '[.services[].image] | unique | length')
  [ "$want" -ge 1 ] && [ "$(printf '%s\n' "$imgs" | grep -c .)" -ge "$want" ] && [ "$(printf '%s\n' "$imgs" | grep -vc '@sha256:')" -eq 0 ] || bad=1
  running=$(docker ps --filter label=com.docker.compose.project=setpiece --format '{{.Names}}')
  [ -n "$running" ] || bad=1
  for c in $running; do
    i=$(docker inspect -f '{{.Config.Image}}' "$c"); echo "$c $i"
    [[ $i == *@sha256:* ]] || bad=1
  done
  return "$bad"
}
check K-6d "every image in the config and every running container is pinned by digest" k6_d
