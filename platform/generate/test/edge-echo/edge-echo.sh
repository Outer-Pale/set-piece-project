#!/bin/bash
# Behavioural check of the generated edge (design-checkpoint 4.6, skeleton review M1/01-05): a private Kong on
# kong/kong.yaml, with one echo container standing in for edge-auth and every upstream. A request carrying forged
# identity and forwarded headers must reach the service with none of the client's values, X-Forwarded-For set to the
# address that connected, and the allowed headers kept. Needs Docker and jq. Usage: edge-echo.sh <kong image>
set -euo pipefail
kong_image=$1
node_image=node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996 # node:26.13.1, as compose.base.yaml
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../../.." && pwd)
net=edge-echo-$$
trap 'docker rm -f "$net-kong" "$net-up" >/dev/null 2>&1; docker network rm "$net" >/dev/null 2>&1' EXIT
docker network create "$net" >/dev/null
docker run -d --name "$net-up" --network "$net" \
  --network-alias sample --network-alias sample-sink --network-alias permissions --network-alias edge-auth \
  --network-alias keycloak --network-alias otel-collector \
  -v "$here/server.mjs:/s.mjs:ro" "$node_image" node /s.mjs >/dev/null
docker run -d --name "$net-kong" --network "$net" -p 127.0.0.1::8000 \
  -v "$root/kong/kong.yaml:/etc/kong/kong.yaml:ro" \
  -e KONG_DATABASE=off -e KONG_DECLARATIVE_CONFIG=/etc/kong/kong.yaml -e KONG_ADMIN_LISTEN=off -e KONG_PROXY_LISTEN=0.0.0.0:8000 \
  -e KONG_UNTRUSTED_LUA=sandbox -e KONG_UNTRUSTED_LUA_SANDBOX_REQUIRES=resty.http "$kong_image" >/dev/null
port=$(docker port "$net-kong" 8000 | head -1 | sed 's/.*://')
got=""
# Kong's active health check needs two passes before it routes to the upstream.
for _ in $(seq 1 60); do
  got=$(curl -sS --noproxy '*' -H 'Authorization: Bearer x' -H 'X-Forwarded-For: 1.2.3.4' -H 'Forwarded: for=6.6.6.6' \
    -H 'x-user-id: forged' -H 'X-User-Email: forged' -H 'x-tenant-id: forged' -H 'X-Authenticated-User: forged' \
    -H 'X-Forwarded-Client-Cert: forged' -H 'x-id-token: forged' -H 'X-Forwarded-User: forged' -H 'Cookie: s=forged' \
    -H 'x-chassis-budget-ms: 0' -H 'x-chassisx: forged' -H 'If-Match: "7"' -H 'Idempotency-Key: edge-echo-key' \
    -H 'traceparent: 00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01' \
    "http://127.0.0.1:$port/v1/examples" 2>/dev/null || true)
  echo "$got" | jq -e '.headers' >/dev/null 2>&1 && break
  sleep 1
done
echo "$got" | jq -c '.headers'
fail=0
forged=$(echo "$got" | jq -r '.headers | to_entries[] | select(.value | tostring | test("forged|1\\.2\\.3\\.4|6\\.6\\.6\\.6")) | .key')
if [ -n "$forged" ]; then echo "FAIL a client value reached the service in: $forged"; fail=1; fi
[ "$(echo "$got" | jq -r '.headers["x-chassis-budget-ms"]')" = 15000 ] || { echo "FAIL x-chassis-budget-ms is not edge-auth's"; fail=1; }
[ "$(echo "$got" | jq -r '.headers["if-match"]')" = '"7"' ] || { echo "FAIL If-Match was not passed on"; fail=1; }
[ "$(echo "$got" | jq -r '.headers["idempotency-key"]')" = edge-echo-key ] || { echo "FAIL Idempotency-Key was not passed on"; fail=1; }
[ "$(echo "$got" | jq -r '.headers.authorization')" = "Bearer INTERNAL" ] || { echo "FAIL Authorization is not the internal token"; fail=1; }
xff=$(echo "$got" | jq -r '.headers["x-forwarded-for"]')
{ [ -n "$xff" ] && [ "$xff" != null ] && [ "$xff" = "$(echo "$got" | jq -r '.headers["x-real-ip"]')" ]; } \
  || { echo "FAIL X-Forwarded-For is not the connecting address alone: $xff"; fail=1; }
echo "$got" | jq -e '.headers.traceparent | test("^00-0af7651916cd43dd8448eb211c80319c-")' >/dev/null \
  || { echo "FAIL the client's trace id did not reach the service"; fail=1; }

# Skeleton review L2: a Connection header naming another header is refused before post-function sets anything.
code=$(curl -sS --noproxy '*' -o /tmp/edge-echo-$$.json -w '%{http_code}' -H 'Authorization: Bearer x' \
  -H 'Connection: x-chassis-internal-token' "http://127.0.0.1:$port/v1/examples")
{ [ "$code" = 400 ] && jq -e '.code == "bad-request" and .instance == "/v1/examples"' "/tmp/edge-echo-$$.json" >/dev/null; } \
  || { echo "FAIL a Connection header naming another header was not refused: $code $(cat "/tmp/edge-echo-$$.json")"; fail=1; }
