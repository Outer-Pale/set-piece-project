# How an emailed invite brings someone into the app

Plan 3.3, 28 Dec 2026. Plan 3.4 built send, resend and cancel in `people` on it the same day: see "What 3.4 built". It was tried on Keycloak 26.8.2 with the whole stack running. The journey, and each way a link stops working, are browser tests in setpiece-alpha-web: `e2e/tests/invite.spec.ts`.

## The answer

| Question | Answer |
|---|---|
| Which mechanism? | Keycloak's own organisation invites. It stores each invite, sends the email and checks the link |
| What does `people` need? | The realm role `manage-organizations`, beside the two it has. It doesn't need `manage-users` for this |
| How does the person join? | They fill in one form (username, password, name). Keycloak makes the account, puts it in the organisation and signs them in. The account doesn't exist before that |
| How do they reach the app? | The organisation's `redirectUrl`, set by this plan in `platform/generate/realm.ts`, sends them to the app's `/auth/login`, which finds them signed in and opens Home |
| How long does a link last? | 7 days, from the realm's `actionTokenGeneratedByAdminLifespan` (Keycloak's own 12 hours runs out overnight). It can't be set per invite. That setting also covers every other email an admin sends, so an admin's password reset passes its own `lifespan` (3.5) |
| Can a link be stopped? | Yes. Cancelled, replaced by a resend, used, or past its time: each answers 400 with no form. Cancelling also works while the person has the form open |

## What 3.4 built

Four routes in `people`, for admins only (`services/people/src/routes/invites.ts`): list, send, resend and cancel, at `/v1/people/invites`. The code and the reason for each refusal are in the comments there.

- **One change at a time in each organisation** (`src/turns.ts`). When the email takes longer than the request may, the answer is 504 and the next change waits until Keycloak has finished (for a minute at most), so trying again can't send a second link.
- **An audit record for each change,** `people.audit.invite.v1`, with the invite's id and never the email address. One gap: a change that ends after its request failed (a 504, or a 503 for a cancel whose answer was lost) has no record, and the retry answers 409 or 404.
- **Send and resend answer without the name or email address,** because the answer is stored in `people`'s database under its Idempotency-Key, and Keycloak is the only store of those (ADR 0014). The list has them.
- **A resend answers 404 when the address has an account by now,** as for a used invite. Keycloak would email that account a link to join as it is.
- **The proof** that a cancelled, replaced or expired link stops is `invites-on-the-stack` in `platform/e2e/authz/invites.test.ts`, which the `authz-stack` workflow runs with a mailbox.
- **For 3.6:** `requireAdmin`, `askKeycloak` and `page` in `src/routes/shared.ts`, and the idempotency store in `src/main.ts`. Turning an account off needs `manage-users`, which 3.5 added: see "Admins and accounts" in `org-admin.md`.

## The calls

All under `/admin/realms/setpiece/organizations/<organisation id>`, with the `people` login's token. The organisation is the caller's own, found by tenant id as `src/keycloak.ts` does now.

| Action | Call | Answers |
|---|---|---|
| Send | `POST /members/invite-user`, a form body with `email`, `firstName` and `lastName` | 204; 400 for an email that isn't one; 409 for a member (turned off or not) or an open invite; 500 when the mail server didn't take it |
| List | `GET /invitations`, with `?email=`, `?status=PENDING` or `EXPIRED`, `first` and `max` | `id`, `email`, `firstName`, `lastName`, `sentDate`, `expiresAt`, `status` |
| Resend | `POST /invitations/<id>/resend` | 204; 404 once it is used or cancelled; 500 as above |
| Cancel | `DELETE /invitations/<id>` | 204; 404 as above |

Leave out `client_id`. With `setpiece-alpha-web` the link fails, because that client demands PKCE and an emailed link can't carry it.

## What 3.4 had to handle

