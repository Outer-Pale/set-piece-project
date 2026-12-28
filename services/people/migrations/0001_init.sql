-- The service's first migration. Once released it is never edited: add 0002_<name>.sql instead.
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- What people keeps about each organisation, one row per tenant. Its id is the tenant's own id, so an event or a grant
-- about the row is about `tenant:<id>` (docs/designs/org-admin.md). Names and members stay in Keycloak.
create table organisations (
  tenant_id text not null,
  id text not null,
  version bigint not null default 1,
  primary key (tenant_id, id),
  constraint organisations_id_is_tenant check (id = tenant_id)
);
alter table organisations enable row level security;
create policy tenant_isolation on organisations
  using (tenant_id = current_setting('chassis.tenant_id'))
  with check (tenant_id = current_setting('chassis.tenant_id'));
