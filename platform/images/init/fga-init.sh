#!/usr/bin/env bash
# The fga-init container's entry point (plan 05-18; CONTEXT D-29, D-30; design-checkpoint 4.10 step 2).
# Finds the OpenFGA store named "setpiece" or creates it (never a second), writes the model with
# `fga model write --file fga.mod` only when fga/model.json differs from the store's latest model, checks the
# result equals fga/model.json, and writes AUTHZ__STORE_ID and AUTHZ__MODEL_ID to generated/fga.env.
# It prints actions and ids only: never the preshared key.
#
# Exit codes: 0 done; 1 API or CLI failure; 2 usage or unreadable input; 3 two or more stores with the name;
# 4 the written model differs from fga/model.json.
set -euo pipefail

usage() {
  cat <<'EOF2'
Usage: fga-init.sh

Environment (defaults in brackets):
  FGA_API_URL     OpenFGA's HTTP base URL [http://openfga:8080]
  FGA_KEY_FILE    the preshared key file [/run/secrets/openfga-key]
  FGA_STORE_NAME  the store's fixed name [setpiece]
  FGA_MOD         the composed module file for `fga model write` [/fga/fga.mod]
  FGA_MODEL_JSON  the same model in JSON, the comparison base [/fga/model.json]
  FGA_ENV_OUT     where AUTHZ__STORE_ID and AUTHZ__MODEL_ID go [/generated/fga.env]
EOF2
}

if [ "$#" -ne 0 ]; then
  usage >&2
  exit 2
fi

api=${FGA_API_URL:-http://openfga:8080}
key_file=${FGA_KEY_FILE:-/run/secrets/openfga-key}
store_name=${FGA_STORE_NAME:-setpiece}
mod=${FGA_MOD:-/fga/fga.mod}
model_json=${FGA_MODEL_JSON:-/fga/model.json}
env_out=${FGA_ENV_OUT:-/generated/fga.env}

for f in "$key_file" "$mod" "$model_json"; do
  [ -r "$f" ] || { echo "fga-init: cannot read $f" >&2; exit 2; }
done

# The key is read without echoing it and handed to curl through a config on stdin, so it is never in an argument list.
key=$(cat "$key_file")
[ -n "$key" ] || { echo "fga-init: the key file is empty" >&2; exit 2; }

auth_curl() {
  printf 'header = "Authorization: Bearer %s"\n' "$key" | curl -sS --fail-with-body --max-time 20 -K - "$@"
}

# The model in a form that compares equal however it was produced. The real server returns every protobuf default
# (condition "", module "", source_info null, object "", an empty metadata.relations) that the fga CLI's JSON and
# fga/model.json leave out (plan 05-23, found against OpenFGA v1.23.0), so empty strings and nulls are dropped from both
# sides, and so is an empty metadata.relations. Meaningful empty objects such as `this: {}` stay.
normalise() {
  jq -S '
    {schema_version, type_definitions: (.type_definitions | sort_by(.type)), conditions: (.conditions // {})}
    | walk(if type == "object" then with_entries(select(.value != "" and .value != null)) else . end)
    | .type_definitions |= map(if (.metadata.relations? == {}) then del(.metadata.relations) else . end)'
}

# 1. The store: find by exact name, or create. Two or more is a refusal.
ids=()
token=""
while :; do
  path="/stores?page_size=100"
  if [ -n "$token" ]; then
    path="$path&continuation_token=$(jq -rn --arg t "$token" '$t | @uri')"
  fi
  page=$(auth_curl "$api$path")
  while IFS= read -r id; do
    [ -n "$id" ] && ids+=("$id")
  done < <(jq -r --arg n "$store_name" '.stores[]? | select(.name == $n) | .id' <<<"$page")
  token=$(jq -r '.continuation_token // ""' <<<"$page")
  [ -n "$token" ] || break
done

case "${#ids[@]}" in
  0)
    store_id=$(auth_curl -X POST -H 'content-type: application/json' \
      -d "$(jq -nc --arg n "$store_name" '{name: $n}')" "$api/stores" | jq -r '.id')
    if [ -z "$store_id" ] || [ "$store_id" = "null" ]; then
      echo "fga-init: store create returned no id" >&2
      exit 1
    fi
    echo "fga-init: created store $store_name ($store_id)"
    ;;
  1)
    store_id=${ids[0]}
    echo "fga-init: found store $store_name ($store_id)"
    ;;
  *)
    echo "fga-init: ${#ids[@]} or more stores named $store_name; refusing" >&2
    exit 3
    ;;
esac

latest() {
  auth_curl "$api/stores/$store_id/authorization-models?page_size=1" | jq -c '.authorization_models[0] // empty'
}

want=$(normalise <"$model_json")
have_raw=$(latest)
have=""
if [ -n "$have_raw" ]; then
  have=$(normalise <<<"$have_raw")
fi

# 2. The model: write only when it differs.
if [ "$have" = "$want" ]; then
  echo "fga-init: model unchanged"
else
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  echo "fga-init: writing the model"
  (cd "$work" && fga model write --api-url "$api" --api-token "$key" --store-id "$store_id" --file "$mod" >/dev/null)
  have_raw=$(latest)
  have=""
  [ -z "$have_raw" ] || have=$(normalise <<<"$have_raw")
  if [ "$have" != "$want" ]; then
    echo "fga-init: the stored model differs from $model_json after the write; refusing" >&2
    diff <(jq . <<<"$want") <(jq . <<<"$have") >&2 || true
    exit 4
  fi
fi

model_id=$(jq -r '.id' <<<"$have_raw")
if [ -z "$model_id" ] || [ "$model_id" = "null" ]; then
  echo "fga-init: no model id" >&2
  exit 1
fi

# 3. The ids for the services (env_file, required: false).
tmp=$(mktemp "$(dirname "$env_out")/.fga.env.XXXXXX")
printf 'AUTHZ__STORE_ID=%s\nAUTHZ__MODEL_ID=%s\n' "$store_id" "$model_id" >"$tmp"
chmod 0644 "$tmp"
mv -f "$tmp" "$env_out"
echo "fga-init: wrote $env_out (store $store_id, model $model_id)"
