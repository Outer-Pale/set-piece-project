# ADR 0019 · GrowthBook for feature flags

## Status

- **Status:** Accepted, 20 Nov 2026
- **Level:** Architecture
- **Serves:** none. No scenario on `scenarios.md` needs gradual rollout or experiments · **Within:** C-2, C-3
- **Reversal cost:** Low to medium, as long as services reach flags through the chassis and never import GrowthBook themselves.
- **Chassis records affected:** an addition. No chassis record covers feature flags.

## Context

A feature flag lets code be deployed switched off and turned on later, for everyone or for some people, without a new release. The choices range from a boolean in a config file to a product with a screen, gradual rollout and experiments.

### Options considered

| Option | What it gives | What it costs |
|---|---|---|
| Settings in the config file (ADR 0013), read at start-up | On and off per service, changed by editing a file and restarting the service | Nothing new to run. No screen, no rollout to a share of people, no experiments |
| **GrowthBook, self-hosted** | A screen for toggling, rollout to a percentage, targeting by attributes, experiments with measured results. MIT licence, apart from its enterprise directories | Its own container, and **MongoDB** for its data: a second database product on the host. No Postgres option ([self-hosting](https://docs.growthbook.io/self-host)) |
| Another flag product on Postgres, such as Unleash | A screen and rollout, with no second database product | Not tried. The owner's ruling names GrowthBook; this is the first thing to weigh if MongoDB's memory has to be given back |

## Decision

**GrowthBook, self-hosted, is the feature-flag system.**

### Rules

| ID | Rule |
|---|---|
| R-19.1 | Services ask the chassis for a flag. No service imports the GrowthBook library |
| R-19.2 | A flag is evaluated inside the service from a cached copy of the definitions. A flag check makes no network call and never fails a request: with no definitions, the default written in code is used |
| R-19.3 | The chassis refreshes the cached definitions on a stated interval. Without one, a service keeps the definitions it started with until it restarts |
| R-19.4 | A flag is not a permission. Who may do something is decided by OpenFGA (ADR 0022), never by a flag |
| R-19.5 | A flag holds no secret, and no personal data is sent to GrowthBook. The tenant and the opaque person id are the only attributes a flag may target |
| R-19.6 | Every flag has an owner and a removal date when it is created |
| R-19.7 | GrowthBook and MongoDB are not on any request path. If both are stopped, the platform keeps serving |

## Consequences

- **Positive:**
  - Flags can be changed from a screen, without editing files or redeploying.
  - Gradual rollout and experiments are available when wanted.
- **Negative:**
  - **The heaviest optional part of the platform.** Measured: GrowthBook and MongoDB together used 0.8 to 1.0 GiB, about a fifth of all memory in use, with no flags defined (`evidence/capacity-spike/results.md`). GrowthBook's own guidance is 2 GB per instance ([production guide](https://docs.growthbook.io/self-host/production)), at which nine services fit; with Keycloak and Kafka at their vendors' figures too, three do (ADR 0003).
  - GrowthBook's screens are guarded by its own sign-in, and whoever signs up first becomes its administrator. Apply has to take that place before anything else can reach the screens (ADR 0028, R-28.18). How it does so has not been worked out.
  - A second database product to back up, upgrade and secure, used by nothing else.
  - A second place, beside the config file, where a service's behaviour is set.
  - GrowthBook takes its secrets from the environment only. It is the one exception to ADR 0013, R-13.6.
  - Flags that are never removed pile up as dead branches.
- **Implementation note.** The SDK is `@growthbook/growthbook`, a plain library with no Fastify plugin. It loads definitions at start and evaluates in memory; refresh is by a polling interval, or by streaming, which needs GrowthBook's proxy ([Node SDK](https://docs.growthbook.io/lib/node)). The chassis wraps it once, as an optional part.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-19.1 | R-19.1: no import of `@growthbook/*` outside the chassis | Lint rule shipped by the chassis | Block |
| FF-19.2 | R-19.2, R-19.5, R-19.7: with GrowthBook and MongoDB stopped, a service starts, serves requests and answers flag checks from defaults; the attributes sent for targeting are the tenant and the opaque person id only | Conformance test, per service that uses flags | Block |
| FF-19.3 | R-19.3: a flag changed in GrowthBook is seen by a running service within the stated interval | Chassis integration test | Block |
| FF-19.4 | R-19.6: every flag in GrowthBook has an owner and a removal date, and none is past its date | Script against GrowthBook's API, run by apply's check subcommand on the host (ADR 0028, R-28.16) | Warn |
| FF-19.5 | R-19.4: no permission decision reads a flag | Review checklist: a tool cannot tell a rollout switch from an access rule | Review |

### Revisit when

- Only on-and-off flags are in use after the first services are built. The config file would do the job with nothing to run, and R-19.1 makes the change one chassis part.
- The host budget (ADR 0003, R-03.2) is short. This is the first gigabyte to give back.
