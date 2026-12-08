#!/usr/bin/env bash
# Kafka entrypoint: render the config from secret files at run time, format once, start.
# No password is in the environment or the command line (spec D-1, B-6).
set -Eeuo pipefail
bin=/opt/kafka/bin
admin_pw=$(cat /run/secrets/kafka_admin)
connect_pw=$(cat /run/secrets/kafka_connect)
producer_pw=$(cat /run/secrets/kafka_connect_producer)

umask 077
sed "s|@KAFKA_ADMIN_PASSWORD@|$admin_pw|" /kafka-setpiece/server.properties.tpl > /tmp/server.properties
cat > /tmp/admin.properties <<PROPS
security.protocol=SASL_PLAINTEXT
sasl.mechanism=SCRAM-SHA-512
sasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="admin" password="$admin_pw";
PROPS

idf=/var/lib/kafka/data/cluster.id
[ -s "$idf" ] || "$bin/kafka-storage.sh" random-uuid > "$idf"
"$bin/kafka-storage.sh" format --ignore-formatted -t "$(cat "$idf")" -c /tmp/server.properties \
  --add-scram "SCRAM-SHA-512=[name=admin,password=$admin_pw]" \
  --add-scram "SCRAM-SHA-512=[name=connect,password=$connect_pw]" \
  --add-scram "SCRAM-SHA-512=[name=connect-producer,password=$producer_pw]"

exec "$bin/kafka-server-start.sh" /tmp/server.properties
