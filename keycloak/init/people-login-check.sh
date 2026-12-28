#!/usr/bin/env bash
# The people service's own Keycloak login (plan 2.2, ADR 0014's note of 25 Dec 2026) can read who is in an
# organization, send and cancel its invites (plan 3.4), and turn an account off and on, sign its person out and email them a
# password reset (plan 3.5). Runs against a Keycloak that holds keycloak/realm.test.json. Each assertion
# prints PASS or FAIL by name; any FAIL makes the exit status non-zero. No token or password is printed.
#
# Usage: people-login-check.sh <keycloak-url> <people-secret-file> <admin-password-file>
# Env:   TENANTS_FILE (default deploy/tenants.yaml): its first tenant is the organization that is read.
set -euo pipefail

url=${1:?usage: people-login-check.sh <keycloak-url> <people-secret-file> <admin-password-file>}
secret=${2:?}
pwfile=${3:?}
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tenants=${TENANTS_FILE:-$here/../../deploy/tenants.yaml}
client=setpiece-people
token_url=$url/realms/setpiece/protocol/openid-connect/token
api=$url/admin/realms/setpiece
tenant=$(awk '/^[[:space:]]*id:/ { sub(/^[^:]*:[[:space:]]*/, ""); print; exit }' "$tenants")
answer=$(mktemp)
trap 'rm -f "$answer"' EXIT

failed=0
report() { # name, 0 when it held, what was seen
  if [ "$2" = 0 ]; then echo "PASS $1"; else echo "FAIL $1: $3" >&2; failed=1; fi
}
call() { # token, method, path, JSON body when there is one -> the status; the answer goes to $answer
  curl -sS -o "$answer" -w '%{http_code}' -X "$2" -H "Authorization: Bearer $1" \
    ${4:+-H 'Content-Type: application/json' -d "$4"} "$api$3"
}
reads() { # name, path, jq expression the answer must meet
  local status held=1
  status=$(call "$people" GET "$2")
  if [ "$status" = 200 ] && jq -e --arg t "$tenant" "$3" "$answer" >/dev/null 2>&1; then held=0; fi
  report "$1" "$held" "HTTP $status $(head -c 300 "$answer")"
}
refused() { # name, method, path, body
  local status held=0
  status=$(call "$people" "$2" "$3" "${4:-}")
  [ "$status" = 403 ] || held=1
  report "$1 is refused" "$held" "HTTP $status, expected 403"
}
grant() { # curl options -> the token endpoint's status, answer in $answer
  curl -sS -o "$answer" -w '%{http_code}' "$@" "$token_url"
}

status=$(grant -d grant_type=client_credentials -d "client_id=$client" --data-urlencode "client_secret@$secret")
[ "$status" = 200 ] || { echo "FAIL the login gets a token: HTTP $status $(cat "$answer")" >&2; exit 1; }
people=$(jq -er .access_token "$answer")
echo "PASS the login gets a token"

admin=$(curl -fsS --data-urlencode "password@$pwfile" -d username=admin -d grant_type=password -d client_id=admin-cli \
  "$url/realms/master/protocol/openid-connect/token" | jq -er .access_token)

# The refusals below can't try every right there is, so first: these four roles and no others.
call "$admin" GET "/users?username=service-account-$client&exact=true" >/dev/null
account=$(jq -er '.[0].id' "$answer")
call "$admin" GET "/users/$account/role-mappings" >/dev/null
report "it holds manage-organizations, manage-users, view-organizations and view-users, and no other admin role" \
  "$(jq -e '.clientMappings | keys == ["realm-management"] and (.["realm-management"].mappings | map(.name) | sort) == ["manage-organizations", "manage-users", "view-organizations", "view-users"]' "$answer" >/dev/null; echo $?)" \
  "$(jq -c '.clientMappings | map_values(.mappings | map(.name))' "$answer")"

# What the people service needs.
reads "finds the organization by its tenant id" "/organizations?q=tenant_id:$tenant" 'length == 1'
org=$(jq -r '.[0].id // "none"' "$answer")
# shellcheck disable=SC2016 # $t is jq's
reads "reads that organization's tenant id" "/organizations/$org" '.attributes.tenant_id == [$t]'
# Without view-users Keycloak answers 200 with an empty list, so the check names the people it expects.
reads "lists the members, with id, name, email and whether they are active" "/organizations/$org/members" \
  'map(select(.id and .firstName and .lastName and .email and .enabled) | .username) | index("test-dev") != null and index("test-dev-2") != null'
bob=$(jq -r '.[]? | select(.username == "test-dev-2").id' "$answer")
bob=${bob:-none}
# An exact search also matches an email, but not part of a username: makeFirstAdmin relies on finding the one it names.
reads "finds a member by the exact username" "/organizations/$org/members?search=test-dev&exact=true&max=1000" 'map(.username) == ["test-dev"]'
reads "finds a member by part of a name" "/organizations/$org/members?search=bob" 'map(.username) == ["test-dev-2"]'
reads "reads one member by id" "/organizations/$org/members/$bob" '.username == "test-dev-2"'
call "$admin" GET "/users?username=test-no-org&exact=true" >/dev/null
outsider=$(jq -er '.[0].id' "$answer")
status=$(call "$people" GET "/organizations/$org/members/$outsider")
report "a person outside the organization is not a member" "$([ "$status" = 404 ] && echo 0 || echo 1)" "HTTP $status, expected 404"

