#!/usr/bin/env bash
# Token shape assertions (plan 02-05, REQ-5.4, Pitfall 2): what edge-auth will verify, and the tokens
# it must refuse. Each assertion prints PASS or FAIL by name; any FAIL makes the exit status non-zero.
#
# Usage: token-shape.sh <token-endpoint> <client> <user> <password-file>
#   <client> and <user> are the edge-audience test client and the dev-tenant user (setpiece-test, test-dev).
#   The negative users and the setpiece-other client are the ones in keycloak/realm.test.json.
# Env:   TENANTS_FILE (default deploy/tenants.yaml): its first tenant is the expected organization.
set -euo pipefail

endpoint=${1:?usage: token-shape.sh <token-endpoint> <client> <user> <password-file>}
client=${2:?}
user=${3:?}
pwfile=${4:?}
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tenants=${TENANTS_FILE:-$here/../../deploy/tenants.yaml}
edge_client=setpiece-edge
other_client=setpiece-other
issuer=${endpoint%/protocol/openid-connect/token}

read -r alias id < <(awk '
  /^[[:space:]]*-?[[:space:]]*alias:/ { sub(/^[^:]*:[[:space:]]*/, ""); alias = $0 }
  /^[[:space:]]*id:/ { sub(/^[^:]*:[[:space:]]*/, ""); print alias, $0; exit }
' "$tenants")

failed=0
check() { # name, jq expression over the JSON in $3
  if jq -e "$2" <<<"$3" >/dev/null 2>&1; then
    echo "PASS $1"
  else
    echo "FAIL $1: $(jq -c . <<<"$3")" >&2
    failed=1
  fi
}
segment() { # one base64url JWT segment decoded: token, index
  local s
  s=$(cut -d. -f"$2" <<<"$1" | tr '_-' '/+')
  while [ $(( ${#s} % 4 )) -ne 0 ]; do s="$s="; done
  base64 -d <<<"$s"
}
login() { # client, user -> token response JSON
  curl -fsS --data-urlencode "client_id=$1" --data-urlencode "username=$2" \
    --data-urlencode "password@$pwfile" -d grant_type=password -d "scope=openid organization" "$endpoint"
}
aud_list='(.aud // []) | if type == "array" then . else [.] end'

resp=$(login "$client" "$user")
access=$(jq -er .access_token <<<"$resp")
idtok=$(jq -er .id_token <<<"$resp")
hdr=$(segment "$access" 1)
pay=$(segment "$access" 2)

check typ '.typ == "at+jwt"' "$hdr"
check alg '.alg == "RS256"' "$hdr"
check aud "($aud_list) | index(\"$edge_client\") != null" "$pay"
check client_id ".client_id == \"$client\"" "$pay"
check iss ".iss == \"$issuer\"" "$pay"
# edge-auth requires these claims (services/edge-auth/src/authorize.ts).
check required '([.sub, .client_id, .jti] | all(type == "string" and length > 0)) and (.iat | type == "number") and (.exp | type == "number")' "$pay"
check organization ".organization == {\"$alias\": {\"tenant_id\": [\"$id\"]}}" "$pay"

# A user in no organization, and a user in two, get no organization claim (exactly-one rule).
for pair in "no-org:test-no-org" "two-org:test-two-orgs"; do
  name=${pair%%:*}
  p=$(segment "$(login "$client" "${pair#*:}" | jq -er .access_token)" 2)
  check "$name" 'has("organization") | not' "$p"
done

# A client without the edge audience scope gets a token that does not name the edge client.
p=$(segment "$(login "$other_client" "$user" | jq -er .access_token)" 2)
check other-client "($aud_list) | index(\"$edge_client\") == null" "$p"

# The ID token from the same login is a plain JWT, so a typ pin on at+jwt has something to refuse.
check id-token '.typ == "JWT"' "$(segment "$idtok" 1)"

exit $failed
