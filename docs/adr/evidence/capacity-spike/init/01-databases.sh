#!/bin/sh
# Spike only: one Postgres server, a database per service, one replication role for Debezium.
# Eight service databases, to measure Kafka Connect with eight connectors.
set -eu
psql -v ON_ERROR_STOP=1 -U postgres <<SQL
CREATE ROLE debezium LOGIN REPLICATION PASSWORD 'spike-debezium';
CREATE ROLE keycloak LOGIN PASSWORD 'spike-keycloak';
CREATE ROLE openfga LOGIN PASSWORD 'spike-openfga';
CREATE DATABASE keycloak OWNER keycloak;
CREATE DATABASE openfga OWNER openfga;
-- A product's database admits its own role and no other, the replication role included.
REVOKE CONNECT ON DATABASE keycloak FROM PUBLIC;
REVOKE CONNECT ON DATABASE openfga FROM PUBLIC;
SQL
for n in 1 2 3 4 5 6 7 8; do
  svc="svc_${n}"
  psql -v ON_ERROR_STOP=1 -U postgres <<SQL
CREATE ROLE ${svc}_owner LOGIN PASSWORD 'spike-owner';
CREATE ROLE ${svc}_app LOGIN PASSWORD 'spike-app';
CREATE DATABASE ${svc} OWNER ${svc}_owner;
REVOKE CONNECT ON DATABASE ${svc} FROM PUBLIC;
GRANT CONNECT ON DATABASE ${svc} TO ${svc}_app, debezium;
SQL
  # Everything below runs as the service's owner role, not as the superuser.
  psql -v ON_ERROR_STOP=1 -U postgres -d "${svc}" <<SQL
SET ROLE ${svc}_owner;
CREATE TABLE outbox (
  seq bigint GENERATED ALWAYS AS IDENTITY,
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aggregatetype text NOT NULL,
  aggregateid text NOT NULL,
  type text NOT NULL,
  payload jsonb NOT NULL,
  tenant text NOT NULL,
  actor text NOT NULL,
  aggregate_version bigint,
  correlation_id text NOT NULL,
  causation_id text,
  traceparent text,
  dataschema text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
-- A tenant-owned table the replication role has no grant on, to test what it can still read.
CREATE TABLE secret_notes (tenant text NOT NULL, id int NOT NULL, body text NOT NULL, PRIMARY KEY (tenant, id));
CREATE TABLE heartbeat (id int PRIMARY KEY, at timestamptz NOT NULL);
INSERT INTO heartbeat VALUES (1, now());

-- Row-level security on the outbox, forced even for the owner.
ALTER TABLE outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox FORCE ROW LEVEL SECURITY;
CREATE POLICY outbox_write ON outbox FOR INSERT TO ${svc}_app
  WITH CHECK (tenant = current_setting('app.tenant', true));
-- Without this policy a re-read of the outbox by Debezium returns no rows.
CREATE POLICY outbox_publish ON outbox FOR SELECT TO debezium USING (true);
ALTER TABLE secret_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE secret_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY notes_tenant ON secret_notes TO ${svc}_app
  USING (tenant = current_setting('app.tenant', true))
  WITH CHECK (tenant = current_setting('app.tenant', true));

GRANT INSERT ON outbox TO ${svc}_app;
GRANT SELECT, INSERT ON secret_notes TO ${svc}_app;
GRANT SELECT ON outbox TO debezium;
GRANT SELECT, UPDATE ON heartbeat TO debezium;
CREATE PUBLICATION ${svc}_outbox FOR TABLE outbox, heartbeat;
SQL
done
