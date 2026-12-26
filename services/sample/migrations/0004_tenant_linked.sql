-- Plan 2.5 (docs/designs/org-admin.md): whether the example has been linked to its organisation in OpenFGA. The default says
-- no, so examples made before this migration, or by an older release after it, are linked at the next start-up
-- (src/link-tenants.ts). Once released it is never edited.
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table examples add column tenant_linked boolean not null default false;
