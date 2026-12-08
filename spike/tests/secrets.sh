# shellcheck shell=bash
# Group secrets: B-1 to B-4 on the secret files. Sourced by scripts/spike-check, and by static.sh
# with SECRETS_ROOT set to a temp copy. Plan 01-10 adds the per-container checks.

sec_root=${SECRETS_ROOT:-$ROOT}

sec_entries() { awk '/^secrets:/ {on=1; next} on && /^  [A-Za-z0-9_.-]+: *[a-z-]+ *$/ {gsub(/:/, ""); print $1, $2}' "$sec_root/platform/secrets.base.yaml"; }

sec_b1_files() {
  local name kind bad=0
  (cd "$sec_root" && scripts/secrets-init) || return 1
  while read -r name kind; do
    case "$kind" in
      certificate) for x in crt key; do [ -f "$sec_root/secrets/$name.$x" ] || { echo "missing $name.$x"; bad=1; }; done ;;
      *) [ -f "$sec_root/secrets/$name" ] || { echo "missing $name"; bad=1; } ;;
    esac
  done < <(sec_entries)
  return "$bad"
}
sec_b1_once() {
  local a b
  a=$(cd "$sec_root" && sha256sum secrets/*)
  (cd "$sec_root" && scripts/secrets-init) || return 1
  b=$(cd "$sec_root" && sha256sum secrets/*)
  [ "$a" = "$b" ]
}
sec_b1_fga_env() { [ -f "$sec_root/generated/fga.env" ] && [ ! -s "$sec_root/generated/fga.env" ]; }
sec_b1_ignored() { git -C "$ROOT" check-ignore -q secrets/x && git -C "$ROOT" check-ignore -q generated/fga.env; }

sec_b2() {
  local name kind f bad=0
  while read -r name kind; do
    f="$sec_root/secrets/$name"
    case "$kind" in
      password)
        grep -Eq '^[A-Za-z0-9]+$' "$f" || { echo "$name not alphanumeric"; bad=1; }
        [ "$(tail -c1 "$f" | od -An -c | tr -d ' ')" != '\n' ] || { echo "$name ends in a newline"; bad=1; } ;;
      pem-key)
        openssl pkey -in "$f" -noout -text 2>/dev/null | grep -q ED25519 || { echo "$name not Ed25519"; bad=1; } ;;
    esac
    case "$kind" in password|pem-key|config)
      [ "$(tail -c1 "$f" | od -An -c | tr -d ' ')" != '\n' ] || { echo "$name ends in a newline"; bad=1; } ;;
    esac
    echo "$name ($kind) checked"
  done < <(sec_entries)
  return "$bad"
}
sec_b3() { openssl x509 -in "$sec_root/secrets/kong_tls.crt" -noout -subject | tee /dev/stderr | grep -q 'self-signed'; }
sec_b4() {
  local f bad=0
  [ "$(stat -c %a "$sec_root/secrets")" = 700 ] || { echo "secrets is $(stat -c %a "$sec_root/secrets")"; bad=1; }
  for f in "$sec_root"/secrets/*; do
    [ "$(stat -c %a "$f")" = 444 ] || { echo "${f##*/} is $(stat -c %a "$f")"; bad=1; }
  done
  return "$bad"
}

check B-1-files "secrets-init writes every entry of platform/secrets.base.yaml" sec_b1_files
check B-1-once "a second secrets-init run changes no file" sec_b1_once
check B-1-fga-env "generated/fga.env exists and is empty" sec_b1_fga_env
check B-1-ignored "./secrets and ./generated are git-ignored" sec_b1_ignored
check B-2 "passwords alphanumeric, keys Ed25519, no trailing newline" sec_b2
check B-3 "Kong's certificate says it is self-signed" sec_b3
check B-4 "./secrets is 0700 and every file 0444" sec_b4

