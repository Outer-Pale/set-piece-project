#!/usr/bin/env bash
# The `backup` container of compose.coolify.yaml (people and access plan 1.3; docs/runbooks/backup-restore.md): each
# night one consistent copy of every database (pg_basebackup) and the secrets/ folder, encrypted to a key whose
# private half is not on the server, copied to a storage bucket. Kafka is not copied: after a restore each connector
# publishes its service's outbox again, and the consumers' inboxes drop what they have already handled.
#   backup.sh             the container's loop: a backup when the newest one is older than the last 02:00 UTC, so a
#                         missed night is made up; a failed one is tried again after 30 minutes. It reports to the
#                         Collector all the while, also when an attempt hangs
#   backup.sh now         one backup now
#   backup.sh restore <latest | file name in the bucket | /path>
#                         run by scripts/backup-restore, with the private key on stdin: checks the whole backup, then
#                         replaces the Postgres volume (/pgvol) and secrets/, empties the Kafka volume (/kafka)
#                         and has Grafana (/lgtm) take the backup's admin password
# A backup's name carries its time and the databases' own identifier, which a restore keeps and a new server's databases
# don't have. So a server that has lost its data, or has not been restored yet, can't add an empty platform to the
# bucket as its "latest".
# It never prints a secret, and names what failed.
set -Eeuo pipefail

