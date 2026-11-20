# ADR 0022 · Authorization with OpenFGA

## Status

- **Status:** Accepted, 20 Nov 2026. The owner's rulings of 20 Nov 2026 closed Linear issue OUT-5: the users service is the one writer, the write path is R-22.7 to R-22.11, and lists follow R-22.14.
- **Level:** Architecture
- **Serves:** S-1, S-2, S-3, S-4, S-15, S-18, S-22 · **Within:** C-3, C-6
- **Reversal cost:** High for how a service asks, because every permission check in every service uses it. Medium for the engine, which only the chassis talks to.
- **Chassis records affected:** 0008 (the write path gains R-22.9 to R-22.11; lists gain R-22.14).

## Context

Signing in proves who someone is (ADRs 0012 and 0014). Authorization decides what they may do. The product's permissions follow relationships: a person sits on a floor, floors nest, a project decides who sees its work, an artifact is published to a floor and is visible to that floor and those below it. S-2 needs these answered the same way in every service that holds the work or a copy of it.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| Roles checked in service code | Nothing to run | Cannot express "members of this project" or "this floor and below". Every service repeats the logic |
| **Relationship-based access, in OpenFGA** | Sharing and hierarchy are data, not code. One engine answers for every service | One more container with its own database. Every request depends on it. Keeping it in step with each service's data is the hard part |
| A policy engine, such as Cedar or OPA | Rich conditions | Relationships and hierarchy must be loaded into every decision |
| For a list filtered by permission (R-22.14): ask OpenFGA for everything the caller can see | One call and no second step | The answer grows with the number of things, the engine caps it, and it cannot be paged together with the query. Set aside |
| For such a list: keep a copy of who can see what in each read model | A list is one query | A second copy of every permission, which would have to keep the five seconds in S-3. Set aside |

## Decision

**OpenFGA decides every permission a person has.** It stores relationships between people and things and answers whether a relationship exists. A service asks through the chassis, with one call that names the action and the thing. One service writes relationships: the users service, which also owns people, roles and membership (ADR 0014, R-14.5). There is no separate permissions service.

### Rules: asking

| ID | Rule |
|---|---|
| R-22.1 | No role or group check in service code. Every question of what a person may do goes to OpenFGA through the chassis. What one service may ask of another is a different question, answered by declaration (ADR 0029, R-29.12) |
| R-22.2 | The chassis's check takes an action and a thing, and no person. The person is the verified caller of the request being handled. A service cannot ask on behalf of someone it names. Work with no request behind it has no person: it is authorised as the service (ADR 0029, R-29.9 and R-29.12) |
| R-22.3 | Checks go straight from the service to OpenFGA, with no service in between |
| R-22.4 | A check that cannot be made is never allowed through. If OpenFGA is unreachable the request fails with 503 and a retry hint, and is reported as an error (ADR 0017, R-17.5). While the breaker is open it fails the same way, and the breaker is reported once, when it opens (ADR 0020, R-20.2). Neither is audited as a refusal, because nothing was decided |
| R-22.5 | Every kind of thing relates to a tenant, and the chassis refuses a check across tenants before asking OpenFGA. It can, because it builds every object's id from the tenant and the thing's own id, and takes the tenant from the transaction |

### Rules: writing

