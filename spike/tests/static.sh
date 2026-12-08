# shellcheck shell=bash
# Group static (Tier S): needs no Docker daemon. Sourced by scripts/spike-check.

st_shell_files() {
  local f
  for f in scripts/spike-check scripts/secrets-init scripts/compose scripts/up scripts/down scripts/cloud-dockerd spike/lib.sh spike/tests/*.sh spike/*.sh; do
    [ -f "$f" ] && printf '%s\n' "$f"
  done
  for d in kafka pg connect keycloak openfga telemetry; do
    [ -d "$d" ] && find "$d" -name '*.sh' -not -path '*/node_modules/*'
  done
  return 0
}

st_shellcheck() { st_shell_files | xargs shellcheck -x; }
st_node_check() {
  local f n=0
  while IFS= read -r f; do node --check "$f" || return 1; n=$((n + 1)); done \
    < <(git ls-files '*.mjs' | grep -v node_modules)
  echo "$n files"
}
st_config() { dc config -q && dco config -q; }

st_k6d() {
  local imgs want
  imgs=$(dco config --images) || return 1
  want=$(dco config --format json | jq -r '[.services[].image] | unique | length')
  printf '%s\n' "$imgs"
  [ "$want" -ge 1 ] && [ "$(printf '%s\n' "$imgs" | grep -c .)" -ge "$want" ] \
    && [ "$(printf '%s\n' "$imgs" | grep -vc '@sha256:')" -eq 0 ]
}

# The base plus the generated services file (plan 02-21), read without interpolation: no image needs to exist.
st_all() { docker compose -f compose.base.yaml -f compose.services.yaml config --no-interpolate --format json; }
st_long_running() { st_all | jq -r '.services | to_entries[] | select((.value.restart // "no") != "no") | .key' | sort; }
st_a4() { diff <(st_long_running) <(sort platform/services.txt); }
st_a7() {
  local s r bad=0
  while IFS= read -r s; do
    r=$(st_all | jq -r --arg s "$s" '.services[$s].restart // "none"')
    echo "$s restart=$r"
    [ "$r" = unless-stopped ] || bad=1
  done < platform/services.txt
  return "$bad"
}
st_a8() {
  local s j bad=0 img
  j=$(st_all)
  while IFS= read -r s; do
    img=$(jq -r --arg s "$s" '.services[$s].image' <<< "$j")
    if jq -e --arg s "$s" '.services[$s].healthcheck.test' <<< "$j" > /dev/null; then
      echo "$s healthcheck"
    elif [[ $img == *opentelemetry-collector* ]] \
      && jq -e --arg s "$s" '.services[$s + "-health"] | .network_mode == ("service:" + $s) and (.healthcheck.test != null)' <<< "$j" > /dev/null; then
      echo "$s healthcheck by $s-health sidecar"
    else
      echo "$s has no healthcheck"; bad=1
    fi
  done < platform/services.txt
  jq -r '.services | to_entries[] | select((.value.restart // "no") == "no") | "one-shot: " + .key' <<< "$j"
  return "$bad"
}

# K-6c static for one service: cap_drop ALL, and a cap_add key or a "# cap_add:" comment in its block.
st_k6c() {
  local s=$1 drop line
  drop=$(dc config --format json | jq -c --arg s "$s" '.services[$s].cap_drop // []')
  line=$(awk -v s="  $s:" '
    $0 == s { on = 1; next }
    on && /^  [A-Za-z0-9_.-]+:/ { on = 0 }
    on && /^[^ #]/ { on = 0 }
    on && /cap_add:/ { print; exit }' compose.base.yaml)
  echo "$s cap_drop=$drop ${line:-<no cap_add line>}"
  jq -e 'index("ALL") != null' <<< "$drop" > /dev/null && [ -n "$line" ]
}

st_b4() {
  ! dco config --format json | jq -e '[.services[].volumes[]? | select(.type == "bind") | .source | select(endswith("/secrets"))] | length > 0' > /dev/null
}

st_xexec() {
  local f m n=0 bad=0
  for f in scripts/spike-check scripts/secrets-init scripts/compose scripts/up scripts/down scripts/cloud-dockerd; do [ -f "$f" ] && set -- "$@" "$f"; done
  while IFS= read -r f; do [ "$f" = spike/lib.sh ] || set -- "$@" "$f"; done < <(find spike -maxdepth 1 -name '*.sh')
  while IFS= read -r f; do set -- "$@" "$f"; done < <(find kafka pg connect keycloak openfga telemetry -name '*.sh' 2>/dev/null)
  for f in "$@"; do
    n=$((n + 1))
    m=$(git ls-files -s "$f" | cut -d' ' -f1)
    echo "$f ${m:-untracked} $( [ -x "$f" ] && echo x || echo not-x)"
    [ -x "$f" ] || bad=1
    [ -z "$m" ] || [ "$m" = 100755 ] || bad=1
  done
  [ "$n" -gt 0 ] && [ "$bad" -eq 0 ]
}

check S-shellcheck "shellcheck -x on every script" st_shellcheck
check S-node-check "node --check on every tracked .mjs" st_node_check
check S-config "compose config parses, base and base plus overlay" st_config
check K-6d "every image in base plus overlay is pinned by digest" st_k6d
check A-4 "platform/services.txt lists exactly the base's and the generated file's long-running services" st_a4
check A-7 "every long-running service has restart: unless-stopped" st_a7
check A-8 "every long-running service has a health check" st_a8
for _s in $(dc config --services); do
  check "K-6c-static-$_s" "cap_drop ALL and a stated cap_add for $_s" st_k6c "$_s"
done
unset _s
check B-4-static "no service mounts the whole secrets folder" st_b4
check X-exec "every script run by path is executable and committed 100755" st_xexec

# B-1 to B-4 against a temp copy, so the static tier never touches ./secrets.
_st_tmp=$(mktemp -d)
cp -r scripts platform "$_st_tmp"
SECRETS_ROOT=$_st_tmp
# shellcheck source=spike/tests/secrets.sh
. spike/tests/secrets.sh
unset SECRETS_ROOT
rm -rf "$_st_tmp"
unset _st_tmp
