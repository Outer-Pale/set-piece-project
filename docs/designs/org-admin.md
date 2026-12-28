# How org admin is stored, and who may set it

Plan 2.1, 26 Dec 2026. This settles what the 25 December note on ADR 0022 left open. Everything here is in the real model since plan 3.11 (`services/sample/src/authz/model.fga`, `services/people/src/authz/model.fga`), and the `fga` workflow tests it.

## The answer

| Question | Answer |
|---|---|
| Where is the role stored? | One OpenFGA tuple per admin, on the organisation: `tenant:<tenant id>` `admin` `user:<person id>` |
| Who may set it? | The `people` service only, by asking `permissions`, which stays the only writer to OpenFGA |
| How does it reach an item? | Each item is linked to its organisation, and `can_transfer` is `admin from tenant` |
| Can an admin open an item? | No. `can_read` does not mention admins, so an admin opens only what is shared with them |
| Must the chassis change? | **Yes, before 3.1. Not for 2.5 or anything else in release 2** |

The model gains two lines: `define admin: [user]` on `tenant` in `fga/base.fga`, and `define can_transfer: admin from tenant` on `sample_example`. Every later item type adds the second line. `can_transfer` is also declared in `services/sample/src/authz.ts`, as sensitive, so an admin who has just been removed is refused at once.

## What 2.5 writes

On each example, one more relationship:

- object `sample_example:<example id>`, relation `tenant`, user `tenant:<tenant id>`.

The relation and the type are already in the deployed model and in `services/sample/src/authz.ts`, so 2.5 needs no model change and no chassis change. A scratch run against chassis 0.12.1 confirmed both cases below: each sent the relationship as the direct call and as the outbox command.

