# shellcheck shell=bash
# Group k5: Node 26 with @platformatic/kafka reads as the read-only principal svc-spike and cannot
# produce (K-5); Kafka's controller port is closed to the services network (K-5b).

k5_run() {  # <script> [args...]: node 26 on setpiece_services, uid 65532, only svc-spike's secret mounted
  docker run --rm --network setpiece_services --user 65532:65532 \
    -v "$ROOT/spike/k5:/k5:ro" -v "$ROOT/secrets/kafka_svc_spike:/run/secrets/kafka_svc_spike:ro" \
    -w /k5 "$NODE_IMAGE" node "$@"
}
k5_deps() {
  [ -d spike/k5/node_modules/@platformatic/kafka ] && return 0
  docker run --rm -v "$ROOT/spike/k5:/k5" -w /k5 "$NODE_IMAGE" npm ci --ignore-scripts --no-audit --no-fund
}
k5_p_read() {  # <ce_id>
  local out last
  out=$(k5_run consume.mjs "$1") || { printf '%s\n' "$out"; return 1; }
  last=$(printf '%s\n' "$out" | tail -n1)
  echo "$last"
  jq -e --arg id "$1" '.headers.ce_id == $id and .headers.ce_source == "spike" and .headers.ce_specversion == "1.0"
    and .headers.ce_type == "spike.example.created" and (.key | startswith("k3-")) and (.value | fromjson | .n == 1)' <<< "$last"
}
k5_p_refused() { local out; out=$(k5_run produce.mjs); echo "$out"; [[ $out == REFUSED* ]]; }
k5_port() {  # <host> <port>: exit 0 when it connects
  in_net services 'const s=require("node:net").connect(+process.argv[2],process.argv[1]);s.setTimeout(2000);
    s.on("connect",()=>{console.log("connected");process.exit(0)});
    s.on("timeout",()=>{console.log("timeout");process.exit(1)});
    s.on("error",e=>{console.log(e.code);process.exit(1)})' "$1" "$2"
}
k5_p_9093_closed() { ! k5_port kafka 9093; }

check K-5-deps "the reader's dependencies are installed from the lockfile" k5_deps
if [ -n "${K3_CE_ID:-}" ]; then
  check K-5 "svc-spike reads the K-3 record with its key and headers" k5_p_read "$K3_CE_ID"
else
  check K-5 "run k3 first in the same invocation" false
fi
check K-5-produce-refused "svc-spike cannot produce to ev.spike.example" k5_p_refused
check K-5b-9093 "kafka:9093 is not reachable from services" k5_p_9093_closed
check K-5b-9092 "kafka:9092 is reachable from services" k5_port kafka 9092