| ID | Rule |
|---|---|
| R-22.6 | Only the users service writes relationships to OpenFGA, and only apply writes the model (ADR 0028, R-28.4). A service asks it to grant or revoke, for its own kinds of thing only: the types it declares, and any core type that the core module names it as the owner of. The users service refuses a call for a type the caller does not own, and records and skips a permission write that arrives on the topic of a service that does not own its type, from a table the release generates (ADR 0028, R-28.1). Such a write can never succeed, so it is not parked (ADR 0025, R-25.4) |
| R-22.7 | A revoke is made before the database transaction that depends on it, and its failure fails the request. Deleting a thing revokes every relationship on it, in the same way, so nothing hung on it stays visible once it is gone (ADR 0015, R-15.6). A floor, a project or a person that other services keep things under is not deleted in the first release: a project is marked complete, a floor has to be empty, and a person is disabled. Deleting one for good changes more than one service, and is listed as open |
| R-22.8 | A grant is written as a permission write in the same transaction as the change it belongs to (ADR 0025), and is also made directly, straight after the commit. The direct call is only the fast way: if it fails, or the service crashes before making it, the message still arrives, and whichever comes second is dropped by its version. A permission write from the type's owner is parked when it fails and never refused. If one has to be discarded, the users service asks the owning service what the relationship is now and applies that, with the number of the last grant or revoke whose own change committed, never the number of a revoke that is only noted (R-22.9), and not a new one, so it cannot override a revoke that is under way (ADRs 0007, R-07.5 and 0011, R-11.4). The request answers that the thing exists once the grant is in place, and that it is still being made visible when only the message is on its way |
| R-22.9 | Every grant and revoke carries a version, and an older or equal one is dropped, so a late grant cannot undo a revoke. Versions come from a source that never hands out a number twice, such as a database sequence, not from the row's own version. A grant takes its number only after it has locked the relationship's row, in the same transaction. A revoke takes its number in the transaction that commits its note (R-22.10), so the number is safely stored before the call is made |
| R-22.10 | A revoke's transaction commits only if the relationship's row has not changed since the revoke began. If it has, the transaction is refused and the request fails. Whenever a revoke does not finish, because its call failed or gave no answer, or its transaction was refused or failed, the owning service grants again, by the ordinary path, if the row still says granted. The chassis notes a revoke in the owning service's database before it makes it: that transaction holds the row against writers, reads the row's version, and only then takes the revoke's number. It clears the note when the revoke has finished either way, so a service that crashes part-way puts the revoke right when it starts again |
| R-22.11 | The users service keeps the last version it applied for each relationship in its own database, by owning service, revoked ones included, and never prunes it: it is one small row per relationship, and an old outbox row can be sent again at any time (ADR 0010, R-10.4). It compares the version and writes OpenFGA under one lock, records the version only after OpenFGA has been written, and answers only after it has recorded. A write whose version it has already recorded is answered as done. One that finds OpenFGA already as asked still has its version recorded before it is answered. After a write to OpenFGA whose outcome it does not know, it keeps the relationship's lock until OpenFGA's own time limit for a request has passed, reads the relationship back at the strongest consistency, and records that write's number only if OpenFGA shows that write's outcome, so a write that lands late cannot follow a newer one. For the same reason a users service that has just started makes no write to OpenFGA until that time limit has passed. OpenFGA itself has no compare-and-set |

### Rules: the rest

