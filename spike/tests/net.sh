# shellcheck shell=bash
# Group net: network membership as design-checkpoint §4.12 lays it out (J-1). Base services only;
# the test overlay's containers are left out.

net_members() {  # <net>: running members' service names, plus one-shots from the compose config
  {
    docker network inspect "setpiece_$1" -f '{{range .Containers}}{{.Name}} {{end}}' | tr ' ' '\n' | grep . \
      | xargs -r -n1 docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}'
    dc config --format json | jq -r --arg n "$1" '.services | to_entries[] | select((.value.restart // "no") == "no")
      | select(.value.networks | has($n)) | .key'
  } | sort -u | grep -Fxf <(dc config --services)
}
net_j1() {
  local n got want bad=0
  for n in edge idp services data ops mail; do
    got=$(net_members "$n" | tr '\n' ' ')
    want=$(jq -r --arg n "$n" '.[$n] | sort | join(" ")' spike/expected-networks.json)
    echo "$n: $got"
    [ "$got" = "$want " ] || { echo "  expected: $want"; bad=1; }
  done
  return "$bad"
}
net_internal() {
  local n i bad=0
  for n in edge idp services data ops mail; do
    i=$(docker network inspect -f '{{.Internal}}' "setpiece_$n"); echo "$n internal=$i"
    case "$n:$i" in idp:true|data:true|edge:false|services:false|ops:false|mail:false) ;; *) bad=1 ;; esac
  done
  return "$bad"
}
check J-1-members "every network holds exactly the §4.12 members" net_j1
check J-1-internal "idp and data are internal, the other four are not" net_internal
check J-1-connect "connect is on data only" \
  test "$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' setpiece-connect-1)" = "setpiece_data "
