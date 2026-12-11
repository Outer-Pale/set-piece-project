-- Plan 07-10 (OUT-355): an additive migration that the release after v1.0.0-rc.3 carries, so deploying rc.3 again after
-- it proves the older migrate container accepts a database that is ahead and sample stays ready (E09 REQ-16, Q-7).
-- Nothing reads or writes the table. Once released it is never edited.
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table rollback_probe (
  tenant_id text not null,
  seq bigint generated always as identity,
  primary key (tenant_id, seq)
);
alter table rollback_probe enable row level security;
create policy tenant_isolation on rollback_probe
  using (tenant_id = current_setting('chassis.tenant_id'))
  with check (tenant_id = current_setting('chassis.tenant_id'));
