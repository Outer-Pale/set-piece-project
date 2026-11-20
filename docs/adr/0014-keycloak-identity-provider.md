# ADR 0014 · Keycloak as the identity provider

## Status

- **Status:** Accepted, 20 Nov 2026. R-14.6 is the owner's ruling of 20 Nov 2026: the platform creates no accounts, and a deployment signs people in through the organisation's directory.
- **Level:** Architecture
- **Serves:** S-16, S-19, S-20 · **Within:** C-2, C-3
- **Reversal cost:** Medium to high. Services never talk to the identity provider (ADR 0012), but user accounts, sign-in screens and client registrations live in it and would have to be moved, and its subject id is the person's id in every service's data (R-14.6, ADR 0012, R-12.2), so a move has to carry those ids over unchanged.
- **Chassis records affected:** none. It is chassis ADR 0006, part 6.1.

## Context

People and clients sign in through OAuth 2 and OpenID Connect (ADR 0012). Something has to hold the accounts, run the sign-in and issue the tokens. Writing that is a well-known way to create security faults, so it is adopted, not built.

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| **Keycloak** | Sign-in, password rules, multi-factor sign-in, social sign-in and account recovery ready-made. Open source, self-hosted, foundation-governed. Standard access tokens. Can hold several organisations | A large JVM product with its own configuration, upgrades and security notices |
| A lighter self-hosted provider, such as Zitadel or Authentik | Smaller footprint | Less widely used; fewer answers to find |
| A hosted provider | Nothing to run | Accounts leave the operator's host |
| The organisation's own directory, Microsoft Entra ID, reached with no Keycloak between | One product fewer, and about half a gibibyte back | `edge-auth` and every deployment would be tied to one directory product, and a bench or a demonstration would need a tenant in it. Set aside: Keycloak stays between, so the platform speaks one protocol to one place whatever stands behind it |

## Decision

**Keycloak is the identity provider the platform talks to.** It runs sign-in and issues the tokens that `edge-auth` validates. In a deployment it hands sign-in to the organisation's own directory, Microsoft Entra ID, and holds no password for a person. On a development bench or a demonstration it holds the accounts itself.

### Rules

| ID | Rule |
|---|---|
| R-14.1 | `edge-auth` is the only service that talks to Keycloak, and only for sign-in. Apply, on the host, is the only other thing that does (ADR 0028). A person signing in is sent to Keycloak's own pages, which the gateway serves on a host name of their own (ADR 0006, R-06.11). No other service reads its tokens (ADRs 0012 and 0027) |
| R-14.2 | Keycloak runs in production mode with its own database on the shared Postgres server (ADR 0004) |
| R-14.3 | Realm, client and role configuration is kept as files in the repository and applied by the release step. A change made only in the admin console is drift. The realm lets nobody register themselves, change their own username or email, or reset a forgotten password by themselves; it allows no sign-in that skips Keycloak's pages; and it slows repeated wrong passwords. In a deployment the realm has one identity provider, the organisation's directory, and offers no local password (R-14.6). It takes sign-ins from the organisation's own tenant of that directory and from no other. It knows a person by the id the directory gives them and never by an email address, so it never joins a new arrival to an account that already exists, and it asks a new arrival nothing; how to reach the directory is one of the host's inputs, and the secret for it one of the host's credentials (ADR 0028, R-28.4). `edge-auth`'s client is confidential, uses the code flow only, with a proof key, and has one exact address to return to. Keycloak's public host name is fixed in its configuration and never taken from a request, it trusts forwarded headers from the gateway only, and `edge-auth` reaches it at a back-channel address on the identity network |
| R-14.4 | Keycloak's admin console and admin API are not routed by the gateway, and Keycloak is on a network that only the gateway, `edge-auth` and its database join, with apply's short-lived step containers while they run (ADR 0029, R-29.1) |
| R-14.5 | The platform's own data about a person lives in the users service, keyed by Keycloak's subject id. Keycloak holds credentials and sign-in settings, not the platform's people model |
| R-14.6 | **The platform creates no accounts and issues no passwords.** In a deployment, Keycloak hands sign-in to the organisation's own directory, Microsoft Entra ID: who may sign in, and with what, is the directory's to say. On a development bench or a demonstration there is no directory, and the operator makes accounts with Keycloak's own admin command, run inside its container from the host's shell (ADR 0003, R-03.12), since its console has no route (R-14.4). A person exists in the platform from their first sign-in. At each sign-in `edge-auth` publishes an event that carries the person's id, the id the directory knows them by, and the name and address the directory gave, marked as personal data (ADR 0025, R-25.10). It is a notification that a sign-in happened, not the state of a person (ADR 0025, R-25.7): `edge-auth` keeps no record of people and serves no snapshot of them. The users service reads it as a consumer of history (ADR 0007, R-07.7), makes the person's record from the first, and takes a name or an address from a later one only when that sign-in is newer than the last it applied. The id is Keycloak's subject id, and it is the person's id everywhere (R-14.5), so nobody can be given a floor or a role before they have signed in once. A person is stopped in the directory, or in Keycloak on a bench. The users service removes nobody, since other services may keep things in a person's name (ADR 0022, R-22.7) |

