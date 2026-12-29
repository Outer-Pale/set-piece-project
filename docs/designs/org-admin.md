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
- **The last admin (3.5).** A revoke is sent before the database change and stands even if that change then fails, so two admins removing each other at the same moment could both succeed. How 3.5 stops that is in "Admins and accounts".
- **Checks in `people`** use a relation of its own, such as `can_manage_people: admin` in an `extend type tenant` block, not `admin` directly.

## Admins and accounts

Built in 3.5, in `people` (`services/people/src/routes/members.ts`), for admins only.

- **`GET /v1/people/members`** lists everyone in the organisation, and **`GET /v1/people/members/{id}`** one of them: `{ id, name?, email?, status, admin }`, with `status` `active` or `deactivated`. `GET /v1/people` still lists only active people, for everyone.
- **`POST /v1/people/members/{id}/<change>`** makes a change: `deactivate`, `reactivate`, `make-admin`, `remove-admin` or `reset-password`. Each takes `{}` and an `Idempotency-Key`, and answers only `{ id }`, because the answer is stored and Keycloak is the only store of names and addresses (ADR 0014). Making a change that is already made is a 200.

| Answer | Meaning |
|---|---|
| 409 `last-admin` | No other active admin would be left |
| 409 `member-deactivated` | Someone deactivated can't be made an admin or sent a reset |
| 409 `no-email` | Keycloak has no address for them |
| 503 `email-not-sent` | The mail server didn't take the reset |
| 404 `not-found` | Nobody in the organisation has the id |
| 503, 504, 409 `idempotency-in-progress` | Not decided. Send it again |

**One admin is always left.** The organisation's row in `people` holds its admins (`admins`). Changes run one at a time in each organisation (`src/turns.ts`; there is one `people` container, ADR 0003), and each reads the row again when its turn comes, so of two admins who remove each other at once the second is refused. A removal first notes the person in `admins_leaving`, because its revoke stands even if the change then fails. Nobody noted there counts as an admin who is left. Sending the change again finishes it. An admin whose removal has started may change nobody but themselves, and can't make themselves an admin again. Once the revoke has worked they are no longer let in at all, so another admin finishes it. If that other admin's account is turned off in Keycloak itself before then, the operator turns that account on again there.

**Deactivating** turns the account off in Keycloak and ends the person's sessions. Reactivating ends them again first, in case a deactivation stopped before it did. An admin stops being one first, and is not one again when reactivated: otherwise they could use their last minute to undo it. What they own stays theirs.

**How long they can carry on.** They can't sign in or refresh from that moment. An access token they already have works until it runs out, plus the 5 seconds `edge-auth` allows for clocks that differ. Measured on the whole stack on 28 December 2026 with a token issued just before: 64 seconds for the alpha's own client, whose tokens last 60, and 34 for the test client, whose tokens last 30.

**A password reset** is Keycloak's `execute-actions-email`, with a link that lasts 30 minutes and works once. The old password works until a new one is chosen. A second reset leaves the first link working. A link is refused while the account is off, and works again if the account is turned back on within its 30 minutes. The email says "an admin at your organisation" because Keycloak doesn't give it the organisation's name.

**The record.** Each change leaves `people.audit.person.v1` with the change, the person's id and the admin. A change to the admins also publishes `people.organisation.changed.v1`, and `permissions` publishes the grant or revoke. One gap, as for invites: a change in Keycloak that ends after its request failed has no record until it is sent again.

**For the security review (3.13).** The login of `people` now has `manage-users`, the only Keycloak role that turns an account off. It is wide: whoever holds that login could change, delete or set the password of any person in the realm, and give `manage-users` to someone else. It can't change the realm or give anyone more than that (`keycloak/init/people-login-check.sh` tries both). `people` itself touches only members of the caller's organisation.

**A development stack kept from 3.2** already has an admin, but its row doesn't name them, so every change answers 403. Start it afresh, or add the person's id to `organisations.admins`. No deployed stack has one.

The proof on the whole stack is `members-on-the-stack` in `platform/e2e/authz/members.test.ts`, which the `authz-stack` workflow runs.

## Two-step sign-in

Built in 3.6. An admin's powers need a session in which the person used two-step sign-in: their password, and a code from an authenticator app.