- **Send one invite at a time per email address.** Three sends at the same moment sent three emails, and only one link worked: Keycloak refuses the others with 409 after their email has gone. A double click would do this.
- **A resend changes the invite's id,** and answers with no body. Look the new one up by email, and answer with it.
- **An invited person has no person id** until they accept. The People list has to join two lists, members and invites, and an invite's page can't be a person's page.
- **When the email can't be sent, nothing is kept.** A failed first send leaves no invite. A failed resend leaves the old invite and its link working. Keycloak waits up to 3 seconds for each step of talking to the mail server, so a slow one can take several times that. When `people` gives up waiting, the invite may still have gone: look it up before saying it failed.
- **A 409 has three meanings.** Look the email up to tell them apart: an active member, a turned-off member, or an open invite. An expired invite is not a 409: a new send replaces it.
- **An email that has an account outside the organisation** gets a different link, which adds that account once the person confirms. No password is asked for. Look for the account first if 3.4 should refuse this, as the design does (I9 in `design/people-admin.md`).
- **Never remove an invited person from the organisation.** Keycloak calls them a managed member, and removing one deletes the account. Leavers are turned off (3.5).
- **Give the role in 3.4, not before.** `manage-organizations` can also change or delete an organisation, so nothing should hold it until something uses it. `keycloak/init/people-login-check.sh` changes with it: it now expects a refused invite.
- **Nothing tells `people` that someone accepted.** The invite goes and a member appears. An audit event for joining would have to come from comparing the two.

Importing a changed realm keeps open invites and the people who joined by one.

## The form and its words

The words, and the Keycloak key each one goes under in `keycloak/theme`, are in setpiece-alpha-web's `design/people-admin.md` ("The invited person"). 3.4 put them in the theme, but for `link.expired.any`. What to know when changing them:

- **The email has four texts:** `orgInviteBody` and `orgInviteBodyPersonalized` (used when both names are sent), each with an `Html` twin. `{0}` is the link, `{3}` the organisation, `{4}` how long it lasts.
- **The page is Keycloak's registration form,** `register.ftl`. Its second password field reuses the New password page's label, "New password again", so the theme's copy uses `invited.passwordConfirm`. Compare that copy with Keycloak's own at each Keycloak upgrade.
- **A link past its time shares its message with an old reset link,** so `link.expired.any` replaces words Harry has approved. That is Harry's to approve.
- **The form asks for more than a password.** It wants a username and the person's name, and doesn't fill in the names the admin typed. The theme's copy of `register.ftl` sends the email address as the username and hides that field. The field comes back when Keycloak refuses that username: someone has it, or it has a character such as `'`. The name is left to the person.
- **The email address on the form can't be changed.** Keycloak refuses another one, and the theme's copy makes the field read-only, so an invite can't be used for another address. Nobody can register without an invite.
- **"Forgotten your password?" is no way round a cancelled or expired invite:** there is no account to reset.
- **Someone already signed in as another person** in that browser is refused only after filling in the form. An admin who tries their own invite will meet this.
- **Two refusals on the form have fixed English words** with no key: "The invitation has expired or is no longer valid." and "Email does not match the invitation".

## For the security review (3.13)

- Kong's access log leaves out the query, on every route, so it holds no link (3.4). nginx's error log has the whole address when Keycloak can't be reached at that moment, and Kong has no setting for that log's format. So the Collector takes the token out before a log line is stored (`otel/collector.yaml`, 3.13), and the resilience drill checks it. Docker's own short copy on the server (`docker logs`) still has it, for root there only.
- `people` can now change or delete any organisation in the realm: Keycloak has no smaller role for invites.

## The other way, and why not

`people` could make the account first and send Keycloak's "set a password" email (`execute-actions-email`). The person would only choose a password. It was tried, and a resend leaves the old link working. Signing the person out doesn't stop a link either. Turning the account off does, but turning it on again brings the old link back. It also needs `manage-users`, and an invited person would count as an active colleague before they had accepted.
