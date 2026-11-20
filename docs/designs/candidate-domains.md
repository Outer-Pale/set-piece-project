# Candidate domains and first services

* **Date:** 2026-11-20
* **Status:** A starting point for the next step, setting domain boundaries. Nothing here is decided. It was drafted while the master decision records in `docs/adr/` were reviewed, to check that they give enough to begin.

## What the records already fix

| Fixed by | What it means for boundaries |
|---|---|
| ADR 0001, R-01.5 | A service, or a split inside a domain, has to name a force: a security boundary, a different scaling profile, failure isolation, or a separate domain language |
| ADR 0003, R-03.2 | At most ten services in the first release, platform and application together, at an assumed 256 MiB each |
| ADR 0001, R-01.8 | An application is services from the same template plus one package of screens, in its own repository |
| ADR 0026 | A platform service, never an application, owns every stored file. Where the file is placed, its home and the floors it is published to, is held there and is the only source of who can see it, so publishing a file is that service's operation |
| ADR 0028, R-28.1 and R-28.2 | Each service brings the permission types for its own kinds of thing, as a module of the authorization model. The core module, with the tenant, people, roles, floors and projects, is the platform's, and names the one service that owns each of those types and so may ask for writes on it |
| ADR 0014, R-14.6 | The platform creates no accounts. A person exists from their first sign-in, under the id Keycloak gives, so nothing names a person before then |
| ADR 0029, R-29.4 and ADR 0015 | A service declares each route and command it calls on another, so a boundary drawn between two services is also a list of what crosses it |
| ADR 0022 (OUT-5, ruled) | The users service owns people, roles and membership, is the only writer to OpenFGA, and is in the first release |
| ADRs 0012, 0027, 0029 | `edge-auth` checks every caller and holds browser sessions. A service calls another as itself |

## Candidates

Drawn from the product definition's day-one list: floors, artifacts and projects, with roles, markings and areas.

| Candidate | Owns | Force | First journey (S-1) needs it? |
|---|---|---|---|
| `edge-auth` | Sessions; signing keys; which service may call which | Security boundary. On every request | Yes |
| Users | People, admin-created roles and membership; the relationships in OpenFGA and their versions, as the only writer by rule, though not yet by enforcement (ADR 0029, R-29.10) | Security boundary | Yes |
| Files and artifacts | Stored files, their bytes, their place on a floor or in a project, and their path from a personal floor to a team floor to a floor above | Different scaling profile: it proxies every byte. Owns the file volume alone | Yes. S-18 too |
| Organisation | The floor hierarchy and what sits where. It may fold into Users, which already holds who sits on which floor | Separate language: it is the picture of the organisation that everything else points at | Yes, for one team floor to exist, unless Users holds the floors |
| Projects | Projects and who is in them; intent, later | Separate language: joint work and who is in it | No. S-2, project privacy, needs it |
| Library (application) | What the library adds to a finished file: its own listing and upload screen | An application, so separate by rule | Yes |
| Notifications | What the shell's notification bar shows | None found yet | No |
| Audit | A queryable store built from the audit topics | Different retention and access | No |

That is five services for S-1 and S-18, or four if Users holds the floors, and one more with Projects, of a budget of ten.

Artifacts sit with Files here because ADR 0026, R-26.6 makes publishing one service's operation as long as what is published is a file. Split them, and publishing changes two services and becomes a saga, which nothing else in the first release needs (ADR 0009, R-09.12).

## Boundary questions the records leave to this step

1. **Is an artifact the same thing as a file?** The product definition asks whether the library is the same as Artifacts. If an artifact is a file with a state and a place, one service holds both. If an artifact is something richer, with several files and a history, it wants a service of its own, and publishing becomes a saga.
2. **Are projects their own service?** They are separate above because their rule for who sees what is different: a project decides who sees its work; a floor shows its work to itself and below. If that is not force enough under R-01.5, they join Organisation or Files. Marking a project complete when its final output is published must not become a saga (ADR 0009, R-09.12): it is a separate request by whoever manages the project, or a state worked out from a read model.
3. **Where do markings and areas live?** As attributes of a piece of work, they belong with Files and artifacts. If a marking can hide a piece of work, it also becomes a relationship in OpenFGA and a container in the permission-filtered list (ADR 0022, R-22.14).
4. **Does the floor hierarchy belong with people?** It is separate above, and who sits on which floor is already in Users. Whichever service first owns the floor type keeps it (ADR 0028, open questions). Floors change rarely and are read constantly, mostly through OpenFGA.
5. **What serves the file browser?** The Files service itself, or a read model in another service. It is the first list that is both paged and filtered by permission.
6. **Where do the four words for a person live?** Person, persona, work role and identity. Keycloak holds credentials only (ADR 0014, R-14.5); the rest is the users service's, once the product says what each word means.
7. **How does a project release its work?** The product expects a privacy rule for it and has not designed one. Until it does, only whoever manages a project publishes its work, and project work is neither shared with one person nor copied to a personal floor (ADR 0026, R-26.6).
8. **How is the structure set up?** No scenario yet covers an admin making a floor, seating a person on it, or a project inviting a person or a part of the structure. Inviting a floor into a project shapes the core module of the authorization model. The scenario is written with the boundaries.

## The first three to scope

For a walking skeleton of S-1 that exercises the riskiest rules:

1. **`edge-auth`**: sign-in through Keycloak, the session cookie, the internal token, and the gateway's script against the real thing instead of a stand-in.
2. **Users**: people from their first sign-in, roles and membership, and the write path in ADR 0022 against real OpenFGA, with a first authorization model holding one organisation floor, one team floor and one person. It is the least settled part of the design.
3. **Files**: upload, the relationship that makes a file visible, a permission-checked download, and the outbox to Kafka through Debezium.

The library application follows. The skeleton's one floor is seeded, and a seeded floor needs a service allowed to write its relationships (ADR 0022, R-22.6): the users service by default, since whichever service first owns the floor type keeps it.
