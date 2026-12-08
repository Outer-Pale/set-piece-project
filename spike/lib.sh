# shellcheck shell=bash
# Library for scripts/spike-check. Sourced, not executed.

PASSES=0
FAILS=0
NOTRUNS=0
K1FAILS=0

# Probe image for the whole phase (node:26.13.1).
NODE_IMAGE='node@sha256:f8e5d4bb28fa55c74f1345166a082a10b7c68f22304350c1ce0d18358ae94996'

# redact: replace the content of every file under ./secrets with [secret:<name>].
# Evidence is committed, so all check output goes through this.
redact() {
  local text f name content line
  text=$(cat)
  if [ -d secrets ]; then
    for f in secrets/*; do
      [ -f "$f" ] || continue
      name=${f#secrets/}
      content=$(cat "$f" 2>/dev/null || true)
      [ -n "$content" ] || continue
      text=${text//"$content"/[secret:$name]}
      while IFS= read -r line; do
        [ "${#line}" -ge 20 ] || continue
        case "$line" in -----*) continue ;; esac
        text=${text//"$line"/[secret:$name]}
      done <<< "$content"
    done
  fi
  printf '%s\n' "$text"
}

# check <id> <description> <command...>
check() {
  local id=$1 desc=$2 out rc
  shift 2
  out=$("$@" 2>&1)
  rc=$?
  if [ "$rc" -eq 0 ]; then
    printf 'PASS %s %s\n' "$id" "$desc"
    PASSES=$((PASSES + 1))
  else
    printf 'FAIL %s %s\n' "$id" "$desc"
    FAILS=$((FAILS + 1))
    case "$id" in K-1*) K1FAILS=$((K1FAILS + 1)) ;; esac
  fi
  if [ -n "$out" ]; then
    printf '%s\n' "$out" | redact | sed 's/^/    | /'
  fi
}

# not_run <id> <description> <reason>: never counts as a pass.
not_run() {
  printf 'NOT-RUN %s %s (%s)\n' "$1" "$2" "$3"
  NOTRUNS=$((NOTRUNS + 1))
}

# The config-hash variables compose.base.yaml requires (plan 03-13).
. "$ROOT/scripts/compose"
dc() { docker compose -f compose.base.yaml "$@"; }
dco() { docker compose -f compose.base.yaml -f spike/compose.spike.yaml "$@"; }

# in_net <network> <node -e script> [args...]: throwaway node 26 container on setpiece_<network>.
in_net() {
  local net=$1 script=$2
  shift 2
  docker run --rm --network "setpiece_$net" "$NODE_IMAGE" node -e "$script" "$@"
}

# in_ns <container> <node -e script> [args...]: throwaway node 26 container in a container's network namespace.
in_ns() {
  local c=$1 script=$2
  shift 2
  docker run --rm --network "container:$c" "$NODE_IMAGE" node -e "$script" "$@"
}

kong_url() {
  local port=${KONG_PUBLISH_PORT:-}
  if [ -z "$port" ] && [ -f .env ]; then
    port=$(awk -F= '$1 == "KONG_PUBLISH_PORT" {print $2}' .env | tail -n 1)
  fi
  printf 'https://127.0.0.1:%s' "${port:-443}"
}
