#!/usr/bin/env bash
# Reads the worker's SASL passwords from /run/secrets at run time (so they are not in the container's environment as
# configured), then starts Debezium Connect. connect signs the worker, consumer and admin clients; connect-producer
# signs the producers (design-checkpoint 4.10 "Kafka Connect").
set -euo pipefail
jaas() {
  printf 'org.apache.kafka.common.security.scram.ScramLoginModule required username="%s" password="%s";' "$1" "$(cat "/run/secrets/$2")"
}
CONNECT_SASL_JAAS_CONFIG=$(jaas connect connect)
export CONNECT_SASL_JAAS_CONFIG
export CONNECT_CONSUMER_SASL_JAAS_CONFIG=$CONNECT_SASL_JAAS_CONFIG
export CONNECT_ADMIN_SASL_JAAS_CONFIG=$CONNECT_SASL_JAAS_CONFIG
CONNECT_PRODUCER_SASL_JAAS_CONFIG=$(jaas connect-producer connect_producer)
export CONNECT_PRODUCER_SASL_JAAS_CONFIG
exec /docker-entrypoint.sh start
