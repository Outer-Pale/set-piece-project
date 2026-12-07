#!/usr/bin/env bash
# Stand-in for Phase 1's kafka/start.sh (design-checkpoint 4.10 "Kafka"): renders server.properties, formats with the
# SCRAM users admin, connect and connect-producer, and starts the broker. Passwords are read from /run/secrets at run time.
set -euo pipefail
s=/run/secrets
props=/tmp/server.properties

cat > "$props" <<PROPS
process.roles=broker,controller
node.id=1
controller.quorum.voters=1@127.0.0.1:9093
listeners=SASL_PLAINTEXT://:9092,CONTROLLER://127.0.0.1:9093
advertised.listeners=SASL_PLAINTEXT://kafka:9092
controller.listener.names=CONTROLLER
inter.broker.listener.name=SASL_PLAINTEXT
listener.security.protocol.map=SASL_PLAINTEXT:SASL_PLAINTEXT,CONTROLLER:PLAINTEXT
sasl.enabled.mechanisms=SCRAM-SHA-512
sasl.mechanism.inter.broker.protocol=SCRAM-SHA-512
listener.name.sasl_plaintext.scram-sha-512.sasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username="admin" password="$(cat "$s/kafka_admin")";
authorizer.class.name=org.apache.kafka.metadata.authorizer.StandardAuthorizer
super.users=User:admin;User:ANONYMOUS
offsets.topic.replication.factor=1
transaction.state.log.replication.factor=1
transaction.state.log.min.isr=1
auto.create.topics.enable=false
group.initial.rebalance.delay.ms=0
log.dirs=/tmp/kafka-logs
PROPS

/opt/kafka/bin/kafka-storage.sh format --ignore-formatted -t "$(/opt/kafka/bin/kafka-storage.sh random-uuid)" -c "$props" \
  --add-scram "SCRAM-SHA-512=[name=admin,password=$(cat "$s/kafka_admin")]" \
  --add-scram "SCRAM-SHA-512=[name=connect,password=$(cat "$s/connect")]" \
  --add-scram "SCRAM-SHA-512=[name=connect-producer,password=$(cat "$s/connect_producer")]"

# The heap is for the broker only; CLIs exec'd in this container keep kafka-run-class's own default.
KAFKA_HEAP_OPTS="-Xms512m -Xmx512m" exec /opt/kafka/bin/kafka-server-start.sh "$props"