code=$(curl -sS --noproxy '*' -o /dev/null -w '%{http_code}' -H 'Authorization: Bearer x' -H 'Connection: keep-alive' \
  "http://127.0.0.1:$port/v1/examples")
[ "$code" = 200 ] || { echo "FAIL Connection: keep-alive was refused: $code"; fail=1; }

# Skeleton review L4: refusals at the edge are chassis Problems naming the client's path, and a 401 says Bearer.
hdrs=$(curl -sS --noproxy '*' -D - -o "/tmp/edge-echo-$$.json" "http://127.0.0.1:$port/v1/examples")
echo "$hdrs" | grep -qi '^www-authenticate: Bearer' || { echo "FAIL a 401 has no WWW-Authenticate: Bearer"; fail=1; }
jq -e '.status == 401 and .instance == "/v1/examples"' "/tmp/edge-echo-$$.json" >/dev/null \
  || { echo "FAIL the 401 does not name the client's path: $(cat "/tmp/edge-echo-$$.json")"; fail=1; }
hdrs=$(curl -sS --noproxy '*' -D - -o "/tmp/edge-echo-$$.json" "http://127.0.0.1:$port/nothing-here")
{ echo "$hdrs" | grep -qi '^HTTP/[0-9.]* 404' && echo "$hdrs" | grep -qi '^content-type: application/problem+json' \
  && jq -e '.code == "not-found" and .status == 404 and .type == "https://outer-pale.github.io/set-piece-project/problems/not-found"' \
    "/tmp/edge-echo-$$.json" >/dev/null; } \
  || { echo "FAIL a path with no route is not a 404 Problem: $(cat "/tmp/edge-echo-$$.json")"; fail=1; }

# sample-sink exists for the event tests and is off the gateway (release 1, plan 1.11): with a token each of its declared
# routes gets the edge's own 404, never the echo upstream's 200.
sink_routes=$(jq -r '.http.routes[] | "\(.method) \(.path)"' "$root/contracts/sample-sink/declarations.json")
[ -n "$sink_routes" ] || { echo "FAIL sample-sink declares no route to check"; fail=1; }
while read -r method path; do
  path=${path//\{id\}/00000000-0000-4000-8000-000000000042}
  code=$(curl -sS --noproxy '*' -o "/tmp/edge-echo-$$.json" -w '%{http_code}' -X "$method" -H 'Authorization: Bearer x' \
    "http://127.0.0.1:$port$path")
  { [ "$code" = 404 ] && jq -e '.code == "not-found"' "/tmp/edge-echo-$$.json" >/dev/null; } \
    || { echo "FAIL $method $path reaches sample-sink through the gateway: $code"; fail=1; }
done <<<"$sink_routes"

# Plan 1.5: Kong makes the call for a password reset itself, and answers 4 s after it was sent however long Keycloak took.
# Keycloak must get what it gets on any other request, and the browser all of its answer.
reset="http://127.0.0.1:$port/realms/setpiece/login-actions/reset-credentials?session_code=a%2Bb&tab_id=t"
hdrs=$(curl -sS --noproxy '*' -D - -o "/tmp/edge-echo-$$.json" -w 'took %{time_total}' -H 'Cookie: AUTH_SESSION_ID=s1' \
  -H 'X-Forwarded-For: 1.2.3.4' -H 'X-Real-IP: 1.2.3.4' -H 'X-Forwarded-Host: evil.example' --data-urlencode 'username=a b' "$reset")
jq -e --arg xff "$xff" '.method == "POST" and .url == "/realms/setpiece/login-actions/reset-credentials?session_code=a%2Bb&tab_id=t"
  and .body == "username=a+b" and .headers.cookie == "AUTH_SESSION_ID=s1" and .headers["x-real-ip"] == $xff
  and (.headers["x-forwarded-for"] | endswith($xff)) and .headers["x-forwarded-proto"] == "http"
  and .headers["x-forwarded-host"] == "127.0.0.1" and .headers["content-type"] == "application/x-www-form-urlencoded"' \
  "/tmp/edge-echo-$$.json" >/dev/null || { echo "FAIL a password reset reached Keycloak changed: $(cat "/tmp/edge-echo-$$.json")"; fail=1; }
[ "$(grep -ci '^set-cookie:' <<<"$hdrs")" = 2 ] || { echo "FAIL a password reset lost a cookie Keycloak set: $hdrs"; fail=1; }
awk '/^took /{ exit !($2 > 3.9 && $2 < 5) }' <<<"$(tail -n1 <<<"$hdrs")" || { echo "FAIL a password reset was not answered after 4 s: $(tail -n1 <<<"$hdrs")"; fail=1; }
took=$(curl -sS --noproxy '*' -o /dev/null -w '%{time_total}' "$reset")
awk -v t="$took" 'BEGIN { exit !(t < 2) }' || { echo "FAIL opening the forgotten-password page waited $took s"; fail=1; }
rm -f "/tmp/edge-echo-$$.json"

[ "$fail" = 0 ] && echo "ok: the generated edge passes on no client identity or forwarded value, keeps the allowed headers, refuses a hop-by-hop strip, refuses in one Problem shape, and does not route sample-sink"
exit "$fail"
