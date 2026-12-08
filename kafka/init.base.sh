#!/usr/bin/env bash
# One-shot kafka-init: users, topics and the ACL set of design-checkpoint §4.10. Idempotent.
set -Eeuo pipefail
bin=/opt/kafka/bin
umask 077
cat > /tmp/admin.properties <<PROPS
security.protocol=SASL_PLAINTEXT
sasl.mechanism=SCRAM-SHA-512
sasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="admin" password="$(cat /run/secrets/kafka_admin)";
PROPS
k=(--bootstrap-server kafka:9092 --command-config /tmp/admin.properties)

for u in svc-collector svc-spike; do
  "$bin/kafka-configs.sh" "${k[@]}" --alter --entity-type users --entity-name "$u" \
    --add-config "SCRAM-SHA-512=[password=$(cat "/run/secrets/kafka_${u//-/_}")]"
done

"$bin/kafka-topics.sh" "${k[@]}" --create --if-not-exists --topic ev.spike.example --partitions 3 --replication-factor 1
for t in connect-configs connect-offsets connect-status; do
  "$bin/kafka-topics.sh" "${k[@]}" --create --if-not-exists --topic "$t" --partitions 1 --replication-factor 1 \
    --config cleanup.policy=compact
done

acl() { "$bin/kafka-acls.sh" "${k[@]}" --add "$@" > /dev/null; }
for t in connect-configs connect-offsets connect-status; do
  acl --allow-principal User:connect --operation Read --operation Write --operation Describe --operation DescribeConfigs --topic "$t"
done
acl --allow-principal User:connect --operation Read --group connect-cluster
for p in ev. audit. cmd.; do
  acl --allow-principal User:connect-producer --operation Write --operation Describe --topic "$p" --resource-pattern-type prefixed
done
acl --allow-principal User:svc-collector --operation Describe --operation Read --group '*'
acl --allow-principal User:svc-collector --operation Describe --topic '*'
acl --allow-principal User:svc-spike --operation Read --operation Describe --topic ev.spike.example
acl --allow-principal User:svc-spike --operation Read --group svc-spike --resource-pattern-type prefixed
# The generated part (plan 04-12): each service's topics, user and ACLs. compose.services.yaml mounts it here.
if [ -f /kafka/init.sh ]; then
  ADMIN_CONFIG=/tmp/admin.properties KAFKA_BIN=$bin bash /kafka/init.sh
fi
echo "kafka-init: done"
