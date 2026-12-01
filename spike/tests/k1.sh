# shellcheck shell=bash
# Group k1: Kong's edge work (K-1 a to e, F-1). Sourced by scripts/spike-check.

K1B_DIR=.planning/phases/01-host-and-gateway-proven

# ---------------------------------------------------------------- off-host mode
k1_from_mode() {
  local port=${FROM_PORT:-${KONG_PUBLISH_PORT:-443}}
  local url="https://$FROM_HOST:$port"
  local body real xff i code last=000

  body=$(curl -ksS -H 'Authorization: Bearer spike-good' -H 'X-Forwarded-For: 1.2.3.4' "$url/spike/echo")
  real=$(printf '%s' "$body" | grep -o '"x-real-ip":"[^"]*"' | head -n 1 | cut -d'"' -f4)
  xff=$(printf '%s' "$body" | grep -o '"x-forwarded-for":"[^"]*"' | head -n 1 | cut -d'"' -f4)
  check K-1b-real-ip "echo saw x-real-ip equal to --self ($FROM_SELF)" test "$real" = "$FROM_SELF"
  check K-1b-forged-xff "x-forwarded-for equals --self alone with a forged X-Forwarded-For (got '$xff')" test "$xff" = "$FROM_SELF"

  for i in 1 2 3 4 5 6; do
    code=$(curl -ksS -o /dev/null -w '%{http_code}' -H 'Authorization: Bearer spike-good' \
      -H "X-Forwarded-For: 10.9.8.$i" "$url/spike/limited")
    last=$code
  done
  check K-1b-bucket "6 requests with different forged X-Forwarded-For end in 429 (last: $last)" test "$last" = 429
  not_run K-1b-two-buckets "two clients get separate buckets" "one off-host source (Harry, 2026-12-01)"
}

# ------------------------------------------------------------------- host mode
k1_stub_clear() { dco exec -T edge-auth node -e 'fetch("http://127.0.0.1:8080/_spike/recorded",{method:"DELETE"}).then(r=>r.text()).then(console.log)'; }
k1_stub_recorded() { dco exec -T edge-auth node -e 'fetch("http://127.0.0.1:8080/_spike/recorded").then(r=>r.text()).then(console.log)'; }
k1_stub_delay() { dco exec -T edge-auth node -e 'fetch("http://127.0.0.1:8080/_spike/delay/"+process.argv[1],{method:"PUT"}).then(r=>r.text()).then(console.log)' "$1"; }

k1_wait_healthy() {
  local c=$1 i s
  for i in $(seq 1 30); do
    s=$(docker inspect -f '{{.State.Health.Status}}' "$c" 2>/dev/null || true)
    [ "$s" = healthy ] && return 0
    sleep 2
  done
  echo "$c not healthy: $s"
  return 1
}

k1_f1_one_port() { test "$(docker port setpiece-kong-1 | wc -l)" -eq 1; }
k1_f1_admin_off() { docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' setpiece-kong-1 | grep -qx 'KONG_ADMIN_LISTEN=off'; }
k1_f1_no_8001() {
  in_ns setpiece-kong-1 'const s=require("node:net").connect(8001,"127.0.0.1");s.on("connect",()=>{console.log("connected");process.exit(1)});s.on("error",e=>{console.log("refused: "+e.code);process.exit(0)})'
}

k1_echo_header() { jq -r --arg h "$2" '.headers[$h] // empty' <<< "$1"; }

# Predicates: each takes its inputs as arguments and exits 0 on success.
k1_p_headers() {  # <echo headers json>
  jq -e '(.authorization | test("^Bearer stub-internal-"))
    and (has("cookie") | not) and (has("x-chassis-internal-token") | not)
    and (has("x-forwarded-user") | not) and (has("x-remote-user") | not)
    and (.["x-chassis-correlation-id"] | test("^[0-9a-f-]{36}$"))
    and (.["x-chassis-budget-ms"] == "5000")' <<< "$1"
}
k1_p_xff() {  # <xff> <real ip>
  case "$1" in *1.2.3.4*) return 1 ;; esac
  [ -n "$2" ] && [ "$1" = "$2" ]
}
k1_p_body() {  # <recorded json>
  jq -e 'length == 1 and .[0].authorization == "Bearer spike-good" and .[0].route == "spike-echo"
    and .[0].method == "GET" and .[0].path == "/spike/echo"' <<< "$1"
}
k1_p_hostile() {  # <recorded json> <status> <header file> <body file>
  jq -e --arg a 'a"b\c' '.[0].authorization == $a' <<< "$1" \
    && [ "$2" = 401 ] \
    && grep -qi '^content-type: application/problem+json' "$3" \
    && jq -e '.status == 401' "$4"
}
k1_p_limit() {  # <429 count> <recorded json>
  [ "$1" -ge 3 ] && jq -e 'length == 5' <<< "$2"
}
k1_p_nofail() { ! grep -q '^FAIL' "$1"; }

