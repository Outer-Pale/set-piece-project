# shellcheck shell=bash
# Group pg: Postgres settings, base init and the hba allowlist (spec C-1 to C-4).

pg_q() { docker exec -u postgres setpiece-postgres-1 psql -U postgres -d postgres -tAc "$1"; }

pg_c1() {
  local s v bad=0
  for s in wal_level:logical max_replication_slots:16 max_wal_senders:16 max_slot_wal_keep_size:10GB; do
    v=$(pg_q "show ${s%%:*}")
    echo "${s%%:*}=$v"
    [ "$v" = "${s#*:}" ] || bad=1
  done
  return "$bad"
}
pg_c2() {
  local out
  out=$(pg_q "select string_agg(datname, ',' order by datname) from pg_database where datname in ('keycloak','openfga')")
  echo "databases: $out"; [ "$out" = keycloak,openfga ] || return 1
  out=$(pg_q "select string_agg(rolname, ',' order by rolname) from pg_roles where rolname in ('keycloak','openfga','monitor')")
  echo "roles: $out"; [ "$out" = keycloak,monitor,openfga ] || return 1
  out=$(pg_q "select pg_has_role('monitor', 'pg_monitor', 'member')")
  echo "monitor in pg_monitor: $out"; [ "$out" = t ] || return 1
  out=$(pg_q "select string_agg(d || '=' || has_database_privilege('public', d, 'connect'), ',') from unnest(array['postgres','keycloak','openfga']) d")
  echo "public connect: $out"; [ "$out" = postgres=false,keycloak=false,openfga=false ]
}
pg_c3() {
  local rules mount
  rules=$(pg_q "select type, database, user_name, auth_method from pg_hba_file_rules order by rule_number")
  printf '%s\n' "$rules"
  printf '%s\n' "$rules" | grep -q '^host|{keycloak}|{keycloak}|scram-sha-256$' || return 1
  printf '%s\n' "$rules" | grep -q '^host|{openfga}|{openfga}|scram-sha-256$' || return 1
  printf '%s\n' "$rules" | grep -q '^host|{postgres}|{monitor}|scram-sha-256$' || return 1
  ! printf '%s\n' "$rules" | grep -q 'replication}|{all}' || return 1
  [ "$(tail -n1 pg/pg_hba.conf)" = 'include_dir hba.d' ] || return 1
  mount=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/postgresql/hba.d"}}{{.Source}}{{end}}{{end}}' setpiece-postgres-1)
  echo "hba.d mount: $mount"; [ -d "$mount" ]
}
pg_c4() {
  local j h code
  j=$(dc config --format json)
  jq -e '.services.openfga.depends_on["openfga-migrate"].condition == "service_completed_successfully"
    and .services["openfga-migrate"].depends_on["pg-init"].condition == "service_completed_successfully"
    and .services["pg-init"].depends_on.postgres.condition == "service_healthy"' <<< "$j" || return 1
  h=$(docker inspect -f '{{.State.Health.Status}}' setpiece-openfga-1)
  code=$(docker inspect -f '{{.State.ExitCode}}' setpiece-pg-init-1)
  echo "openfga=$h pg-init exit=$code"
  [ "$h" = healthy ] && [ "$code" = 0 ]
}

check C-1 "Postgres runs with logical WAL, 16 slots and senders, 10GB slot WAL cap" pg_c1
check C-2 "base databases and roles exist, monitor in pg_monitor, no public connect" pg_c2
check C-3 "hba allowlist names only the base pairs, no replication for all, hba.d is a directory" pg_c3
check C-4 "openfga waits on openfga-migrate, which waits on pg-init; pg-init exited 0" pg_c4