secrets=${SECRETS_DIR:-/secrets}
metrics=${METRICS_URL:-http://otel-collector:4318/v1/metrics}
poll_s=${BACKUP_POLL_S:-60}
tmp=${TMPDIR:-/tmp}/backup

say() { echo "backup: $*"; }
die() { echo "backup: FAIL $*" >&2; exit 1; }
secret() { [ ! -s "$secrets/$1" ] || cat "$secrets/$1"; }

# storage: the bucket as rclone's remote `off:`. Fails, naming what is missing, unless every setting is there.
storage() {
  local missing=() id key
  id=$(secret backup_s3_access_key_id)
  key=$(secret backup_s3_secret_access_key)
  [ -n "${BACKUP_S3_ENDPOINT:-}" ] || missing+=(BACKUP_S3_ENDPOINT)
  [ -n "${BACKUP_S3_BUCKET:-}" ] || missing+=(BACKUP_S3_BUCKET)
  [ -n "$id" ] || missing+=("secret backup_s3_access_key_id")
  [ -n "$key" ] || missing+=("secret backup_s3_secret_access_key")
  [ "${#missing[@]}" -eq 0 ] || die "not set: $(IFS=,; echo "${missing[*]}")"
  export RCLONE_CONFIG=/dev/null RCLONE_CONFIG_OFF_TYPE=s3 RCLONE_CONFIG_OFF_PROVIDER=Other \
    RCLONE_CONFIG_OFF_ENDPOINT="$BACKUP_S3_ENDPOINT" RCLONE_CONFIG_OFF_REGION="${BACKUP_S3_REGION:-us-east-1}" \
    RCLONE_CONFIG_OFF_ACCESS_KEY_ID="$id" RCLONE_CONFIG_OFF_SECRET_ACCESS_KEY="$key" \
    RCLONE_S3_NO_CHECK_BUCKET=true RCLONE_RETRIES=2 RCLONE_LOW_LEVEL_RETRIES=3 RCLONE_CONTIMEOUT=15s RCLONE_TIMEOUT=2m
  bucket=off:$BACKUP_S3_BUCKET
}
# The names carry the time and sort by it. A name appears in the bucket only once its upload is complete.
newest_name() { rclone lsf --files-only --include 'setpiece-*.tar.age' "$bucket" | LC_ALL=C sort | tail -n1; }
# time_of <name>: its time in seconds since 1970, 0 for no name.
time_of() {
  if [ -z "$1" ]; then echo 0; return; fi
  [[ $1 =~ ^setpiece-([0-9]{8}T[0-9]{6}Z)-[0-9]+\.tar\.age$ ]] || die "the bucket's last backup has a name this did not write: $1"
  jq -rn --arg t "${BASH_REMATCH[1]}" '$t | strptime("%Y%m%dT%H%M%SZ") | mktime'
}

# ours: sets `id` to these databases' identifier and `name` to the bucket's newest backup. Fails when that is another
# platform's: it must neither count as this one's backup nor be followed by one of this one's.
ours() {
  storage
  id=$(PGPASSWORD=$(secret backup_db_password) PGCONNECT_TIMEOUT=30 psql -XAtw -F ' ' "host=postgres user=backup replication=1" \
    -c IDENTIFY_SYSTEM | cut -d ' ' -f 1) || die "asking Postgres for its identifier"
  [[ $id =~ ^[0-9]+$ ]] || die "Postgres gave no identifier"
  name=$(newest_name) || die "listing the bucket"
  [ -z "$name" ] || [[ $name == *-"$id".tar.age ]] ||
    die "the bucket holds the backups of other databases ($name): restore one, or give this platform another bucket or folder"
}

now() {
  ours
  [ -n "${BACKUP_AGE_RECIPIENT:-}" ] || die "not set: BACKUP_AGE_RECIPIENT"
  exec 9> "$tmp.lock"
  flock -w 900 9 || die "another backup is still running"
  # Cleared first too: a killed backup leaves its unencrypted copies.
  rm -rf "$tmp"
  mkdir -m 0700 "$tmp"
  trap 'rm -rf "$tmp"' EXIT
  local time
  time=$(date -u +%Y%m%dT%H%M%SZ)
  # All databases at one moment, with the WAL to bring them there. Replication slots are not in it.
  PGPASSWORD=$(secret backup_db_password) pg_basebackup -h postgres -U backup --no-password --checkpoint=fast \
    --wal-method=stream --format=tar --gzip -D "$tmp/pg" || die "pg_basebackup"
  name=setpiece-$time-$id.tar.age
  mkdir "$tmp/secrets"
  cp -a "$secrets/." "$tmp/secrets/" || die "copying secrets/"
  # To a file first: a pipe into the upload would leave a cut-short backup in the bucket if tar or age failed.
  tar -C "$tmp" -cf - pg secrets | age -r "$BACKUP_AGE_RECIPIENT" -o "$tmp/$name" || die "encrypting (is BACKUP_AGE_RECIPIENT an age public key?)"
  rm -rf "$tmp/pg" "$tmp/secrets"
  rclone copyto "$tmp/$name" "$bucket/$name" || die "upload"
  say "PASS $name uploaded ($(stat -c %s "$tmp/$name") bytes)"
}

# nightly <due>: a backup if the newest is older than <due>. Leaves the newest one's time in $tmp.last.
nightly() {
  ours
  time_of "$name" > "$tmp.new"
  mv "$tmp.new" "$tmp.last"
  [ "$(cat "$tmp.last")" -lt "$1" ] || return 0
  now
  time_of "$name" > "$tmp.new"
  mv "$tmp.new" "$tmp.last"
}

# report <last success, 0 for none> <failed 0|1>: the gauges the "Backup failed or missing" alert reads.
report() {
  jq -cn --arg t "$(date +%s)000000000" --arg last "$1" --arg failed "$2" '
    def gauge($n; $u; $v): {name: $n, unit: $u, gauge: {dataPoints: [{timeUnixNano: $t, asInt: $v}]}};
    {resourceMetrics: [{resource: {attributes: [{key: "service.name", value: {stringValue: "backup"}}]},
      scopeMetrics: [{metrics: ([gauge("setpiece.backup.failed"; ""; $failed)]
        + if $last == "0" then [] else [gauge("setpiece.backup.last_success"; "s"; $last)] end)}]}]}' |
    curl -fsS --max-time 10 -o /dev/null -H 'Content-Type: application/json' --data-binary @- "$metrics" ||
    say "the Collector did not take the metrics"
}

loop() {
  if [ -z "${BACKUP_S3_ENDPOINT:-}${BACKUP_S3_BUCKET:-}${BACKUP_AGE_RECIPIENT:-}" ]; then
    say "not set up, so NO BACKUPS ARE MADE (docs/runbooks/backup-restore.md)"
    exec sleep infinity
  fi
  rm -rf "$tmp" "$tmp.last"
  local last=0 failed=0 next_try=0 job='' t due
  while :; do
    t=$(date +%s)
    due=$(((t - 7200) / 86400 * 86400 + 7200)) # the last 02:00 UTC
    if [ -z "$job" ] && [ "$last" -lt "$due" ] && [ "$t" -ge "$next_try" ]; then
      timeout -k 30 2h "$0" nightly "$due" & # timeout stops everything the attempt started
      job=$!
    fi
    sleep "$poll_s"
    if [ -n "$job" ] && [ -z "$(jobs -pr)" ]; then
      if wait "$job"; then
        failed=0
      else
        failed=1
        next_try=$(($(date +%s) + 1800))
        say "failed; next try in 30 minutes"
      fi
      job=''
    fi
    [ ! -s "$tmp.last" ] || last=$(cat "$tmp.last")
    report "$last" "$failed"
  done
}

restore() {
  local from=$1 key name version uid
  work=/pgvol/.restore
  umask 077
  IFS= read -r key || [ -n "$key" ] || die "no private key on stdin"
  rm -rf "$work"
  mkdir "$work"
  trap 'rm -rf "$work"' EXIT
  if [[ $from == /* ]]; then
    ln -s "$from" "$work/backup"
  else
    storage
    name=$from
    [ "$name" != latest ] || name=$(newest_name)
    [ -n "$name" ] || die "no backup in the bucket"
    say "fetching $name"
    rclone copyto "$bucket/$name" "$work/backup" || die "download"
    [ -s "$work/backup" ] || die "no backup $name in the bucket"
  fi
  # Everything is decrypted, unpacked and checked before anything is replaced.
  printf '%s\n' "$key" | age -d -i - -o "$work/backup.tar" "$work/backup" || die "decrypting; nothing was changed"
  rm "$work/backup"
  tar -C "$work" -xf "$work/backup.tar" || die "unpacking; nothing was changed"
  rm "$work/backup.tar"
  mkdir "$work/data"
  tar -C "$work/data" -xzf "$work/pg/base.tar.gz" || die "unpacking the databases; nothing was changed"
  tar -C "$work/data/pg_wal" -xzf "$work/pg/pg_wal.tar.gz" || die "unpacking the WAL; nothing was changed"
  # -n: pg_waldump is not in the client package; Postgres reads the WAL itself when it starts.
  pg_verifybackup -n -m "$work/pg/backup_manifest" "$work/data" || die "the databases do not match their manifest; nothing was changed"
  [ -s "$work/secrets/postgres_password" ] || die "no secrets in the backup; nothing was changed"

  # The Postgres image keeps its data in <major version>/docker on the volume.
  version=$(cat "$work/data/PG_VERSION")
  uid=$(stat -c %u:%g "$work/data/PG_VERSION")
  find /pgvol -mindepth 1 -maxdepth 1 ! -path "$work" -exec rm -rf {} +
  install -d -m 0755 -o "${uid%:*}" -g "${uid#*:}" "/pgvol/$version"
  chown "$uid" "$work/data"
  mv "$work/data" "/pgvol/$version/docker"
  # Kafka's records, consumer offsets and Connect's offsets belong to the old databases: with none, each connector
  # takes a new slot and publishes its whole outbox.
  find /kafka -mindepth 1 -delete
  # Grafana keeps the admin password it first started with. Without its database it takes the backup's; the dashboards
  # and alerts come from files.
  cmp -s "$work/secrets/grafana_admin_password" "$secrets/grafana_admin_password" || rm -f /lgtm/grafana/data/grafana.db*
  # The old files go last: the bucket's key is one of them, and a restore cut short here has to run again.
  cp -a "$work/secrets/." "$secrets/"
  find "$secrets" -mindepth 1 -maxdepth 1 | while IFS= read -r f; do
    [ -e "$work/secrets/${f##*/}" ] || rm -rf "$f"
  done
  say "PASS restored; redeploy to start the platform on it"
}

case "${1:-loop}" in
  loop) loop ;;
  now) now ;;
  nightly) nightly "$2" ;;
  restore) [ $# -eq 2 ] || die "usage: backup.sh restore <latest | name | /path>"; restore "$2" ;;
  *) die "usage: backup.sh [now | restore <latest | name | /path>]" ;;
esac