- **New examples:** a second grant beside the owner grant in `createExample`: `trx.grant(created, { relation: "tenant", user: "tenant:" + tenant })`. The tenant comes from the verified caller, never from the request body.
- **Existing examples:** per example, `trx.change`, publish `sample.example.changed.v1`, then the same `trx.grant`, as the service itself (the system context that chassis-db's `migrateData` uses). `migrateData` can't be used as it is, because it has no step for a grant.
  - It moves each example up one version, so someone editing at that moment gets the usual conflict message once.
  - `sample` can't ask OpenFGA whether a link exists, because the chassis only makes checks for a person. It needs its own mark, such as a column, so that a second run changes nothing.
  - It runs with `sample`'s own secrets, once the version that links new examples is live. The migrate container can't run it: it has no client secret, so `trx.grant` refuses. `createExample` sets the mark too.
  - Built in 2.5 as `services/sample/src/link-tenants.ts`: `sample` runs it in the background at each start-up, so a deploy needs no extra step, and the mark is `examples.tenant_linked`.
- **A check in `permissions`:** refuse any relationship whose user or object is `tenant:<id>` when the id isn't the caller's own tenant. Before 2.5, `permissions` checked the object's type and never the tenant. Without this, an item linked to the wrong organisation would let that organisation's admins transfer it, as far as the model goes. It is needed in both paths: the token's tenant in `writeRoute`, and the envelope's `tenantid` in `handleGrant`.
- **An example with no link** can't be transferred by anyone. Nothing else about it changes.

## What the chassis must change (for 3.1 and 3.2)

`Outer-Pale/chassis` is not in this project, so this needs Harry to add it before release 3. Both changes are in `chassis-authz`:

1. **Let a service name the type of an aggregate.** `trx.grant` and `authz.revoke` always write to `<service>_<aggregate>`, so `people` could write only to types such as `people_organisation`, never to `tenant`.
2. **Accept a declared relation that the base module defines.** Start-up compares the declared relations with the service's own module alone. A `people` service that declares `tenant#admin` stops with "declared but the model does not define it".

`admin` has to be in the base module: an item module is also composed with the base on its own, and `admin from tenant` does not compose there unless the base defines `admin`.

Both are in chassis 0.13.0 (plan 3.1a): `authz({ types: { organisation: "tenant" } })` and `authz({ baseSource })`.

Alongside it, in this repository:

- `platform/index.json` gives `tenant` to `people`. The generator gives the base types to no service today, so `permissions` would refuse the grant with 403.
- The copies of `base.fga` used in tests change with it: `test/authz/base.fga` in `sample` and `permissions` here, and the service template's.

**Built in 3.1.** `people` has a database with one row per organisation, `organisations`, whose id is the tenant id, so a grant on the row is a grant on `tenant:<id>`. It makes a missing row at start-up and publishes `people.organisation.created.v1`. The model has `admin` on `tenant`, and `can_manage_people` in `people`'s own module. Nobody is an admin yet and nothing checks for one: that is 3.2.

**Built in 3.2.** The operator names the first admin by username in `FIRST_ADMIN` (`docs/coolify.md`), and `people` makes
them one at start-up (`services/people/src/first-admin.ts`), as "For release 3" below says. The mark is
`organisations.first_admin_made`, and the change publishes `people.organisation.changed.v1`; who got the role is in
`permissions`' `permissions.relationship.granted.v1`. `GET /v1/people/me` answers `{ "admin": true }` or `false` by checking
`can_manage_people`, so the app knows whether to show the admin pages. It protects nothing: each admin route makes its own
check.

## Simpler designs weighed

- **Link nothing, and give admins the power on the organisation itself.** `sample` would check something like `can_transfer_examples` on `tenant`, after reading the example under row-level security. It is safe, and it would make 2.5 unnecessary. The link is kept because chassis ADR 0008 (Z-3) says every item relates to its organisation, and linking is cheapest now, while the only items are examples. The chassis change is needed either way.
- **Store the role on a type `people` owns, and link items to that.** This needs no chassis change, but every item's model would name another service's type instead of `tenant`, against ADR 0008 (Z-3, M-1), and would no longer compose with the base alone.
- **Store it on a type `people` owns, and join that to `tenant` with one fixed tuple per organisation.** This needs no chassis change either, and the links 2.5 writes stay the same, so it is the fallback if the chassis can't be changed in time. It costs more here: `permissions` must write that tuple itself, and the generator and the model tests must compose each item's module with `people`'s as well as the base.
- **Have `people` build the grant command by hand.** It avoids the chassis checks instead of meeting them.

## For release 3

- **The first admin (3.2).** Only `people` may set admins, and its routes will need an admin, so nobody can make the first one through them. `people` makes the person Harry names an admin at start-up, as itself, through the same grant. It does this once per organisation, marked in its own database in the same transaction, so a restart never restores an admin who was removed.
- **An admin can still reach an item in two steps.** They could transfer it to themselves, or to a colleague who shares it back. The model can't prevent that. 3.11 refuses the admin as the new owner (Harry, 28 Dec 2026), and the new owner must be an active person in the same organisation. That closes only the direct route, so every transfer is recorded: below.
- **The last admin (3.5).** A revoke is sent before the database change and stands even if that change then fails. Two admins removing each other at the same moment could therefore both succeed. `people` must hold a lock, or claim the change in its own database, before it sends the revoke.
- **Checks in `people`** use a relation of its own, such as `can_manage_people: admin` in an `extend type tenant` block, not `admin` directly.

## Transferring an item

Built in 3.11, in `sample` (`services/sample/src/routes/transfer.ts`). Both routes need an admin of the caller's organisation: `can_transfer_examples` on `tenant`, `sample`'s own relation, refused with an audited 403 before anything about the person or the example is said.

- **`GET /v1/owners/{person}/examples`** lists the id, name, type and version of what someone owns. `permissions` says which (`GET /v1/grants/held`, for the service that owns the type only) and `sample` adds the names, as the note of 25 December on ADR 0022 says. The list ends only where `nextPageToken` is missing: a page can be short or empty before that, and an item whose transfer stopped can come twice. Keep the later copy: its version is the newer one.
- **`POST /v1/examples/{id}/transfer`** with `{ from, to }`, `If-Match` and `Idempotency-Key` moves one example. The app sends one call per item, so each has its own answer and a partial failure can name what is left.

| Answer | Meaning |
|---|---|
| 200 | `to` owns it now, or already did |
| 400 `new-owner-is-you` | The admin named themselves |
| 400 `new-owner-not-active` | The new owner has no active account in the organisation |
| 404, 409 `not-the-owner` | It was deleted, or somebody else owns it now |
| 409 `not-linked` | It has no link to its organisation yet. `sample` makes missing links when it starts |
| 412 | It changed since the list was read, or an overlapping call has just moved it. Read the list again and send it with its version there. If it isn't there, send it as before: the answer is then one of those above |
| 503, 504, 409 `idempotency-in-progress` | Not decided. Try again |

A caller who isn't an admin gets 403 `forbidden`, and a call without `If-Match` 428. Only the code tells the 409s apart.

**A transfer that stops half-way.** The old owner is taken off in `permissions` before `sample` stores the change, as for every revoke (ADR 0022). If the change then fails, nobody owns the example, and `permissions` no longer lists it under anyone. So `sample` first notes the old owner in `examples.transfer_from`, which keeps it on their list until a transfer finishes. Until then the old owner can't rename, share or delete it, so after a 412, 500, 503 or 504 the transfer should be finished rather than left.

**A grant that is late.** When `permissions` can't be reached just after the change is stored, the answer is still 200 and the grant follows through the outbox, as for every grant. Until it arrives the example is on nobody's list and the new owner can't open it.

**The record.** Each transfer leaves `permissions.relationship.revoked.v1` for the old owner and `permissions.relationship.granted.v1` for the new one, and both name the admin. `sample.example.changed.v1` names the admin too, but not the owners. Everyone else's access stays, and so does a share the old owner also has as a viewer. Reading the list is not recorded; being refused it is.

**For the next item type:** give its module `can_transfer: admin from tenant` and a relation of its own on `tenant`, and the same two routes.