## Consequences

- **Positive:**
  - Sign-in comes ready-made, and the platform speaks to one place whatever directory stands behind it.
  - It speaks standard protocols, so replacing it later does not change how services work.
  - Measured: 539 MiB under a 1 GiB limit, healthy on Postgres 18, idle (`evidence/capacity-spike/results.md`).
- **Negative:**
  - A heavy container. Keycloak's own guidance is at least 750 MB, with 2 GB recommended for small production deployments ([Keycloak containers](https://www.keycloak.org/server/containers)); the spike ran it at 1 GB, idle.
  - Sign-in depends on it. When it is down, nobody new can sign in, though requests carrying a still-valid session keep working for at most five minutes more (ADR 0027, R-27.8).
  - It has no setting for reading a secret from a file of its own. Its database password is given through its config file, mounted as a secret, which was tested (ADR 0013, R-13.6).
  - R-14.5 draws a line that the product has not yet filled in: what a person, a persona, a work role and an identity each are.
  - Sign-in in a deployment depends on the organisation's directory being reachable from the host, as well as on Keycloak.
  - A person stopped in the directory keeps a session they already have until it ends, because Keycloak does not ask the directory again once someone is signed in. How soon that has to be is an open question.
  - Nobody can be given a floor or a role before their first sign-in, because the platform does not know them until then.
  - A bench and a demonstration use local accounts, so the path through the directory is first exercised in a deployment unless a test directory is set up.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-14.1 | S-20, R-14.1, R-14.6: no import of a Keycloak client and no Keycloak address in any service other than `edge-auth`; `edge-auth` has no route and no credential that creates, changes or removes an account; a person who signs in for the first time has a record in the users service, under the id every other service sees, a second sign-in makes no second record, and a sign-in event that is delivered late puts back no older name; in a realm set up for a deployment a person has no local password and signs in only through the directory, and a person from another tenant of the directory, or one whose address matches an existing account, is given nobody else's id; a person disabled in Keycloak is refused within five minutes | Lint rule and a pattern scan on every pull request; an integration test on `edge-auth` and the users service against real Keycloak, with a stand-in for the directory | Block |
| FF-14.2 | R-14.3, R-14.5: exporting the running realm gives the committed realm files, ignoring generated ids and secrets; the realm files define no attribute beyond credentials and sign-in settings; registration, self-service changes of username and email, self-service reset of a forgotten password, and sign-in without Keycloak's pages are off; the guard against repeated wrong passwords is on; a deployment's realm has the directory as its one identity provider and offers no local password; `edge-auth`'s client is confidential, allows the code flow only, requires a proof key and has one exact redirect address; Keycloak's host name is fixed, and a request with another host name gets no address built from it | Script against the Compose stack, on every release | Block the release |
| FF-14.3 | R-14.4: Keycloak publishes no port, is on no network that any service but `edge-auth` joins, and the gateway has no route to its admin paths or to the realm that holds its administrators | `scripts/compose-policy.mjs` (FF-29.1), which refuses any container on the identity network but the gateway, `edge-auth`, Keycloak, Postgres itself, and a step of apply, known by its name, and a check on the generated gateway file. The route check is run now by `evidence/capacity-spike/run-tests.sh`, section 6 | Block |
| FF-14.4 | R-14.2: Keycloak's start command is `start`, not `start-dev`, and its database is Postgres | Script over the Compose files | Block |

### Open questions

- How soon a person stopped in the directory loses a session they already have (R-14.6), and whether Keycloak can be made to ask the directory again.
- Whether anything about a person beyond their name and address is taken from the directory, such as the groups they are in. Floors and roles are the platform's own for now (ADR 0022).

### Revisit when

- The host cannot carry it. A lighter provider that speaks the same protocols is a contained change if it can be given the same subject ids, because only the edge talks to it; if it cannot, every service's data names people by ids that would have to be rewritten.
