#!/usr/bin/env bash
# One-shot spike-kafka-init (test overlay only): the heartbeat topic and its ACL (§4.2 erratum),
# and ev.other.example for K-3b.
set -Eeuo pipefail
bin=/opt/kafka/bin
umask 077
cat > /tmp/admin.properties <<PROPS
security.protocol=SASL_PLAINTEXT
sasl.mechanism=SCRAM-SHA-512
sasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="admin" password="$(cat /run/secrets/kafka_admin)";
PROPS
k=(--bootstrap-server kafka:9092 --command-config /tmp/admin.properties)
"$bin/kafka-topics.sh" "${k[@]}" --create --if-not-exists --topic __debezium-heartbeat.cdc.spike --partitions 1 --replication-factor 1
"$bin/kafka-topics.sh" "${k[@]}" --create --if-not-exists --topic ev.other.example --partitions 3 --replication-factor 1
"$bin/kafka-acls.sh" "${k[@]}" --add --allow-principal User:connect-producer --operation Write --operation Describe \
  --topic __debezium-heartbeat.cdc.spike > /dev/null
echo "spike-kafka-init: done"
