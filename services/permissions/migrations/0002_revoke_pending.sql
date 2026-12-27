set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- True from when a revoke that takes access away is stored until OpenFGA has applied it (plan 2.6). Until then the subject
-- still has access, so the grant listing keeps showing them. Rows from before this migration count as applied, and so does
-- a revoke that an older image stores after a rollback.
alter table relationship_version add column revoke_pending boolean not null default false;
