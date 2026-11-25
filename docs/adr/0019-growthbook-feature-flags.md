# ADR 0019 · GrowthBook for feature flags

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry, after I advised starting with flags in the config file.
- **Reversal cost:** Low to medium, if services reach flags through the chassis and never import GrowthBook themselves. Each flag check in service code would otherwise have to be rewritten.

## Context

A feature flag lets code be deployed switched off and turned on later, for everyone or for some people, without a new release. The choices range from a boolean in a config file to a product with a screen, gradual rollout and experiments.

### Options considered

| Option | What you get | What it costs |
|---|---|---|
| Reloadable settings in the YAML config file (ADR 0013) | On and off per service, changed by editing a file. The chassis already re-reads settings marked reloadable | Nothing new to run. No screen, no rollout to a share of users, no experiments |
| **GrowthBook, self-hosted** | A screen for toggling, rollout to a percentage, targeting by attributes, experiments with measured results. Open source, MIT | Its own container, and **a MongoDB instance** for its data: a second database product on the host, beside Postgres |

## Decision

**GrowthBook, self-hosted, is the feature-flag system.**

## Consequences

- **Positive:**
  - Flags can be changed from a screen, without editing files or redeploying.
  - Gradual rollout and experiments are available when wanted.
  - Flag definitions are evaluated inside each service from a cached copy, so a flag check does not make a network call per request.
- **Negative:**
  - **Two more containers, one of them MongoDB.** That is a second database to back up, upgrade and secure.
  - Flags become a second place, beside the config file, where a service's behaviour is set. "Why is this on?" now has two places to look.
  - Flags that are never removed pile up as dead branches in the code.
- **Against the chassis records:** an addition. No chassis record covers feature flags, so nothing is reversed. It needs a new, small chassis piece.

### How it is used with Fastify

- **There is no official Fastify plugin for GrowthBook.** Its SDK is a plain library, `@growthbook/growthbook` (version 2.2.0, published 18 Nov 2026, MIT).
- **The chassis wraps it once**, as an optional part, and gives each request a flags object. Services ask the chassis for a flag and never import the GrowthBook library. That is what keeps the reversal cost low.
- **An open choice, for when it is built:** putting OpenFeature in front. OpenFeature is a vendor-neutral flag interface (`@openfeature/server-sdk`), so the product behind it can change without touching services. The GrowthBook provider for it was last released in Jan 2025 at version 0.1.2, so it may lag behind the SDK. Wrapping the SDK directly in the chassis gives the same protection with one fewer dependency.

### Rules that follow

- **A flag check never fails a request.** If GrowthBook cannot be reached, the service uses its cached definitions, and a default written in code if it has none.
- **A flag is not a permission.** Who may do something is decided by the permissions service, never by a flag.
- **A flag holds no secret.**
- **The tenant and the opaque person id are the attributes** a flag may target. No personal data is sent to GrowthBook.
- **Each flag has an owner and a removal date** when it is created.

### To confirm before building on it

- That the host can carry GrowthBook and MongoDB with Postgres, Kong, Kafka, Kafka Connect, Keycloak, the Collector and the metric store.

### Revisit when

- Only on-and-off flags are being used after the first services are built. The config file would then do the job with nothing to run.
