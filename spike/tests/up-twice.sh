# shellcheck shell=bash
# Group up-twice: scripts/up from nothing, twice (A-1, A-2, A-3, A-5). Destroys this project's
# containers, volumes and secret files first; touches nothing else.

ut_clean() {
  dco down -v --remove-orphans > /dev/null 2>&1
  rm -rf secrets generated
  rm -f pg/hba.d/*.conf
  echo "free -m before:"; free -m
  echo "git status --short:"; git status --short
}
ut_a5() {
  local d log rc
  d=$(mktemp -d); log=$d/calls
  cat > "$d/docker" <<SHIM
#!/bin/sh
if [ "\$1 \$2 \$3" = "compose version --short" ]; then echo 0.0.0-shim; exit 0; fi
echo "\$*" >> "$log"; exit 1
SHIM
  chmod +x "$d/docker"
  PATH="$d:$PATH" scripts/up > /dev/null 2>&1; rc=$?
  echo "scripts/up exit $rc; other docker calls: $(cat "$log" 2>/dev/null || echo none)"
  rm -rf "$d"
  [ "$rc" -ne 0 ] && ! grep -q ' up ' "$log" 2> /dev/null
}

ut_ids() { docker ps --filter label=com.docker.compose.project=setpiece --format '{{.Names}} {{.ID}}' | sort; }
ut_health() {
  local c h bad=0
  for c in $(docker ps --filter label=com.docker.compose.project=setpiece --format '{{.Names}}' | sort); do
    h=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}no-check{{end}}' "$c"); echo "$c $h"
    case "$h" in healthy) ;; no-check) case "$c" in *otel-collector-1|*otel-hostmetrics-1) ;; *) bad=1 ;; esac ;; *) bad=1 ;; esac
  done
  # services.txt also lists the generated services, which run only with IMAGE_EDGE_AUTH (plan 02-21).
  [ "$(docker ps --filter label=com.docker.compose.project=setpiece -q | wc -l)" -eq "$(grep -Fxc -f <(dc config --services) platform/services.txt)" ] || { echo "running count differs from services.txt"; bad=1; }
  return "$bad"
}
ut_oneshots() { local c; for c in pg-init openfga-migrate kafka-init; do docker inspect -f "$c started={{.State.StartedAt}} exit={{.State.ExitCode}}" "setpiece-$c-1"; done; }
ut_listing() {
  echo "## databases"; docker exec -u postgres setpiece-postgres-1 psql -tAc 'select datname from pg_database order by 1'
  echo "## roles"; docker exec -u postgres setpiece-postgres-1 psql -tAc 'select rolname from pg_roles order by 1'
  echo "## topics"; docker exec setpiece-kafka-1 /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --command-config /tmp/admin.properties --list | sort
  echo "## users"; docker exec setpiece-kafka-1 /opt/kafka/bin/kafka-configs.sh --bootstrap-server kafka:9092 --command-config /tmp/admin.properties --describe --entity-type users | sort
  echo "## acls"; docker exec setpiece-kafka-1 /opt/kafka/bin/kafka-acls.sh --bootstrap-server kafka:9092 --command-config /tmp/admin.properties --list | grep principal | sort
  echo "## connectors"; docker exec setpiece-connect-1 curl -sS localhost:8083/connectors; echo
  echo "## keycloak"; docker exec setpiece-keycloak-1 bash -c '
    kc=/opt/keycloak/bin/kcadm.sh; cfg=/tmp/kcadm.config
    pw=$(sed -n "s/^bootstrap-admin-password=//p" /run/secrets/keycloak.conf)
    $kc config credentials --config $cfg --server http://localhost:8080 --realm master --user admin --password "$pw" > /dev/null 2>&1
    $kc get realms --config $cfg --fields realm; $kc get organizations --config $cfg -r setpiece --fields alias
    $kc get users --config $cfg -r setpiece --fields username' | tr -d ' \n'; echo
  echo "## cluster id"; docker exec setpiece-kafka-1 cat /var/lib/kafka/data/cluster.id; echo
}

check A-clean "this project's containers, volumes and secret files removed" ut_clean
check A-5 "scripts/up refuses a Compose older than platform/compose.version and starts nothing" ut_a5

_tr1=$(mktemp)
check A-1-up1 "scripts/up from nothing" bash -c "bash -x scripts/up 2> '$_tr1' | tail -n 5"
check A-2 "no IMAGE_EDGE_AUTH and no fga/fga.mod, so neither compose.services.yaml nor fga-init is used" \
  bash -c "[ -z \"\${IMAGE_EDGE_AUTH:-}\" ] && [ ! -e fga/fga.mod ] && ! grep -E '^\+ docker compose ' '$_tr1' | grep -q 'compose.services.yaml\|fga-init'"
ut_a3() {
  local first_secrets first_up waits
  first_secrets=$(grep -n 'scripts/secrets-init' "$_tr1" | head -n1 | cut -d: -f1)
  first_up=$(grep -n 'docker compose .* up ' "$_tr1" | head -n1 | cut -d: -f1)
  waits=$(grep -- '--wait' "$_tr1")
  printf '%s\n' "$waits"
  [ -n "$first_secrets" ] && [ "$first_secrets" -lt "$first_up" ] \
    && grep -q 'docker compose -f compose.base.yaml up -d --wait --wait-timeout 300 postgres openfga$' "$_tr1" \
    && ! printf '%s\n' "$waits" | grep -Eq 'pg-init|kafka-init|openfga-migrate|fga-init'
}
check A-3 "secrets first, then postgres and openfga on the base, no one-shot on a --wait line" ut_a3
check A-1-run1 "every long-running container is healthy after run 1" ut_health
_ids1=$(ut_ids); _list1=$(ut_listing 2>&1); _os1=$(ut_oneshots)
check A-1-up2 "scripts/up a second time" bash -c "scripts/up 2>&1 | tail -n 3"
check A-1-healthy "every long-running container is healthy after run 2" ut_health
check A-1-not-recreated "no container was recreated" diff <(printf '%s\n' "$_ids1") <(ut_ids)
_list2=$(ut_listing 2>&1)
check A-1-no-duplicates "databases, roles, topics, users, ACLs, connectors, realm objects and cluster id unchanged" \
  diff <(printf '%s\n' "$_list1") <(printf '%s\n' "$_list2")
echo "one-shots after run 1:"; printf '%s\n' "$_os1" | sed 's/^/    | /'
echo "one-shots after run 2:"; ut_oneshots | sed 's/^/    | /'
rm -f "$_tr1"
unset _tr1 _ids1 _list1 _list2 _os1
