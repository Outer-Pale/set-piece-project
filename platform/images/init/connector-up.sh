#!/usr/bin/env bash
# The <svc>-connector container's entry point (plan 04-04; CONTEXT D-21; design-checkpoint 4.2 "Ordering at bring-up",
# 4.10 "Connector repair"). Puts connect/<svc>.json into Kafka Connect, waits until the connector and every task are
# RUNNING, repairs a failed task, and exits non-zero at the deadline. It prints states and HTTP codes only: never
# the config body or any secret path.
set -euo pipefail

usage() {
  cat <<'EOF2'
Usage: connector-up.sh <connector-name> <config-file>

Environment (defaults in brackets):
  CONNECT_URL          Kafka Connect's REST base URL [http://connect:8083]
  CONNECTOR_TIMEOUT_S  seconds to wait for Connect and for RUNNING [120]
  CONNECTOR_POLL_S     seconds between polls [2]
EOF2
}

if [ "$#" -ne 2 ] || [ "$1" = "-h" ] || [ "$1" = "--help" ]; then
  usage >&2
  exit 2
fi

name=$1
config=$2
url=${CONNECT_URL:-http://connect:8083}
timeout_s=${CONNECTOR_TIMEOUT_S:-120}
poll_s=${CONNECTOR_POLL_S:-2}

[ -r "$config" ] || { echo "FAIL connector $name: config file not readable" >&2; exit 2; }

deadline=$((SECONDS + timeout_s))

# Wait for Connect to answer 200 on GET /.
until [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$url/" || true)" = "200" ]; do
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "FAIL connector $name: Connect not healthy after ${timeout_s}s"
    exit 1
  fi
  sleep "$poll_s"
done

# PUT the config. The response body is read only for Connect's message field.
resp=$(mktemp)
trap 'rm -f "$resp"' EXIT
code=$(curl -s -o "$resp" -w '%{http_code}' --max-time 30 -X PUT \
  -H 'Content-Type: application/json' --data-binary "@$config" \
  "$url/connectors/$name/config" || true)
case "$code" in
  2??) ;;
  *)
    msg=$(jq -r '.message // empty' "$resp" 2>/dev/null || true)
    echo "FAIL connector $name: PUT refused with HTTP ${code:-000} ${msg}"
    exit 1
    ;;
esac

cstate=UNKNOWN
tstates=none
while :; do
  body=$(curl -s --max-time 5 "$url/connectors/$name/status" || true)
  cstate=$(jq -r '.connector.state // "UNKNOWN"' <<<"$body" 2>/dev/null || echo UNKNOWN)
  tstates=$(jq -r '[.tasks[]?.state] | if length == 0 then "none" else join(",") end' <<<"$body" 2>/dev/null || echo none)
  ntasks=$(jq -r '(.tasks // []) | length' <<<"$body" 2>/dev/null || echo 0)
  nbad=$(jq -r '[.tasks[]? | select(.state != "RUNNING")] | length' <<<"$body" 2>/dev/null || echo 1)
  if [ "$cstate" = "RUNNING" ] && [ "${ntasks:-0}" -gt 0 ] && [ "${nbad:-1}" -eq 0 ]; then
    echo "PASS connector $name RUNNING"
    exit 0
  fi
  if [[ ",$tstates," == *,FAILED,* ]] || [ "$cstate" = "FAILED" ]; then
    curl -s -o /dev/null --max-time 10 -X POST \
      "$url/connectors/$name/restart?includeTasks=true&onlyFailed=true" || true
    echo "connector $name: restart requested (connector=$cstate tasks=$tstates)"
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "FAIL connector $name not RUNNING after ${timeout_s}s (connector=$cstate tasks=$tstates)"
    exit 1
  fi
  sleep "$poll_s"
done
