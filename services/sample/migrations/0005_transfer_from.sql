-- Plan 3.11 (docs/designs/org-admin.md, "Transferring an item"): the owner an unfinished transfer is taking the example from.
-- A transfer sets it before it asks permissions to take the ownership away, and clears it with the change that names the new
-- owner, so an example whose transfer stopped in between is still listed under its old owner. Once released it is never edited.
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table examples add column transfer_from uuid;
