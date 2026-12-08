# shellcheck shell=bash
# Group overlay: the test-only fixtures, then the base and overlay long-running services.

ov_up() {
  local svcs
  scripts/secrets-init || return 1
  scripts/secrets-init spike/secrets.spike.yaml || return 1
  cp spike/hba-spike.conf pg/hba.d/spike.conf
  # shellcheck disable=SC2207
  svcs=($(dco config --format json | jq -r '.services | to_entries[] | select((.value.restart // "no") != "no") | .key'))
  echo "waiting on: ${svcs[*]}"
  dco up -d --wait "${svcs[@]}" || return 1
  dco run --rm spike-init || return 1
  dco run --rm spike-kafka-init || return 1
  docker exec -u postgres setpiece-postgres-1 psql -tAc 'select pg_reload_conf()' || return 1
  # Kong looked up the overlay's upstream names before they existed and caches a failed lookup for
  # dns_not_found_ttl (30 s). A restart starts it with an empty cache.
  dco restart kong > /dev/null && dco up -d --wait kong
}
check overlay-up "test fixtures in place; base and overlay long-running services healthy" ov_up
