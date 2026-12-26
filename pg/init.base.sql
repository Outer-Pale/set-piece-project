-- Base Postgres init (spec C-2). Runs on every scripts/up; every statement is idempotent.
-- Passwords are read from the mounted secret files, never from a command line.
\set ON_ERROR_STOP on
\set keycloak_pw `cat /run/secrets/keycloak_db_password`
\set openfga_pw `cat /run/secrets/openfga_db_password`
\set monitor_pw `cat /run/secrets/monitor_db_password`
\set backup_pw `cat /run/secrets/backup_db_password`

select format('create role %I login', r) from unnest(array['keycloak', 'openfga', 'monitor', 'backup']) as r
 where not exists (select 1 from pg_roles where rolname = r) \gexec

alter role keycloak password :'keycloak_pw';
alter role openfga password :'openfga_pw';
alter role monitor password :'monitor_pw';
alter role backup replication password :'backup_pw';

select format('create database %I owner %I', d, d) from unnest(array['keycloak', 'openfga']) as d
 where not exists (select 1 from pg_database where datname = d) \gexec

grant pg_monitor to monitor;

revoke connect on database postgres, keycloak, openfga from public;
grant connect on database keycloak to keycloak;
grant connect on database openfga to openfga;
grant connect on database postgres to monitor;
