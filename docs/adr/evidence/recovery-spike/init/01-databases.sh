#!/bin/sh
# Recovery spike: two service databases, and host-based rules that keep the superuser and the
# replication role off the platform network.
set -eu
psql -v ON_ERROR_STOP=1 -U postgres <<SQL
CREATE ROLE debezium LOGIN REPLICATION PASSWORD 'spike-debezium';
SQL
for svc in svc_1 svc_2; do
  psql -v ON_ERROR_STOP=1 -U postgres <<SQL
CREATE ROLE ${svc}_owner LOGIN PASSWORD 'spike-owner';
CREATE ROLE ${svc}_app LOGIN PASSWORD 'spike-app';
CREATE DATABASE ${svc} OWNER ${svc}_owner;
REVOKE CONNECT ON DATABASE ${svc} FROM PUBLIC;
GRANT CONNECT ON DATABASE ${svc} TO ${svc}_app, debezium;
SQL
  psql -v ON_ERROR_STOP=1 -U postgres -d "${svc}" <<SQL
SET ROLE ${svc}_owner;
CREATE TABLE outbox (
  seq bigint GENERATED ALWAYS AS IDENTITY,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aggregatetype text NOT NULL, aggregateid text NOT NULL, type text NOT NULL, payload jsonb NOT NULL
);
CREATE TABLE heartbeat (id int PRIMARY KEY, at timestamptz NOT NULL);
INSERT INTO heartbeat VALUES (1, now());
CREATE TABLE scratch (id bigserial PRIMARY KEY, pad text);
GRANT INSERT ON outbox TO ${svc}_app;
GRANT SELECT ON outbox TO debezium;
GRANT SELECT, UPDATE ON heartbeat TO debezium;
CREATE PUBLICATION ${svc}_outbox FOR TABLE outbox, heartbeat;
SQL
done
# Host-based access: the superuser and the replication role only from the admin network.
cat > "$PGDATA/pg_hba.conf" <<HBA
local   all          all                          trust
host    all          postgres      172.30.9.0/24  scram-sha-256
host    all          debezium      172.30.9.0/24  scram-sha-256
host    replication  debezium      172.30.9.0/24  scram-sha-256
host    all          postgres      0.0.0.0/0      reject
host    all          debezium      0.0.0.0/0      reject
host    replication  all           0.0.0.0/0      reject
host    all          all           0.0.0.0/0      scram-sha-256
HBA
