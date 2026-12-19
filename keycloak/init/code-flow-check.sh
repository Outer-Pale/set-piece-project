#!/usr/bin/env bash
# The alpha session helper's client, signed in the way the helper does it (OP-415, spike R1): code flow with PKCE
# and the client secret, through Keycloak's own login pages. The client has no password grant, so token-shape.sh
# can't reach it. Each assertion prints PASS or FAIL by name; any FAIL makes the exit status non-zero.
#
# Usage: code-flow-check.sh <realm-url> <helper-origin> <user> <password-file> <client-secret-file> <expected-name>
#   <realm-url> is Keycloak's realm base, e.g. http://localhost:8080/realms/setpiece.
# Env:   TENANTS_FILE (default deploy/tenants.yaml): its first tenant is the expected organization.
set -euo pipefail

realm=${1:?usage: code-flow-check.sh <realm-url> <helper-origin> <user> <password-file> <client-secret-file> <expected-name>}
origin=${2:?}
user=${3:?}
pwfile=${4:?}
secretfile=${5:?}
want_name=${6:?}
client=setpiece-alpha-web
redirect="$origin/auth/callback"
oidc="$realm/protocol/openid-connect"
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tenants=${TENANTS_FILE:-$here/../../deploy/tenants.yaml}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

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
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
form_action() { # the login form's action URL in the HTML file $1, entities decoded
  grep -o 'id="kc-form-login"[^>]*action="[^"]*"\|action="[^"]*"[^>]*id="kc-form-login"' "$1" \
    | sed 's/.*action="\([^"]*\)".*/\1/' | sed 's/&amp;/\&/g' | head -n1
}
auth_url() { # redirect URI -> the authorization request
  printf '%s/auth?client_id=%s&response_type=code&scope=openid&state=s1&redirect_uri=%s&code_challenge=%s&code_challenge_method=S256' \
    "$oidc" "$client" "$(jq -rn --arg u "$1" '$u | @uri')" "$challenge"
}

verifier=$(openssl rand 32 | b64url)
challenge=$(printf '%s' "$verifier" | openssl dgst -sha256 -binary | b64url)

# The redirect URI is the helper's callback only.
bad=$(curl -s -o /dev/null -w '%{http_code}' "$(auth_url "https://evil.example/auth/callback")")
check other-redirect ". == 400" "$bad"

# Keycloak's login may ask for the username and the password on one page or two (organizations' identity-first
# step), so post both to each form until Keycloak redirects to the callback.
jar="$work/cookies"
curl -fsS -c "$jar" -b "$jar" -o "$work/page.html" "$(auth_url "$redirect")"
location=
for _ in 1 2 3; do
  action=$(form_action "$work/page.html")
  [ -n "$action" ] || { echo "FAIL login: no login form" >&2; sed -n '1,40p' "$work/page.html" >&2; exit 1; }
  location=$(curl -sS -c "$jar" -b "$jar" -o "$work/page.html" -w '%{redirect_url}' \
    --data-urlencode "username=$user" --data-urlencode "password@$pwfile" "$action")
  case "$location" in "$redirect"*) break ;; esac
done
code=$(sed -n 's/.*[?&]code=\([^&]*\).*/\1/p' <<<"$location")
[ -n "$code" ] || { echo "FAIL login: no code in the redirect '$location'" >&2; exit 1; }
echo "PASS login"

token() { # extra form fields... -> token response JSON (and the HTTP status on the last line)
  curl -sS -w '\n%{http_code}' --data-urlencode "client_id=$client" "$@" "$oidc/token"
}
resp=$(token --data-urlencode "client_secret@$secretfile" -d grant_type=authorization_code \
  --data-urlencode "code=$code" --data-urlencode "redirect_uri=$redirect" --data-urlencode "code_verifier=$verifier")
body=$(sed '$d' <<<"$resp")
access=$(jq -er .access_token <<<"$body")
idtok=$(jq -er .id_token <<<"$body")
refresh=$(jq -er .refresh_token <<<"$body")
hdr=$(segment "$access" 1)
pay=$(segment "$access" 2)
idpay=$(segment "$idtok" 2)

check typ '.typ == "at+jwt"' "$hdr"
check aud '(.aud // []) | if type == "array" then . else [.] end | index("setpiece-edge") != null' "$pay"
check client_id ".client_id == \"$client\"" "$pay"
check organization ".organization == {\"$alias\": {\"tenant_id\": [\"$id\"]}}" "$pay"
check lifespan '.exp - .iat == 60' "$pay"
check access-no-person '[has("name"), has("email"), has("preferred_username")] == [false, false, false]' "$pay"
check id-name ".name == \"$want_name\"" "$idpay"
check id-email ".email == \"$user@example.test\" and .preferred_username == \"$user\"" "$idpay"

# The refresh the helper makes after 60 s works with the secret and is refused without it.
check refresh 'last == "200"' "$(token --data-urlencode "client_secret@$secretfile" -d grant_type=refresh_token \
  --data-urlencode "refresh_token=$refresh" | jq -R . | jq -s .)"
check wrong-secret 'last == "401"' "$(token -d client_secret=wrong -d grant_type=refresh_token \
  --data-urlencode "refresh_token=$refresh" | jq -R . | jq -s .)"
# Direct grants are off: the password grant is refused even with the secret.
check no-password-grant 'last == "400"' "$(token --data-urlencode "client_secret@$secretfile" -d grant_type=password \
  --data-urlencode "username=$user" --data-urlencode "password@$pwfile" | jq -R . | jq -s .)"

exit $failed
