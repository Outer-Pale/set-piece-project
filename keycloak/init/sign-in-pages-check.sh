#!/usr/bin/env bash
# Keycloak serves the theme in keycloak/theme on its sign-in and error pages (plan 1.10): Setpiece's words, the
# operator's contact as plain text, its stylesheet and script, and a link back to the app from an error page.
#
# Usage: sign-in-pages-check.sh <keycloak-url> <helper-origin>
#   Keycloak must run with SUPPORT_CONTACT='Sam <b>Lee</b> (sam@example.com)'.
set -euo pipefail

base=${1:?usage: sign-in-pages-check.sh <keycloak-url> <helper-origin>}
origin=${2:?}
failed=0
has() { # name, text, page
  if grep -qF -- "$2" <<< "$3"; then echo "PASS $1"; else echo "FAIL $1: no $2" >&2; failed=1; fi
}

auth="$base/realms/setpiece/protocol/openid-connect/auth?client_id=setpiece-alpha-web&response_type=code&scope=openid"
auth+="&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=S256&redirect_uri="
contact='Need help? Contact Sam &lt;b&gt;Lee&lt;/b&gt; (sam@example.com).'

page=$(curl -fsS "$auth$origin/auth/callback")
has "the sign-in page has the app's name" '<title>Sign in · Setpiece alpha</title>' "$page"
has "the sign-in page shows the contact as typed" "$contact" "$page"
for file in css/setpiece.css js/setpiece-2.js; do
  path=$(grep -oE "/resources/[^\"]+/$file" <<< "$page" | head -n1 || true)
  code=$(curl -s -o /dev/null -w '%{http_code}' "$base${path:-/missing}")
  has "$file is served" 200 "$code"
done

page=$(curl -sS "$auth"https://evil.example/)
has "an error page has Setpiece's words, with their apostrophe" "Sign-in can't continue" "${page//&#39;/\'}"
has "an error page shows the contact" "$contact" "$page"
has "an error page links back to the app" "href=\"$origin/\"" "$page"
exit "$failed"
