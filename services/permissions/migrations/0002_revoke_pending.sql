set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- True from when a revoke is stored until OpenFGA has applied it (plan 2.6). Until then the subject still has access, so
-- the grant listing keeps showing them. Rows from before this migration count as applied.
alter table relationship_version add column revoke_pending boolean not null default false;
