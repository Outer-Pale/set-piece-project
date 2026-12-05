-- Test-only: one row per record the subscription handled while testing.faults is on (CONTEXT D-29), so the chain test
-- can count effects per ce_id. Nothing writes to it in normal running. Once released it is never edited.
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table testing_effects (
  tenant_id text not null,
  seq bigint generated always as identity,
  ce_id text not null,
  ce_type text not null,
  handled_at timestamptz not null default now(),
  primary key (tenant_id, seq)
);
alter table testing_effects enable row level security;
create policy tenant_isolation on testing_effects
  using (tenant_id = current_setting('chassis.tenant_id'))
  with check (tenant_id = current_setting('chassis.tenant_id'));