**What is refused.** Every admin route, in `people` and in `sample`, answers 403 `two-step-needed` to an admin whose session didn't use it. That includes a session from before they became an admin. Someone who isn't an admin gets the audited 403 `forbidden` first, so the code tells them nothing. `GET /v1/people/me` doesn't ask for it: the app needs to show an admin the way in.

**How a service knows.** Keycloak writes two claims in the access token. `acr` is `2` when the app asked for two steps (`acr_values=2`) and got them, setting up an app included. It is `0` or `1` otherwise. `amr` holds `otp` when a code was used at any sign-in. Either one makes `edge-auth` put the word `two-step` in the internal token's `scope`, which services already receive; a Keycloak scope of that name is dropped. Both claims stay for as long as Keycloak's session can last, 10 hours, so a refresh keeps them.

**How someone gets there.** The app sends an admin who was refused to Keycloak with `acr_values=2` and `prompt=login`. They give their password again, then a code, or set up an app if they have none. The set-up page works for 30 minutes (`accessCodeLifespanUserAction`), then starts again from the password. From then on every sign-in asks them for a code, whoever started it.

**What can't switch it off** (`keycloak/init/two-step-check.mjs` tries each on a real Keycloak, in the `realm` workflow):

- "Forgotten your password?" asks for the code before a new password. Keycloak's own flow would instead let whoever holds the mailbox set up a new app ("Reset OTP"), so the realm has a flow of its own, as it does for the browser.
- An admin's password reset changes only the password, and signs nobody in.
- Opening the page that adds a second app asks for a code from the first, and nobody can remove an app from the browser. (A page that was already open is the exception below.) A lost phone needs the operator: `docs/coolify.md`, "A lost phone".

**A changed realm file** keeps Keycloak's other required actions: the import removes only what it made itself, and `keycloak/init/import.sh` sets `IMPORT_MANAGED_REQUIRED_ACTION=no-delete` so that it removes none at all.

**For the security review (3.13).**

- Until an admin has set up an app, their password alone is enough to set one up, and so is their mailbox, by way of a password reset. So an admin should set it up as soon as they are made one. The same holds after the operator removes a lost phone. A browser left signed in is not enough by itself: setting one up asks for the password again. But for 5 minutes after they last typed it, "Change password" doesn't ask for the old one, so someone at that browser could choose a new one and use it.
- Someone with the password who opened the set-up page before the admin had an app, and left it open, can still finish it afterwards. The account then has two apps, and theirs works. Keycloak doesn't check again, reloading the page keeps it alive, and neither a new password nor ending the sessions closes it. Restarting Keycloak does. So the operator restarts it once an admin has set up their app, and checks that it is the only one: `docs/coolify.md`, "The first admin".
- Removing an app doesn't end the sessions that used it, so the operator must end those too.

**What the review found (3.13, 28 December 2026).** An independent reviewer and the release's own thread attacked the realm, Kong and the whole stack.

- Fixed: Keycloak's "Update profile" page was open to anyone who typed its address. A member could take a colleague's name and an invited person's email address, which then showed in People, and an invite to that address answered that the member already had it. At a browser signed in for less than 5 minutes it also moved an admin's password reset to another mailbox. The page is now off. `VERIFY_PROFILE` still asks someone with no first or last name for both and shows their address, so give every account both names.
- Fixed: the stored logs held the token of an emailed link opened while Keycloak was down, and names and addresses from Keycloak's events. The Collector takes them out (`otel/collector.yaml`).
- Fixed: "Change password" didn't ask for the current password within 5 minutes of signing in, Keycloak's default, so someone at a browser left signed in could choose a new one. It now always asks (Harry, 29 December 2026). A reset link still doesn't.
- Left: a password page opened from a reset link before an account is deactivated can still be finished, which changes the password of the account while it is off. After a stolen mailbox, restart Keycloak and set a new password before reactivating.
- Left: an invited person can send any free username with the form, someone else's address included. That person's own invite then says that the address is taken. The operator renames or deletes the account in Keycloak.
- Left: whoever takes over the `people` container holds every account in the realm (above), and its OpenFGA key can make anyone an admin. Neither Keycloak's admin API nor OpenFGA can be reached from outside: 144 ways to write a path past Kong gave 400 or 404.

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
