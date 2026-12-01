#!/usr/bin/env bash
# The base part of kafka-init: the ACLs of design-checkpoint 4.10 that do not depend on any service. The SCRAM users
# admin, connect and connect-producer are made when the broker is formatted (kafka-start.sh). Nothing here grants more
# than 4.10 states; the per-service topics, users and ACLs come only from the generated kafka/init.sh.
set -euo pipefail
: "${BOOTSTRAP:=kafka:9092}"
: "${ADMIN_CONFIG:=/etc/kafka/admin.properties}"
: "${KAFKA_BIN:=/opt/kafka/bin}"

acl() {
  "$KAFKA_BIN/kafka-acls.sh" --bootstrap-server "$BOOTSTRAP" --command-config "$ADMIN_CONFIG" --add "$@"
}

# connect: its internal topics and its group.
acl --allow-principal User:connect --operation All --topic connect- --resource-pattern-type prefixed
acl --allow-principal User:connect --operation All --group connect-cluster

# connect-producer: write on the prefixes ev., audit. and cmd. (the heartbeat topic comes from the generated script).
for prefix in ev. audit. cmd.; do
  acl --allow-principal User:connect-producer --operation Write --topic "$prefix" --resource-pattern-type prefixed
done
