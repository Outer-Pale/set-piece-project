# ADR 0014 · Keycloak as the identity provider

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry.
- **Reversal cost:** Medium to high. Services never talk to the identity provider, because the edge swaps its token for an internal one (ADR 0012). But user accounts, sign-in screens and client registrations live in it and would have to be moved.

## Context

People and clients sign in through OAuth 2 and OpenID Connect (ADR 0012). Something has to hold the accounts, run the sign-in, and issue the tokens. Writing that is a well-known way to create security faults, so it is bought or adopted, not built.

## Decision

**Keycloak is the identity provider.** It holds accounts, runs sign-in and issues the tokens that the gateway validates.

## Consequences

- **Positive:**
  - Sign-in, password rules, multi-factor sign-in, social sign-in and account recovery come ready-made.
  - Open source and self-hosted, so accounts stay on the platform's own host.
  - It speaks the standard protocols, so replacing it later does not change how services work.
- **Negative:**
  - **Another heavy container.** Keycloak runs on the JVM and needs its own database. On one host it joins Postgres, Kong, Kafka and Kafka Connect.
  - It is a large product with its own configuration, upgrades and security notices to follow.
  - Sign-in depends on it. When it is down, nobody new can sign in, though requests carrying a still-valid token keep working.
- **Against the chassis records:** no deviation. Chassis ADR 0006 (part 6.1) chose Keycloak, for being permissively licensed, governed by a foundation, able to hold several organisations, and able to issue tokens in the standard access-token form. Chassis ADR 0010 already gives Keycloak its own database on the shared Postgres server.
- **Fastify:**
  - **Services need nothing.** They never see Keycloak. The edge validates its token and issues an internal one (ADR 0012).
  - **One plugin may be useful later, for the web front end.** `@fastify/oauth2` (version 8.3.2, published Oct 2026) runs the browser sign-in flow, sending the person to Keycloak and handling the return. Chassis ADR 0006 leaves how the browser holds its session outside the chassis and suggests a small server-side helper for it. If that helper is a Fastify service, this plugin is the one to use. Nothing needs deciding now.

### To confirm before building on it

- That the host can carry Keycloak with everything else. A first measurement of memory with all the containers running would settle this for ADRs 0007 and 0010 as well.

### Revisit when

- The host cannot carry it. A lighter identity provider that speaks the same protocols would then be a contained change, because only the edge depends on it.

### Note, 25 December 2026

Harry was asked whether one new service may talk to Keycloak, and answered yes: one people service, and no other. It is an exception to "Services never talk to the identity provider" above. The edge still checks Keycloak's tokens and the web session helper still runs sign-in, as before.

The plan Harry approved the same day adds the limits. The people service reads the people in an organisation and, later, invites and deactivates them. It uses its own Keycloak client, limited to what it needs, and never the master admin password. Keycloak stays the only store of names, email addresses and passwords, and other services keep only a person's id.

The first customer has no Microsoft 365 or Google accounts (Harry, the same day), so the plan has Keycloak send the invitations and password resets. This note records the exception. It does not change the decision.
