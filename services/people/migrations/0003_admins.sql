-- Who the organisation's admins are, by person id (plan 3.5). `permissions` applies the role, a moment later at times, so
-- counting there could miss a change that is still on its way. Here a change and the count are one row, so the last admin
-- can't be removed. No deployed database has an admin made before this column (compose.coolify.yaml leaves people-migrate
-- out until plan 3.13), so nothing is filled in.
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table organisations add column admins text[] not null default '{}';
-- Those of them whose removal has started. Its revoke can take effect although the change then fails, so they no longer
-- count as an admin who is left until the removal ends or they are made one again.
alter table organisations add column admins_leaving text[] not null default '{}';
