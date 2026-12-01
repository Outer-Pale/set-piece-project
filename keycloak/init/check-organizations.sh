#!/usr/bin/env bash
# Post-import check for keycloak-config-cli (plan 02-05, REQ-5.3, Pitfall 1): every organization in
# deploy/tenants.yaml must exist in the realm with its tenant_id attribute set to exactly [id].
# keycloak-config-cli can drop `organizations` with only a debug line, so this fails loudly instead.
#
# Usage: check-organizations.sh <keycloak-base-url> <tenants.yaml>
# Env:   KEYCLOAK_ADMIN_USER (default admin), KEYCLOAK_ADMIN_PASSWORD_FILE (required), KEYCLOAK_REALM (default setpiece)
set -euo pipefail

base=${1:?usage: check-organizations.sh <keycloak-base-url> <tenants.yaml>}
tenants=${2:?usage: check-organizations.sh <keycloak-base-url> <tenants.yaml>}
realm=${KEYCLOAK_REALM:-setpiece}
admin=${KEYCLOAK_ADMIN_USER:-admin}
pwfile=${KEYCLOAK_ADMIN_PASSWORD_FILE:?KEYCLOAK_ADMIN_PASSWORD_FILE is required}

# deploy/tenants.yaml has one "- alias:" line and one "id:" line per tenant; no YAML parser needed.
pairs=$(awk '
  /^[[:space:]]*-?[[:space:]]*alias:/ { sub(/^[^:]*:[[:space:]]*/, ""); alias = $0 }
  /^[[:space:]]*id:/ { sub(/^[^:]*:[[:space:]]*/, ""); print alias "\t" $0 }
' "$tenants")
[ -n "$pairs" ] || { echo "FAIL: no tenants found in $tenants" >&2; exit 1; }

token=$(curl -fsS --data-urlencode "username=$admin" --data-urlencode "password@$pwfile" \
  -d grant_type=password -d client_id=admin-cli \
  "$base/realms/master/protocol/openid-connect/token" | jq -er .access_token)

orgs=$(curl -fsS -H "Authorization: Bearer $token" \
  "$base/admin/realms/$realm/organizations?briefRepresentation=false&max=1000")

status=0
while IFS=$'\t' read -r alias id; do
  if jq -e --arg a "$alias" --arg i "$id" \
    'any(.[]; .alias == $a and .attributes.tenant_id == [$i])' <<<"$orgs" >/dev/null; then
    echo "present: organization $alias with tenant_id $id"
  else
    echo "MISSING: organization $alias, or its tenant_id is not exactly [$id]" >&2
    status=1
  fi
done <<<"$pairs"
exit $status
