-- Test-only outbox fixture for K-3 (spec section 2a). Idempotent; run as the superuser.
-- The table DDL is design-checkpoint §4.2 with <db> = spike.
\set ON_ERROR_STOP on
\set owner_pw `cat /run/secrets/spike_owner`
\set cdc_pw `cat /run/secrets/spike_cdc`

select 'create role spike_owner login' where not exists (select 1 from pg_roles where rolname = 'spike_owner') \gexec
select 'create role spike_cdc login replication' where not exists (select 1 from pg_roles where rolname = 'spike_cdc') \gexec
alter role spike_owner password :'owner_pw';
alter role spike_cdc password :'cdc_pw';
select 'create database spike owner spike_owner' where not exists (select 1 from pg_database where datname = 'spike') \gexec
revoke connect on database spike from public;
grant connect on database spike to spike_cdc, spike_owner;

\c spike
set role spike_owner;
create table if not exists chassis_outbox (
  seq            bigint generated always as identity primary key,
  id             uuid   not null unique,
  kind           text   not null check (kind in ('event','command','audit')),
  topic          text   not null,
  aggregatetype  text,
  aggregateid    text   not null,
  type           text   not null,
  payload        jsonb  not null,
  ce_subject     text   not null,
  ce_time        timestamptz not null default now(),
  ce_dataschema  text   not null,
  ce_tenantid    text   not null,
  ce_aggregateversion bigint,
  ce_correlationid text,
  ce_causationid text,
  ce_traceparent text,
  ce_authtype    text   not null,
  ce_authid      text   not null,
  ce_authclaims  text,
  ce_specversion text   not null default '1.0'
);
create unique index if not exists chassis_outbox_version on chassis_outbox
  (ce_tenantid, aggregatetype, aggregateid, ce_aggregateversion) where kind = 'event';
create table if not exists chassis_heartbeat (id int primary key, at timestamptz not null);
select 'create publication chassis_outbox_pub for table chassis_outbox, chassis_heartbeat with (publish = ''insert, update'')'
 where not exists (select 1 from pg_publication where pubname = 'chassis_outbox_pub') \gexec
do $$ begin
  execute format('grant select on chassis_outbox, chassis_heartbeat to %I', current_database() || '_cdc');
  execute format('grant insert, update on chassis_heartbeat to %I', current_database() || '_cdc');
end $$;
-- K-3 forgery fixture, not in §4.2: the test connector maps this column to a ce_source header, so a
-- row can try to set the sender. The connector must drop it and stamp its own.
alter table chassis_outbox add column if not exists ce_forged text;
