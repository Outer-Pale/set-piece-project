#!/usr/bin/env bash
# Writes the stand-in's secrets into platform/chain/ci/.secrets (git-ignored; T-04-76) before any container starts.
# Passwords are alphanumeric with no trailing newline, as scripts/secrets-init will write them (design-checkpoint 4.10).
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
s="$root/platform/chain/ci/.secrets"
mkdir -p "$s"

for name in postgres_password kafka_admin connect connect_producer openfga-key; do
  [ -e "$s/$name" ] || { printf '%s' "$(openssl rand -hex 16)" > "$s/$name"; chmod 444 "$s/$name"; }
done

# OpenFGA reads its preshared key from this env file (plan 05-23); the file is git-ignored, so no key is committed.
printf 'OPENFGA_AUTHN_PRESHARED_KEYS=%s\n' "$(cat "$s/openfga-key")" > "$s/openfga.env"
chmod 444 "$s/openfga.env"
# Plan 05-29: OpenFGA's Postgres datastore (the stand-in's `postgres` database, as the superuser; test only).
printf 'OPENFGA_DATASTORE_URI=postgres://postgres:%s@postgres:5432/postgres?sslmode=disable\n' "$(cat "$s/postgres_password")" > "$s/openfga-datastore.env"
chmod 444 "$s/openfga-datastore.env"

node "$root/scripts/db-secrets.mjs" --secrets "$s" --root "$root" >/dev/null
node "$root/scripts/kafka-secrets.mjs" --secrets "$s" --root "$root" >/dev/null
# Plan 05-28: the client secret of each calling service (sample), for edge-auth's service tokens in the authz job.
node "$root/scripts/service-secrets.mjs" --secrets "$s" --root "$root" >/dev/null

# The admin client config that kafka-init and kafka-init-base read (/etc/kafka/admin.properties).
printf 'security.protocol=SASL_PLAINTEXT\nsasl.mechanism=SCRAM-SHA-512\nsasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="admin" password="%s";\n' \
  "$(cat "$s/kafka_admin")" > "$s/admin.properties"
chmod 444 "$s/admin.properties"
echo "secrets written to platform/chain/ci/.secrets"
