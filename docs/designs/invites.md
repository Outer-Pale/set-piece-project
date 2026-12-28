# How an emailed invite brings someone into the app

Plan 3.3, 28 Dec 2026. This is what 3.4 (send, resend and cancel in `people`) builds on. It was tried on Keycloak 26.8.2 with the whole stack running. The journey, and each way a link stops working, are browser tests in setpiece-alpha-web: `e2e/tests/invite.spec.ts`.

## The answer

| Question | Answer |
|---|---|
| Which mechanism? | Keycloak's own organisation invites. It stores each invite, sends the email and checks the link |
| What does `people` need? | The realm role `manage-organizations`, beside the two it has. It doesn't need `manage-users` for this |
| How does the person join? | They fill in one form (username, password, name). Keycloak makes the account, puts it in the organisation and signs them in. The account doesn't exist before that |
| How do they reach the app? | The organisation's `redirectUrl`, set by this plan in `platform/generate/realm.ts`, sends them to the app's `/auth/login`, which finds them signed in and opens Home |
| How long does a link last? | 12 hours today, from the realm's `actionTokenGeneratedByAdminLifespan`. It can't be set per invite. 3.4 should make it 7 days, because 12 hours runs out overnight |
| Can a link be stopped? | Yes. Cancelled, replaced by a resend, used, or past its time: each answers 400 with no form. Cancelling also works while the person has the form open |

## The calls

All under `/admin/realms/setpiece/organizations/<organisation id>`, with the `people` login's token. The organisation is the caller's own, found by tenant id as `src/keycloak.ts` does now.

| Action | Call | Answers |
|---|---|---|
| Send | `POST /members/invite-user`, a form body with `email`, `firstName` and `lastName` | 204; 409 for a member (turned off or not) or an open invite; 500 when the mail server didn't take it |
| List | `GET /invitations`, with `?email=`, `?status=PENDING` or `EXPIRED`, `first` and `max` | `id`, `email`, `firstName`, `lastName`, `sentDate`, `expiresAt`, `status` |
| Resend | `POST /invitations/<id>/resend` | 204; 404 once it is used or cancelled; 500 as above |
| Cancel | `DELETE /invitations/<id>` | 204; 404 as above |

Leave out `client_id`. With `setpiece-alpha-web` the link fails, because that client demands PKCE and an emailed link can't carry it.

## What 3.4 must handle

- **Send one invite at a time per email address.** Three sends at the same moment sent three emails, and only one link worked: Keycloak refuses the others with 409 after their email has gone. A double click would do this.
- **A resend changes the invite's id,** and answers with no body. Look the new one up by email, and answer with it.
- **An invited person has no person id** until they accept. The People list has to join two lists, members and invites, and an invite's page can't be a person's page.
- **When the email can't be sent, nothing is kept.** A failed first send leaves no invite. A failed resend leaves the old invite and its link working. Keycloak waits up to 3 seconds for the mail server, so allow longer than that before giving up.
- **A 409 has three meanings.** Look the email up to tell them apart: an active member, a turned-off member, or an open invite. An expired invite is not a 409: a new send replaces it.
- **An email that has an account outside the organisation** gets a different link, which adds that account once the person confirms. No password is asked for. Look for the account first if 3.4 should refuse this, as the design does (I9 in `design/people-admin.md`).
- **Never remove an invited person from the organisation.** Keycloak calls them a managed member, and removing one deletes the account. Leavers are turned off (3.5).
- **Give the role in 3.4, not before.** `manage-organizations` can also change or delete an organisation, so nothing should hold it until something uses it. `keycloak/init/people-login-check.sh` changes with it: it now expects a refused invite.
- **Nothing tells `people` that someone accepted.** The invite goes and a member appears. An audit event for joining would have to come from comparing the two.

Importing a changed realm keeps open invites and the people who joined by one.

## The form and its words

The theme has no words for these pages yet, so the email and form are in Keycloak's own. The words are in setpiece-alpha-web's `design/people-admin.md` ("The invited person"). They go in `keycloak/theme` under these keys:

| Words | Keycloak's key |
|---|---|
| `invited.email.subject` | `orgInviteSubject` |
| `invited.email.body` | `orgInviteBody` and `orgInviteBodyPersonalized` (used when both names are sent), each with an `Html` twin. `{0}` is the link, `{3}` the organisation, `{4}` how long it lasts |
| `invited.password` | None: the page is Keycloak's registration form, `register.ftl`, with the title `organization.member.register.title` and the button `doRegister` |
| `invited.expired` | `staleInviteOrgLink`, for a used, cancelled or replaced link. Its heading is `expiredActionMessage`, shared with reset links |
| `link.expired.any` | `expiredActionTokenNoSessionMessage` and `expiredActionMessage`. **A link past its time shares its message with an old reset link**, so these approved words must change, which is Harry's to approve |
| `invited.done.*` | Not needed: the person always carries on into the app |

- **The form asks for more than a password.** It wants a username and the person's name, and doesn't fill in the names the admin typed. A copy of `register.ftl` in the theme can send the email address as the username and hide that field; Keycloak accepts it. The name is best left to the person.
- **Changing the email address on the form is refused,** so an invite can't be used for another address. Nobody can register without an invite.
- **"Forgotten your password?" is no way round a cancelled or expired invite:** there is no account to reset.
- **Someone already signed in as another person** in that browser is refused only after filling in the form. An admin who tries their own invite will meet this.
- **Two refusals on the form have fixed English words** with no key: "The invitation has expired or is no longer valid." and "Email does not match the invitation".

## For the security review (3.13)

- Kong's access log keeps the whole link, so anyone who can read the logs can use an invite until it is accepted. This is already so for reset links, but those last 30 minutes. 3.4 should drop the query from the log on Keycloak's routes before links last 7 days.

## The other way, and why not

`people` could make the account first and send Keycloak's "set a password" email (`execute-actions-email`). The person would only choose a password. It was tried, and a resend leaves the old link working. Signing the person out doesn't stop a link either. Turning the account off does, but turning it on again brings the old link back. It also needs `manage-users`, and an invited person would count as an active colleague before they had accepted.
