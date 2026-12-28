#!/usr/bin/env bash
# People stay in their organization when a changed realm is imported (OP-466). keycloak/realm.json lists no
# members, and keycloak-config-cli skips an unchanged file, so this imports it with keycloak-init's own import.sh,
# adds a person, imports it again with another ALPHA_WEB_ORIGIN, and looks for that person. It also looks for what two-step
# sign-in needs from the realm after that (plan 3.6), and for a required action that the realm file doesn't name.
#
# Usage: members-survive-check.sh <keycloak-url> <admin-password-file> <alpha-web-secret-file> <people-secret-file>
# Env:   CONFIG_CLI_IMAGE: the keycloak-config-cli image to run.
set -euo pipefail

url=${1:?usage: members-survive-check.sh <keycloak-url> <admin-password-file> <alpha-web-secret-file> <people-secret-file>}
pwfile=$(realpath "${2:?}")
alpha_secret=$(realpath "${3:?}")
people_secret=$(realpath "${4:?}")
: "${CONFIG_CLI_IMAGE:?}"
config=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

import() { # alpha web origin
  docker run --rm --network host --entrypoint /__cacert_entrypoint.sh \
    -e KEYCLOAK_URL="$url" -e KEYCLOAK_USER=admin -e PUBLIC_URL="$url" -e ALPHA_WEB_ORIGIN="$1" \
    -v "$config:/config/keycloak:ro" \
    -v "$pwfile:/run/secrets/keycloak_admin_password:ro" \
    -v "$alpha_secret:/run/secrets/keycloak-alpha-web-secret:ro" \
    -v "$people_secret:/run/secrets/keycloak-people-secret:ro" \
    "$CONFIG_CLI_IMAGE" bash /config/keycloak/init/import.sh
}
api() { # path, curl options; a fresh token each time, because the admin's lasts 60 s
  local token
  token=$(curl -fsS --data-urlencode "password@$pwfile" -d username=admin -d grant_type=password -d client_id=admin-cli \
    "$url/realms/master/protocol/openid-connect/token" | jq -er .access_token)
  curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' "${@:2}" "$url/admin/realms/setpiece/$1"
}

person=members-survive
import http://before.example.test
api users -d "{\"username\":\"$person\",\"enabled\":true}"
user=$(api "users?username=$person&exact=true" | jq -er '.[0].id')
org=$(api organizations | jq -er '.[] | select(.alias == "dev").id')
api "organizations/$org/members" -d "\"$user\""
api "organizations/$org/members" | jq -e --arg p "$person" 'any(.[]; .username == $p)' >/dev/null

import http://after.example.test
# Without this the check would also pass when the second import was skipped.
api "clients?clientId=setpiece-alpha-web" | jq -e '.[0].redirectUris | any(startswith("http://after.example.test"))' >/dev/null ||
  { echo "FAIL the second import did not apply the new ALPHA_WEB_ORIGIN" >&2; exit 1; }
api "organizations/$org/members" | jq -e --arg p "$person" 'any(.[]; .username == $p)' >/dev/null ||
  { echo "FAIL importing a changed realm removed $person from the organization" >&2; exit 1; }
echo "PASS a changed realm import keeps people in their organization"
api "" | jq -e '.browserFlow == "setpiece browser" and .resetCredentialsFlow == "setpiece reset credentials"' >/dev/null ||
  { echo "FAIL the changed realm does not use the two-step sign-in flows" >&2; exit 1; }
api authentication/required-actions | jq -e 'map({key: .alias, value: .enabled}) | from_entries |
  .UPDATE_PASSWORD == true and .CONFIGURE_TOTP == true and .delete_credential == false' >/dev/null ||
  { echo "FAIL importing a changed realm changed Keycloak's required actions" >&2; exit 1; }
echo "PASS a changed realm import keeps the sign-in flows and Keycloak's required actions"
