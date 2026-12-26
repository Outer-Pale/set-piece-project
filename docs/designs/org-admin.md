# How org admin is stored, and who may set it

Plan 2.1, 26 Dec 2026. This settles what the 25 December note on ADR 0022 left open. The model is tested but not deployed: `docs/designs/org-admin/`, run by the `fga` workflow.

## The answer

| Question | Answer |
|---|---|
| Where is the role stored? | One OpenFGA tuple per admin, on the organisation: `tenant:<tenant id>` `admin` `user:<person id>` |
| Who may set it? | The `people` service only, by asking `permissions`, which stays the only writer to OpenFGA |
| How does it reach an item? | Each item is linked to its organisation, and `can_transfer` is `admin from tenant` |
| Can an admin open an item? | No. `can_read` does not mention admins, so an admin opens only what is shared with them |
| Must the chassis change? | **Yes, before 3.1. Not for 2.5 or anything else in release 2** |

The model gains two lines: `define admin: [user]` on `tenant` in `fga/base.fga`, and `define can_transfer: admin from tenant` on `sample_example`. Every later item type adds the second line.

## What 2.5 writes

On each example, one more relationship:

- object `sample_example:<example id>`, relation `tenant`, user `tenant:<tenant id>`.

The relation and the type are already in the deployed model and in `services/sample/src/authz.ts`, so 2.5 needs no model change and no chassis change. A scratch run against chassis 0.12.1 confirmed both cases below: each sent the relationship as the direct call and as the outbox command.

- **New examples:** a second grant beside the owner grant in `createExample`: `trx.grant(created, { relation: "tenant", user: "tenant:" + tenant })`. The tenant comes from the verified caller, never from the request body.
- **Existing examples:** per example, `trx.change`, publish `sample.example.changed.v1`, then the same `trx.grant`, as the service itself (the system context that chassis-db's `migrateData` uses). `migrateData` can't be used as it is, because it has no step for a grant.
  - It moves each example up one version, so someone editing at that moment gets the usual conflict message once.
  - `sample` can't ask OpenFGA whether a link exists, because the chassis only makes checks for a person. It needs its own mark, such as a column, so that a second run changes nothing.
- **An example with no link** can't be transferred by anyone. Nothing else about it changes.

## What the chassis must change (for 3.1 and 3.2)

`Outer-Pale/chassis` is not in this project, so this needs Harry to add it before release 3. Both changes are in `chassis-authz`:

1. **Let a service name the type of an aggregate.** `trx.grant` and `authz.revoke` always write to `<service>_<aggregate>`, so `people` could write only to types such as `people_organisation`, never to `tenant`.
2. **Accept a declared relation that the base module defines.** Start-up compares the declared relations with the service's own module alone. A `people` service that declares `tenant#admin` stops with "declared but the model does not define it".

`admin` has to be in the base module: an item module is also composed with the base on its own, and `admin from tenant` does not compose there unless the base defines `admin`.

Alongside it, in this repository:

- `platform/index.json` gives `tenant` to `people`. The generator gives the base types to no service today, so `permissions` would refuse the grant with 403.
- `permissions` refuses a write to `tenant:<id>` when the id is not the calling token's tenant. Today it checks the type and not the id.
- The copies of `base.fga` used in tests change with it: `services/sample/test/authz/base.fga` here, and the service template's.

## Why not avoid the chassis change

- **Store the role on a type `people` owns, and link items to that.** This needs no chassis change, but every item's model would then name a type from another service. It would no longer compose with the base alone, and each item would be linked to something other than `tenant`, against chassis ADR 0008 (Z-3, M-1).
- **Store it on a type `people` owns, and join that to `tenant` with one fixed tuple per organisation.** `permissions` would have to write that tuple itself at start-up, and admins would silently stop working if it were missing. If the chassis can't be changed in time, this is the fallback: the links that 2.5 writes stay the same.
- **Have `people` build the grant command by hand.** It avoids the chassis checks instead of meeting them.

## For release 3

- **An admin could transfer an item to themselves and then open it.** The model can't prevent that. 3.11 has to choose: refuse the admin as the new owner, or allow it and rely on the audit record. Harry's ruling that an admin can't open other people's items points to refusing.
- **The last admin (3.5).** A revoke is sent before the database change and stands even if that change then fails. Two admins removing each other at the same moment could therefore both succeed. `people` must hold a lock, or claim the change in its own database, before it sends the revoke.
- **Checks in `people`** use a relation of its own, such as `can_manage_people: admin` in an `extend type tenant` block, not `admin` directly.