reads "lists the invites" "/organizations/$org/invitations" 'type == "array"'
# With no mail server Keycloak gets as far as the email, which shows the right to send it.
status=$(curl -sS -o "$answer" -w '%{http_code}' -H "Authorization: Bearer $people" -d email=people-login-check@example.test \
  "$api/organizations/$org/members/invite-user")
report "may send an invite" "$([ "$status" = 204 ] || { [ "$status" = 500 ] && jq -e '.errorMessage == "Failed to send invite email"' "$answer" >/dev/null; }; echo $?)" \
  "HTTP $status $(head -c 300 "$answer")"
status=$(call "$people" GET "/organizations/$org/invitations?email=people-login-check@example.test")
invite=$(jq -r '.[0].id // "none"' "$answer")
status=$(call "$people" DELETE "/organizations/$org/invitations/$invite")
report "may cancel an invite" "$([ "$status" = 204 ] || { [ "$invite" = none ] && [ "$status" = 404 ]; }; echo $?)" "HTTP $status"

call "$admin" GET "/users/$bob" >/dev/null
before=$(jq -cS 'del(.notBefore)' "$answer") # signing out moves notBefore
may() { # name, method, path, body
  local status
  status=$(call "$people" "$2" "$3" "${4:-}")
  report "may $1" "$([ "$status" = 204 ]; echo $?)" "HTTP $status $(head -c 300 "$answer")"
}
may "turn an account off" PUT "/users/$bob" '{"enabled":false}'
reads "sees that it is off" "/organizations/$org/members/$bob" '.enabled == false'
may "sign its person out" POST "/users/$bob/logout"
may "turn it on again" PUT "/users/$bob" '{"enabled":true}'
status=$(call "$people" PUT "/users/$bob/execute-actions-email?lifespan=1800&client_id=setpiece-alpha-web" '["UPDATE_PASSWORD"]')
report "may email a password reset" "$([ "$status" = 204 ] || { [ "$status" = 500 ] && jq -e '.errorMessage | startswith("Failed to send execute actions email:")' "$answer" >/dev/null; }; echo $?)" \
  "HTTP $status $(head -c 300 "$answer")"
call "$admin" GET "/users/$bob" >/dev/null
report "the rest of the person is unchanged" "$([ "$(jq -cS 'del(.notBefore)' "$answer")" = "$before" ]; echo $?)" "$(jq -c . "$answer")"

# manage-users is wider than that: Keycloak has no smaller role, so the service keeps itself to the changes above. What
# stops at Keycloak is the realm, and any admin role but the login's own.
refused "changing the realm" PUT "" '{"realm":"setpiece","bruteForceProtected":false}'
call "$admin" GET "/clients?clientId=realm-management" >/dev/null
management=$(jq -er '.[0].id' "$answer")
call "$admin" GET "/clients/$management/roles/realm-admin" >/dev/null
role=$(jq -c '[{id, name}]' "$answer")
refused "making someone a realm admin" POST "/users/$bob/role-mappings/clients/$management" "$role"
# The control: the same change from an admin goes through, so the refusal is about the login and not the request.
status=$(call "$admin" POST "/users/$bob/role-mappings/clients/$management" "$role")
report "an admin can make the same change" "$([ "$status" = 204 ]; echo $?)" "HTTP $status, expected 204"
call "$admin" DELETE "/users/$bob/role-mappings/clients/$management" "$role" >/dev/null

# What it has no reason to read.
refused "reading the clients and their secrets" GET /clients
refused "reading the sign-in events" GET /events
status=$(curl -sS -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $people" "$url/admin/realms/master/users")
report "reading the master realm is refused" "$([ "$status" = 401 ] || [ "$status" = 403 ]; echo $?)" "HTTP $status, expected 401 or 403"

# The login is for the people service alone: no person signs in with it, and the edge does not take its token.
# (edge-auth wants setpiece-edge in `aud`.)
payload=$(cut -d. -f2 <<<"$people" | tr '_-' '/+')
while [ $((${#payload} % 4)) -ne 0 ]; do payload="$payload="; done
base64 -d <<<"$payload" >"$answer"
report "its token does not name the edge" \
  "$(jq -e '(.aud // []) | if type == "array" then . else [.] end | index("setpiece-edge") == null' "$answer" >/dev/null; echo $?)" "$(jq -c .aud "$answer")"
status=$(grant -d grant_type=client_credentials -d "client_id=$client" -d client_secret=wrong)
report "a wrong secret is refused" "$([ "$status" = 401 ]; echo $?)" "HTTP $status, expected 401"
status=$(grant -d grant_type=password -d "client_id=$client" --data-urlencode "client_secret@$secret" -d username=test-dev -d password=x)
report "it takes no person's password" "$([ "$status" = 400 ] && jq -e '.error == "unauthorized_client"' "$answer" >/dev/null; echo $?)" "HTTP $status $(cat "$answer")"

exit "$failed"