| ID | Rule |
|---|---|
| R-22.12 | No permission answer is reused. The chassis keeps none between requests, a stream checks each item as it sends it, and every cache OpenFGA offers stays off, with each check and list asking for its strongest consistency, so the five seconds in S-3 rest on no default ([OpenFGA consistency](https://openfga.dev/docs/interacting/consistency)) |
| R-22.13 | A grant or a revoke is audited by an audit record that the chassis writes in the owning service's transaction, naming the person whose request it was, or the service or operator command that made it where no person asked, as when a grant is made again, a retired type's relationships are removed, or the first administrator is given the role (ADR 0017, R-17.8). The users service publishes nothing more for it. A refused check is audited, at most once a minute per person, action and thing (ADR 0017). A check made only to leave a row out of a list (R-22.14) is not audited: nobody was refused anything they asked for |
| R-22.14 | **A list filtered by permission is built in two steps.** First it is narrowed in the query to the floors and projects the caller can see, which are small sets fetched from OpenFGA. Which types narrow a list is marked in the core module, and the chassis's list helper takes it from there, so the helper is designed before those types are settled. Then every row on the page is checked for the caller before it is returned, and the page is topped up if rows drop out, up to a stated number of rows checked; past that, a short page is returned with a cursor. No row is ever returned unchecked. What puts a row in such a list is that the caller can see its home, or a floor it is published to, through the core module: by their floor, a floor above it for published work, a project, or a role. Work shared with one person directly is listed separately |
| R-22.15 | A service that holds a copy of another service's data checks permission on it, with the viewing relation that the owning service's module names and no weaker one, and never writes permissions for it (ADR 0011) |
| R-22.16 | A grant or revoke follows R-22.7 to R-22.11. It is not a saga, and is a stated exception to ADR 0009 |
| R-22.17 | A service grants or revokes through one chassis operation inside its own unit of work. The call is made as the service, not as the person whose request it is in: who may write a type is settled by who owns it (R-22.6), and a grant can outlast the person's token (ADR 0029, R-29.12). Which path that operation takes is the business of the chassis and the users service, so neither a service's code nor what it stores depends on it. Where the request has a person, the operation checks that this person may add to the floor or project the thing is being related to, and, when the thing already has a home, that they manage that home, and, when the thing is hung on another service's thing, that they can see that thing, and a thing made inside a project is related to the project, never straight to the floor it sits on. The core module marks, under fixed names, the relations these checks use, as it marks the ones that narrow a list (R-22.14), so the chassis is designed before the module is settled. So what ADR 0026 rules for files holds for every application's things, and is the chassis's to keep, under the same lint as its other calls (FF-22.1), not each application's own code |

## Consequences

- **Positive:**
  - One way to ask, in every service.
  - Floors, projects and publishing are expressed as relationships.
  - One owner for the permission data, by rule and lint: every service holds a key that could write it (ADR 0029, R-29.10).
- **Negative:**
  - Every request depends on OpenFGA being reachable.
  - A change of data and its change of permission are two steps, not one transaction. The rules order them so that a failure leaves less access, never more. `evidence/models/discard_model.py` checks a discard made while a revoke is under way, and fails when the snapshot gives a noted revoke's number. `evidence/models/late_fga_write.py` and `perm_crash_inflight.py` check a write to OpenFGA that lands after its caller gave up or crashed. `evidence/models/grants_model.py` checks the rest with two operations at once on one relationship, in every interleaving, including a crash between the steps and a crash inside the users service. The model includes a write that took effect while its caller saw a failure. It fails, in twelve ways, when any part of R-22.7, R-22.9, R-22.10 or R-22.11 is removed. It does not cover a permission write being parked or discarded, several relationships held on one row, or a type passing to another owner.
  - **A revoke that does not finish leaves the person without access while the owning service still says they have it,** until R-22.10's second grant lands. If the owning service crashes at that moment, its note of the revoke puts it right when it starts again. Until then the person has less access than they should, which is the safe direction.
  - **The write path takes five rules, each with a clause a model found necessary, to be safe.** A simpler shape exists: the owning service commits the change with an event, and the users service applies events in order. It has no second path and no failed-revoke gap. But a revoke then waits on the event pipeline, so S-3 would hold only while the pipeline is healthy, and a stuck pipeline would leave access in place. The owner ruled for R-22.7 on 20 Nov 2026, which closed Linear issue OUT-5. R-22.17 keeps the path out of every service.
  - **OpenFGA cannot limit a client to reading.** A preshared key gives full access to the store. Scoped access exists only as an experimental feature that needs OIDC and is not recommended for production ([OpenFGA access control](https://openfga.dev/docs/getting-started/setup-openfga/access-control)). R-22.6 is therefore kept by lint, not by OpenFGA (ADR 0029, R-29.10).
  - R-22.14 leans on OpenFGA's limits: a list of objects stops at 1000 results and three seconds by default, and a batch check takes 50 checks ([OpenFGA configuration](https://openfga.dev/docs/getting-started/setup-openfga/configuration)). That is why it lists floors and projects, which are few, and never files, which are many.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-22.1 | R-22.1, R-22.2, R-22.6: no import of the OpenFGA client outside the chassis, and no use of OpenFGA's address or its key file outside it; no `.roles` or group comparison in service code; the chassis's check call has no parameter for a person, and its write call is exported to the users service only | Lint rules and a type test shipped by the chassis, on every pull request | Block |
| FF-22.2 | S-4, R-22.4: with OpenFGA stopped, a request that needs a check is refused | Conformance test, per service | Block |
| FF-22.3 | S-2, R-22.5: a check on an id that belongs to another tenant is refused without a call to OpenFGA | Conformance test, per service | Block |
| FF-22.4 | S-2, S-3, S-18, R-22.12: on a fixture with two neighbouring floors, a project and a person outside it, whose work holds strings found nowhere else, that person gets nothing of the project's or the other floor's from any route in the service's API document, and none of those strings in any response body, list or error; a member is refused within 5 seconds of a revoke; a report published from a personal floor becomes visible to its team floor and to nobody on the neighbouring one, and one published to the floor above both is seen from both; a thing of an application's own type, made inside the project, is refused to the outsider like the rest, and a member who does not manage the project cannot publish it, nor can a person hang a thing on a file they cannot see; a role an admin creates and gives to a person grants what it should with no change to the model, and stops granting it within the bound in S-3 when it is taken away (S-22) | Conformance test with real OpenFGA at its production settings, driven from the service's OpenAPI document, in every service that checks permissions, on every pull request. The routes driven are the running router's, and the test fails if they differ from the API document. A route for services acting as themselves is driven only to show that an undeclared caller is refused | Block |
| FF-22.5 | R-22.7 to R-22.11: with two operations at once on one relationship, under every interleaving of failure and late delivery, a person never has access the owning service says is revoked | `python docs/adr/evidence/models/grants_model.py` and `discard_model.py` beside it. Runnable now. Then a fault-injection test in the users service | Block |
| FF-22.6 | S-2: the authorization model, assembled from the core module and every service's module (ADR 0028, R-28.1), answers the product's worked examples correctly, among them work made in a project that sits on the Finance floor and is hidden from Finance staff outside the project | OpenFGA model tests (`fga model test`) holding the examples from the product definition, on every change to a module | Block |
| FF-22.7 | R-22.14: on a list where most rows are not visible to the caller, no row is returned that a check refuses, the rows checked for one page stay under the stated number, and following the cursors reaches every visible row | Integration test on the first such list, the file browser | Block |
| FF-22.8 | R-22.3, R-22.12, R-22.13, R-22.15, R-22.17: every cache OpenFGA offers is off in its config file, and each check and list the chassis makes asks for the strongest consistency and goes straight to OpenFGA's address; every grant and revoke in the test leaves one audit record naming the person, or the service where no person asked; no service other than the users service has a route or a consumer that writes a relationship; no service asks the users service to write a relationship except through the chassis's one operation | Script over the release set, a lint rule, and the users service's integration test | Block |

### Rules with no check

- R-22.16 names an exception. The protocol it points to is checked by FF-22.5.

### Open questions

- Deleting a floor, a project or a person that other services keep things under. It would have to stop new things being added, and then either wait until nothing is kept there or move what is. R-22.7 leaves it out of the first release, so no operation there spans two services (ADR 0009, R-09.12).
- When the users service learns who owns a new type. A grant for a type whose owner it does not yet know would be skipped under R-22.6, and lost. Either the table reaches it before any service that uses the type starts, or such a write is parked.
- Whether R-22.6 is enforced by a proxy in front of OpenFGA, or stays with lint while every service is first-party (ADR 0029, R-29.10).
- The authorization model's core module: the types and relations for the tenant, people, floors and projects, which service owns each, and how a floor comes to have an application. It depends on product questions still open in the product definition, and is settled with the domain boundaries. Artifacts, files and markings are types of the services that own them, each in that service's module.
- Whether a marking can hide a piece of work or only labels it. If it hides, it is one more container in R-22.14's first step. It also has to be modelled so that adding it never narrows access by a grant: either as a narrower home, or with the marking put on by the revoke path of R-22.7, because ADR 0015, R-15.6 allows no exclusion in a module.

### Revisit when

- Applications written by other people call the platform. Lint is no longer enough for R-22.6.
- Permission checks dominate request time. Weigh the check cache against R-22.12 and S-3.
