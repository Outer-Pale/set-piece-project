-- Whether the organisation's first admin has been made (plan 3.2). It stays true, so a restart never makes that person an
-- admin again once they were removed.
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table organisations add column first_admin_made boolean not null default false;
