# ADR 0022 · Authorization with OpenFGA

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry, who asked for the chassis design to be carried through. The write path is still to be stressed in Linear issue OUT-5.
- **Reversal cost:** **High for how a service asks,** because every permission check in every service uses it. Medium for the engine, which only the chassis talks to.

## Context

Signing in proves who someone is (ADR 0012, ADR 0014). Authorization decides what they may do. The platform's permissions follow relationships: a person belongs to an organisation, owns a document, or was given access to a folder. Harry's statement of the decision:

> OpenFGA is responsible for applying fine-grained access control. The OpenFGA service answers authorization checks by determining whether a relationship exists between an object and a user.

Chassis ADR 0008 decided how services use it. This record brings that up to the platform level and decides nothing new.

## Decision

- **OpenFGA decides every permission.** It stores relationships between people and things, and answers whether a relationship exists.
- **A service asks through the chassis,** with one call that names the action and the thing. The person is always the verified caller; a service cannot ask on behalf of someone it names.
- **Checks go straight from the service to OpenFGA,** so there is no extra hop on a request.
- **Only the permissions service writes to OpenFGA.** A service asks it to grant or revoke, for its own kinds of thing only.
- **A check that cannot be made is refused.** If OpenFGA is unreachable, the request fails. It is never allowed through.
- **No role or group checks in service code.** Every permission question goes to OpenFGA.

Carried through from the rulings of 18 and 19 Nov:

| Rule | Detail |
|---|---|
| Revokes | Called before the database transaction opens, and a failure fails the request |
| Grants | Called straight after the commit, with the outbox as fallback |
| Ordering | Every grant and revoke carries a version, and an older one is dropped, so a late grant cannot undo a revoke |
| Audit | The permissions service publishes an event for every grant and revoke. A refused check is audited, at most once a minute per person, action and thing |
| Read models | A service that holds a copy of another service's data may check permissions on it, never write them |
| Tenant | Every kind of thing relates to a tenant, and the chassis refuses a check across tenants before asking OpenFGA |

## Consequences

- **Positive:**
  - One way to ask, in every service.
  - Sharing and hierarchy are expressed as relationships, not as code.
  - One owner for the permission data.
- **Negative:**
  - Every request depends on OpenFGA being reachable. It is one more container, with its own database.
  - A change of data and its change of permission are two steps, not one transaction.
  - OpenFGA cannot by itself limit a client to reading. Something in front of it must, or checks must also go through the permissions service. This is the first question in OUT-5.
- **Against the chassis records:** no deviation, by design. It is chassis ADR 0008 as it stood on 19 Nov.
- **Fastify:** no plugin applies. There is no official Fastify plugin for OpenFGA. The chassis wraps OpenFGA's client once and puts the check on each request, so services never import it.

### Still open

- Everything listed in Linear issue OUT-5. The permissions design changed twice in two days and has not been independently reviewed in its current form.

### Note, 12 December 2026

AUTHZ-05, the §4.5b gate that racing grants and revokes never leave a revoke undone, was waived by Harry on 7 December 2026 for the walking skeleton (`.planning/REQUIREMENTS.md`; `.planning/phases/05-permissions/HARRY-ACTIONS.md`, Rulings). OUT-5 is archived, so this record's "Still open" list has no live owner. Until the §4.5b lock is built, a grant and a revoke of one relationship can race. Each still carries a version, and at an equal version a grant now replaces a stored revoke (Harry, 12 December 2026), so a revoke whose change never committed cannot block the next grant. The tie rule relies on the revoking request changing its row from the version in its `If-Match`, as `trx.change` does when given it. This note records the waiver and the tie rule. It does not change the decision.

### Note, 25 December 2026

Harry ruled on two questions about sharing:

- **May people who can only view an item see who else has access?** No. Only owners can, to start.
- **Who takes over a leaver's items?** An organisation admin can transfer them to someone else.

To transfer items, an admin has to see what another person owns. The plan Harry approved the same day allows that as a list of each item's name and type, for an organisation admin only. An admin still can't open an item unless it is shared with them. Which items a person owns is read from the permissions service's own records, and each item's name comes from the service that holds it. This is not a permission check made on behalf of someone else, so the rule that "a service cannot ask on behalf of someone it names" stands. How the admin role is stored in OpenFGA is not settled here. This note does not change the decision.
