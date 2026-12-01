-- The service's first migration. Once released it is never edited: add 0002_<name>.sql instead.
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- The version store (CONTEXT D-21; design-checkpoint 4.5b step 2, R-16): the last version and operation applied to
-- each relationship. Written only by the version-guarded upsert
--   insert ... on conflict (tenant_id, object, relation, subject)
--   do update set version = excluded.version, op = excluded.op where relationship_version.version < excluded.version
-- so an older grant or revoke never overwrites a newer one. tenant_id leads the key, as every tenant-owned table's
-- does, with row-level security and the tenant policy (M0021).
create table relationship_version (
  tenant_id text not null,
  object text not null,
  relation text not null,
  subject text not null,
  version bigint not null,
  op text not null check (op in ('grant', 'revoke')),
  primary key (tenant_id, object, relation, subject)
);
alter table relationship_version enable row level security;
alter table relationship_version force row level security;
create policy tenant_isolation on relationship_version
  using (tenant_id = current_setting('chassis.tenant_id'))
  with check (tenant_id = current_setting('chassis.tenant_id'));

-- The relationship aggregate: it exists so trx.change numbers ev.permissions.relationship. One row per relationship,
-- id = UUID v5 of (object, relation, subject), touched only when the upsert above changed a row.
create table relationships (
  tenant_id text not null,
  id uuid not null,
  version bigint not null default 1,
  object text not null,
  relation text not null,
  subject text not null,
  primary key (tenant_id, id)
);
alter table relationships enable row level security;
alter table relationships force row level security;
create policy tenant_isolation on relationships
  using (tenant_id = current_setting('chassis.tenant_id'))
  with check (tenant_id = current_setting('chassis.tenant_id'));