k1_host_mode() {
  local url code resp rec xff real hf bf
  url=$(kong_url)
  hf=$(mktemp)
  bf=$(mktemp)

  check F-1-one-port "Kong publishes exactly one port mapping" k1_f1_one_port
  check F-1-admin-off "KONG_ADMIN_LISTEN=off in the container environment" k1_f1_admin_off
  check F-1-no-8001 "nothing listens on 127.0.0.1:8001 in Kong's namespace" k1_f1_no_8001

  # K-1 a and d: hostile request, then what the echo and the stub saw.
  k1_stub_clear > /dev/null
  resp=$(curl -ksS -H 'Authorization: Bearer spike-good' -H 'Cookie: sid=forged' \
    -H 'x-chassis-internal-token: forged' -H 'X-Forwarded-User: mallory' \
    -H 'X-Remote-User: mallory' -H 'X-Forwarded-For: 1.2.3.4' "$url/spike/echo")
  xff=$(k1_echo_header "$resp" x-forwarded-for)
  real=$(k1_echo_header "$resp" x-real-ip)
  check K-1a-headers "echo saw the stub's Authorization, correlation id and budget, and none of the client's identity headers" \
    k1_p_headers "$(jq -c '.headers' <<< "$resp")"
  check K-1d-xff "forged X-Forwarded-For 1.2.3.4 did not reach the upstream; x-forwarded-for equals x-real-ip (xff='$xff', real='$real')" \
    k1_p_xff "$xff" "$real"
  rec=$(k1_stub_recorded)
  check K-1a-body "stub recorded the client's Authorization with route, method and path" k1_p_body "$rec"

  # Hostile Authorization value: recorded byte-exact, stub's 401 Problem reaches the client unchanged.
  k1_stub_clear > /dev/null
  code=$(curl -ksS -o "$bf" -D "$hf" -w '%{http_code}' -H 'Authorization: a"b\c' "$url/spike/echo")
  rec=$(k1_stub_recorded)
  check K-1d-hostile "hostile Authorization a\"b\\c recorded byte-exact and answered 401 problem+json (status $code)" \
    k1_p_hostile "$rec" "$code" "$hf" "$bf"
  rm -f "$hf" "$bf"

  # K-1 c: slow stub, then stopped stub, both 503.
  k1_stub_delay 3000 > /dev/null
  code=$(curl -ksS -o /dev/null -w '%{http_code}' -H 'Authorization: Bearer spike-good' "$url/spike/echo")
  k1_stub_delay 0 > /dev/null
  check K-1c-slow "a stub that waits 3 s gives the client 503 (got $code)" test "$code" = 503
  dco stop edge-auth > /dev/null 2>&1
  code=$(curl -ksS -o /dev/null -w '%{http_code}' -H 'Authorization: Bearer spike-good' "$url/spike/echo")
  dco start edge-auth > /dev/null 2>&1
  check K-1c-down "a stopped stub gives the client 503 (got $code)" test "$code" = 503
  check K-1c-recovered "edge-auth is healthy again" k1_wait_healthy setpiece-edge-auth-1

  # K-1 e: over the limit never reaches the stub.
  k1_stub_clear > /dev/null
  local i n429=0
  for i in 1 2 3 4 5 6 7 8; do
    code=$(curl -ksS -o /dev/null -w '%{http_code}' -H 'Authorization: Bearer spike-good' "$url/spike/limited")
    [ "$code" = 429 ] && n429=$((n429 + 1))
  done
  rec=$(k1_stub_recorded)
  check K-1e-limit "8 requests to the 5/minute route: at least 3 are 429 and exactly 5 reached the stub (429s: $n429)" \
    k1_p_limit "$n429" "$rec"

  # K-1 b: evidence file from an off-host device, if present.
  local f="$K1B_DIR/k1b-${K1B_LABEL:-HarrySurface}.txt"
  if [ -f "$f" ]; then
    echo "K-1b evidence from $f:"
    sed 's/^/    | /' "$f"
    check K-1b-offhost "off-host evidence file has no FAIL line" k1_p_nofail "$f"
  else
    not_run K-1b "off-host source address and forged header" "no $f yet"
  fi
  not_run K-1b-two-buckets "two clients get separate buckets" "one off-host source (Harry, 2026-12-01)"
}

if [ -n "${FROM_LABEL:-}" ]; then
  k1_from_mode
else
  k1_host_mode
fi
