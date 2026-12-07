# shellcheck shell=bash
# shellcheck disable=SC2016 # single-quoted strings are run by bash inside the container, or are jq
# Group k4: a Keycloak token from the hand-written realm carries the claims the edge relies on
# (E-1, E-2, K-4). Raw tokens and passwords never print.

K4_TENANT=0b6f3f9e-5d1c-4c11-9a0e-000000000001

# kcadm inside the keycloak container, signed in with the bootstrap password read there.
k4_kc() {
  docker exec -i setpiece-keycloak-1 bash -c '
    kc=/opt/keycloak/bin/kcadm.sh; cfg=/tmp/kcadm.config
    pw=$(sed -n "s/^bootstrap-admin-password=//p" /run/secrets/keycloak.conf)
    $kc config credentials --config $cfg --server http://localhost:8080 --realm master --user admin --password "$pw" > /dev/null 2>&1 || exit 3
    '"$1"
}

k4_fixture() {
  scripts/secrets-init spike/secrets.spike.yaml || return 1
  k4_kc 'u=$(cat); $kc set-password --config $cfg -r setpiece --username spike-user --new-password "$u"' \
    < secrets/spike_keycloak_user
}
k4_e1() {
  local orgs org id members
  orgs=$(k4_kc '$kc get organizations --config $cfg -r setpiece') || return 1
  jq -c '[.[] | {alias, attributes}]' <<< "$orgs"
  id=$(jq -r '.[] | select(.alias == "spike-org") | .id' <<< "$orgs")
  [ -n "$id" ] || return 1
  members=$(k4_kc "\$kc get organizations/$id/members --config \$cfg -r setpiece" | jq -r '[.[].username] | join(",")')
  echo "members: $members"
  # The list answer leaves attributes out; read the organisation itself.
  org=$(k4_kc "\$kc get organizations/$id --config \$cfg -r setpiece") || return 1
  echo "attributes: $(jq -c .attributes <<< "$org")"
  [ "$members" = spike-user ] && jq -e --arg t "$K4_TENANT" '.attributes.tenant_id == [$t]' <<< "$org" > /dev/null
}
# Prints the decoded header and claims of the access token, never the token.
k4_token() {
  docker run --rm --network setpiece_idp -v "$ROOT/secrets/spike_keycloak_user:/run/secrets/spike_keycloak_user:ro" \
    --user 65532:65532 "$NODE_IMAGE" node -e '
      const pw = require("node:fs").readFileSync("/run/secrets/spike_keycloak_user", "utf8");
      const body = new URLSearchParams({ grant_type: "password", client_id: "edge", username: "spike-user", password: pw, scope: "openid organization" });
      fetch("http://keycloak:8080/realms/setpiece/protocol/openid-connect/token", { method: "POST", body })
        .then(async r => { const j = await r.json(); if (!j.access_token) { console.log(JSON.stringify({ status: r.status, error: j.error })); process.exit(1); }
          const [h, p] = j.access_token.split(".").slice(0, 2).map(s => JSON.parse(Buffer.from(s, "base64url")));
          console.log(JSON.stringify({ header: h, claims: p })); })
        .catch(e => { console.log(e.message); process.exit(1); });'
}

check K-4-fixture "spike-user's password set from a secret file" k4_fixture
check E-1 "realm setpiece has organisation spike-org with tenant_id and member spike-user" k4_e1
check E-2 "keycloak is on idp only" test "$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' setpiece-keycloak-1)" = "setpiece_idp "
_tok=$(k4_token)
echo "decoded token: $(jq -c '{header: .header, claims: (.claims | {iss, aud, azp, client_id, typ, organization, sub})}' <<< "$_tok" 2>/dev/null || echo "$_tok")"
check K-4-typ "header typ is at+jwt" jq -e '.header.typ == "at+jwt"' <<< "$_tok"
check K-4-aud "aud is edge or contains it" jq -e '.claims.aud | if type == "array" then index("edge") != null else . == "edge" end' <<< "$_tok"
check K-4-client_id "client_id claim is edge" jq -e '.claims.client_id == "edge"' <<< "$_tok"
check K-4-tenant_id "tenant_id at organization[\"spike-org\"].tenant_id[0] (the path Phase 2 reads)" \
  jq -e --arg t "$K4_TENANT" '.claims.organization["spike-org"].tenant_id[0] == $t' <<< "$_tok"
unset _tok
