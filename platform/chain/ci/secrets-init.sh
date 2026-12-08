#!/usr/bin/env bash
# Writes the stand-in's secrets into platform/chain/ci/.secrets (git-ignored; T-04-76) before any container starts.
# Passwords are alphanumeric with no trailing newline, as scripts/secrets-init will write them (design-checkpoint 4.10).
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
s="$root/platform/chain/ci/.secrets"
mkdir -p "$s"

for name in postgres_password kafka_admin connect connect_producer; do
  [ -e "$s/$name" ] || { printf '%s' "$(openssl rand -hex 16)" > "$s/$name"; chmod 444 "$s/$name"; }
done

node "$root/scripts/db-secrets.mjs" --secrets "$s" --root "$root" >/dev/null
node "$root/scripts/kafka-secrets.mjs" --secrets "$s" --root "$root" >/dev/null

# The admin client config that kafka-init and kafka-init-base read (/etc/kafka/admin.properties).
printf 'security.protocol=SASL_PLAINTEXT\nsasl.mechanism=SCRAM-SHA-512\nsasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="admin" password="%s";\n' \
  "$(cat "$s/kafka_admin")" > "$s/admin.properties"
chmod 444 "$s/admin.properties"
echo "secrets written to platform/chain/ci/.secrets"
