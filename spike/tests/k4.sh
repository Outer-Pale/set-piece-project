# shellcheck shell=bash
# shellcheck disable=SC2016 # single-quoted strings are run by bash inside the container, or are jq
# Group k4: a Keycloak token from the generated test realm (keycloak/realm.test.json, applied by
# keycloak-init with SEED_TEST_USERS=true) carries the claims the edge relies on (E-1, E-2, K-4).
# Plan 02-22 replaced Phase 1's hand-written realm; the tenant comes from deploy/tenants.yaml.
# Raw tokens and passwords never print.

read -r K4_ALIAS K4_TENANT < <(awk '
  /^[[:space:]]*-?[[:space:]]*alias:/ { sub(/^[^:]*:[[:space:]]*/, ""); alias = $0 }
  /^[[:space:]]*id:/ { sub(/^[^:]*:[[:space:]]*/, ""); print alias, $0; exit }
' deploy/tenants.yaml)

# kcadm inside the keycloak container, signed in with the bootstrap password read there.
k4_kc() {
  docker exec -i setpiece-keycloak-1 bash -c '
    kc=/opt/keycloak/bin/kcadm.sh; cfg=/tmp/kcadm.config
    pw=$(sed -n "s/^bootstrap-admin-password=//p" /run/secrets/keycloak.conf)
    $kc config credentials --config $cfg --server http://localhost:8080 --realm master --user admin --password "$pw" > /dev/null 2>&1 || exit 3
    '"$1"
}

k4_init() {
  docker inspect -f 'keycloak-init exit={{.State.ExitCode}}' setpiece-keycloak-init-1 \
    && docker inspect -f 'keycloak-init-check exit={{.State.ExitCode}}' setpiece-keycloak-init-check-1 \
    && [ "$(docker inspect -f '{{.State.ExitCode}}' setpiece-keycloak-init-1)" = 0 ] \
    && [ "$(docker inspect -f '{{.State.ExitCode}}' setpiece-keycloak-init-check-1)" = 0 ]
}
k4_e1() {
  local orgs org id members
  orgs=$(k4_kc '$kc get organizations --config $cfg -r setpiece') || return 1
  jq -c '[.[] | {alias}]' <<< "$orgs"
  id=$(jq -r --arg a "$K4_ALIAS" '.[] | select(.alias == $a) | .id' <<< "$orgs")
  [ -n "$id" ] || return 1
  members=$(k4_kc "\$kc get organizations/$id/members --config \$cfg -r setpiece" | jq -r '[.[].username] | sort | join(",")')
  echo "members: $members"
  # The list answer leaves attributes out; read the organisation itself.
  org=$(k4_kc "\$kc get organizations/$id --config \$cfg -r setpiece") || return 1
  echo "attributes: $(jq -c .attributes <<< "$org")"
  [[ ",$members," == *,test-dev,* ]] && jq -e --arg t "$K4_TENANT" '.attributes.tenant_id == [$t]' <<< "$org" > /dev/null
}
# Prints the decoded header and claims of the access token, never the token.
k4_token() {
  docker run --rm --network setpiece_idp -v "$ROOT/secrets/keycloak_test_user_password:/run/secrets/keycloak_test_user_password:ro" \
    --user 65532:65532 "$NODE_IMAGE" node -e '
      const pw = require("node:fs").readFileSync("/run/secrets/keycloak_test_user_password", "utf8");
      const body = new URLSearchParams({ grant_type: "password", client_id: "setpiece-test", username: "test-dev", password: pw, scope: "openid organization" });
      fetch("http://keycloak:8080/realms/setpiece/protocol/openid-connect/token", { method: "POST", body })
        .then(async r => { const j = await r.json(); if (!j.access_token) { console.log(JSON.stringify({ status: r.status, error: j.error })); process.exit(1); }
          const [h, p] = j.access_token.split(".").slice(0, 2).map(s => JSON.parse(Buffer.from(s, "base64url")));
          console.log(JSON.stringify({ header: h, claims: p })); })
        .catch(e => { console.log(e.message); process.exit(1); });'
}

check K-4-init "keycloak-init applied the test realm and keycloak-init-check passed" k4_init
check E-1 "realm setpiece has organisation $K4_ALIAS with tenant_id $K4_TENANT and member test-dev" k4_e1
check E-2 "keycloak is on idp, and mail to send email, only" test "$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' setpiece-keycloak-1)" = "setpiece_idp setpiece_mail "
_tok=$(k4_token)
echo "decoded token: $(jq -c '{header: .header, claims: (.claims | {iss, aud, azp, client_id, typ, organization, sub})}' <<< "$_tok" 2>/dev/null || echo "$_tok")"
check K-4-typ "header typ is at+jwt" jq -e '.header.typ == "at+jwt"' <<< "$_tok"
check K-4-aud "aud is setpiece-edge or contains it" jq -e '.claims.aud | if type == "array" then index("setpiece-edge") != null else . == "setpiece-edge" end' <<< "$_tok"
check K-4-client_id "client_id claim is setpiece-test" jq -e '.claims.client_id == "setpiece-test"' <<< "$_tok"
check K-4-tenant_id "tenant_id at organization[\"$K4_ALIAS\"].tenant_id[0] (the path edge-auth reads)" \
  jq -e --arg a "$K4_ALIAS" --arg t "$K4_TENANT" '.claims.organization[$a].tenant_id[0] == $t' <<< "$_tok"
unset _tok