# B-4 declared: each service's secret sources, mapped to file names, equal expected-secrets.json.
# Needs no daemon; always read from the repo root.
sec_declared() {  # <map> <compose -f args...>
  local map=$1 got want bad=0 s
  shift
  got=$( (cd "$ROOT" && docker compose "$@" config --format json) | jq -c '. as $c | .services | to_entries
    | map({key, value: ([.value.secrets[]?.source | $c.secrets[.].file | split("/") | last] | sort)}) | from_entries') || return 1
  want=$(jq -c --arg m "$map" '.[$m] | map_values(sort)' "$ROOT/spike/expected-secrets.json")
  for s in $(jq -rn --argjson a "$got" --argjson b "$want" '($a | keys) + ($b | keys) | unique[]'); do
    if [ "$(jq -c --arg s "$s" '.[$s]' <<< "$got")" != "$(jq -c --arg s "$s" '.[$s]' <<< "$want")" ]; then
      echo "$s declared $(jq -c --arg s "$s" '.[$s]' <<< "$got") expected $(jq -c --arg s "$s" '.[$s]' <<< "$want")"; bad=1
    fi
  done
  return "$bad"
}
check B-4-declared-base "each base service declares exactly its expected secret files" sec_declared base -f compose.base.yaml
check B-4-declared-overlay "each base and overlay service declares exactly its expected secret files" \
  sec_declared overlay -f compose.base.yaml -f spike/compose.spike.yaml

if [ -z "${SECRETS_ROOT:-}" ] && docker info > /dev/null 2>&1 \
  && [ -n "$(docker ps -aq --filter label=com.docker.compose.project=setpiece)" ]; then

  # B-4 mounts: per container, the files mounted from ./secrets equal its service's expected set.
  sec_mounts() {  # <map>
    local map=$1 c svc files want n=0 bad=0
    for c in $(docker ps -a --filter label=com.docker.compose.project=setpiece --format '{{.Names}}' | sort); do
      case "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project.config_files"}}' "$c")" in
        *compose.spike.yaml*) [ "$map" = overlay ] || continue ;;
        *) [ "$map" = base ] || continue ;;
      esac
      n=$((n + 1))
      svc=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}' "$c")
      if docker inspect -f '{{range .Mounts}}{{.Source}}{{"\n"}}{{end}}' "$c" | grep -qx "$ROOT/secrets"; then
        echo "$c mounts the whole secrets folder"; bad=1
      fi
      files=$(docker inspect -f '{{range .Mounts}}{{.Source}}{{"\n"}}{{end}}' "$c" | sed -n "s|^$ROOT/secrets/||p" | sort | tr '\n' ' ')
      want=$(jq -r --arg m "$map" --arg s "$svc" '.[$m][$s] // ["<no entry>"] | sort | join(" ")' spike/expected-secrets.json)
      echo "$c: ${files:-none}"
      [ "$files" = "${want:+$want }" ] || { echo "  expected: ${want:-none}"; bad=1; }
    done
    [ "$n" -gt 0 ] || { echo "no container for the $map map"; return 1; }
    return "$bad"
  }
  for _m in base overlay; do
    if docker ps -a --filter label=com.docker.compose.project=setpiece --format '{{.Label "com.docker.compose.project.config_files"}}' \
      | grep -q "$([ "$_m" = overlay ] && echo compose.spike.yaml || echo '^[^,]*compose.base.yaml$')"; then
      check "B-4-mounts-$_m" "every $_m container mounts only its own secret files" sec_mounts "$_m"
    fi
  done
  unset _m

  sec_b5_products() {
    local c bad=0
    for c in keycloak openfga kong; do
      echo "$c: $(docker inspect -f '{{.State.Health.Status}}' "setpiece-$c-1"), mounts $(docker inspect -f '{{range .Mounts}}{{.Destination}} {{end}}' "setpiece-$c-1" | tr ' ' '\n' | grep -c '^/run/secrets/') secret file(s)"
      [ "$(docker inspect -f '{{.State.Health.Status}}' "setpiece-$c-1")" = healthy ] || bad=1
    done
    return "$bad"
  }
  check B-5-products "Keycloak, OpenFGA and Kong read their secrets from files and are healthy" sec_b5_products
  check B-5-nonroot "a container running as 65532 reads its mounted secret file" \
    docker run --rm --user 65532:65532 -v "$ROOT/secrets/kafka_svc_spike:/run/secrets/kafka_svc_spike:ro" "$NODE_IMAGE" \
    node -e 'console.log(require("node:fs").readFileSync("/run/secrets/kafka_svc_spike").length + " bytes")'

  # B-6: no secret value in any container's env, command, entrypoint or health check.
  sec_b6() {
    local c text f name content line hits=0 n=0 names=""
    for f in secrets/*; do names+="${f#secrets/} "; done
    for c in $(docker ps -a --filter label=com.docker.compose.project=setpiece --format '{{.Names}}'); do
      n=$((n + 1))
      text=$(docker inspect -f '{{json .Config.Env}}{{json .Config.Cmd}}{{json .Config.Entrypoint}}{{json .Config.Healthcheck}}' "$c")
      for f in secrets/*; do
        name=${f#secrets/}
        content=$(cat "$f")
        [ "${#content}" -ge 8 ] || continue
        case "$content" in
          -----*) while IFS= read -r line; do
                    case "$line" in -----*|"") continue ;; esac
                    [[ $text == *"$line"* ]] && { echo "$c holds $name"; hits=$((hits + 1)); break; }
                  done <<< "$content" ;;
          *) [[ $text == *"$content"* ]] && { echo "$c holds $name"; hits=$((hits + 1)); } ;;
        esac
      done
    done
    echo "scanned $n containers for: $names"
    [ "$hits" -eq 0 ]
  }
  check B-6 "no secret value in any container's Env, Cmd, Entrypoint or Healthcheck" sec_b6
else
  not_run "B-4-mounts/B-5/B-6" "per-container secret checks" "no daemon or no project containers"
fi
