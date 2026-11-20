# ADR 0015 · No service registry: discovery by name, declarations as generated files

## Status

- **Status:** Accepted, 20 Nov 2026. Replaces the ruling of 18 Nov 2026 for a registry with self registration.
- **Level:** Architecture
- **Serves:** S-9, S-10, S-11 · **Within:** C-2, C-3, C-6
- **Reversal cost:** Low to medium. The shape of a service's declarations is unchanged, so a registry service could be added later and filled from the same data.
- **Chassis records affected:** 0020 (the registry service and self registration are withdrawn; its declarations document stands as the file format). 0008, 0011, 0012, 0018, 0022 and 0023 read "declared" where they say "registered".

## Context

A [service registry](https://microservices.io/patterns/service-registry.html) does two jobs:

1. **Finding a running service:** where it is, and whether it is up.
2. **Knowing what each service declares:** its API, its events and commands, its permission types, the services it calls. Kafka topics, gateway routes, Debezium connectors and token audiences are generated from this.

The platform runs on one Compose host (ADR 0003), and the set of services is fixed at each release (C-6).

### Options considered

| Option | Job 1: finding | Job 2: declarations | Cost |
|---|---|---|---|
| **Compose names and generated files** | Compose resolves each service by its name | Each service exports its declarations at build time; the release step reads them | Nothing to run |
| The platform's own registry service | A list for operators | Held by the service; instances register at start-up | A service to build, run and keep available, on every service's start-up path |
| An off-the-shelf registry, such as Consul | Yes, built for many hosts | No | A container that repeats what Compose does |
| A proxy that watches Docker, such as Traefik | Yes | No | A second gateway beside Kong, with access to the Docker socket |

## Decision

- **There is no service registry.**
- **A service is found by its Compose service name.**
- **Each service's declarations are a generated file,** exported from its code at build time. The release step reads every service's file and generates what depends on them.

### Rules

| ID | Rule |
|---|---|
| R-15.1 | A service addresses another only by its service name, through the chassis client. No address, port or host name of another service appears in service code or config |
| R-15.2 | A service's declarations are generated from its code and committed. They name: its domain, the force that makes it a service (ADR 0001, R-01.5) and its API version; for each route and command, who may call it (anyone; a signed-in person through the gateway; the gateway only; services acting as themselves, by name or any that declares the call), whether a read of it is audited, and the request size and rate limits of its group; the messages it publishes, with each event type's kind of content (ADR 0025, R-25.7) and how long each topic is kept; which of its changes are accountable (ADR 0017, R-17.8); how long its outbox keeps rows; the messages it consumes, by type, or by kind from every service where it reads permission writes or audit records, which the release then expands into topics and access rules, so a new publisher changes nothing in the reader (S-9), with whether each consumer is sequential and how long its inbox remembers; its sagas; its permission types, each with its module of the authorization model (ADR 0028, R-28.1); its read models, with how stale each may be; the routes and commands it calls on other services, each by name, or every owner's snapshot route by kind for the users service (ADR 0022, R-22.8), with what it does when a breaker is open; the named volumes it owns (ADR 0026, R-26.2); its connection pool size and its memory limit |
| R-15.3 | Everything that depends on the declarations is generated from them by the release, and none of it is written by hand. ADR 0028, R-28.1 is the one list of what is generated, and R-28.2 of what is written by hand and applied with it |
| R-15.4 | A service does only what it declares. An undeclared call, event or permission type is refused at run time by the generated configuration (no route, no topic access, no token, no type in the authorization model, no entry in the table of who owns each type), and fails CI before that |
| R-15.5 | The set of services is fixed at release. Nothing registers at run time |
| R-15.6 | Generating a release fails on a conflict between declarations: two services publishing one event type, a consumer of an event nobody publishes, two services serving one outside path, two services declaring one permission type, a route for the gateway only in any service but `edge-auth`, a service name that holds the separator used in topic and role names, begins another's name, or is one of the hand-written names, or a module of the authorization model that reaches outside its service. A module defines its own types, and in their relations may refer to any type in the model, another service's included: a file's attachment can be seen by whoever can see the file. It may add a relation to another module's type only where that relation is worked out from ones the type already has, as OpenFGA's `extend type` allows. It never changes a relation that another module defined, and removing a type or relation that another module refers to fails the build. A module uses no exclusion and no condition, the core module included: adding a relationship must only ever widen access, because ADR 0022 orders its writes on that. A type that hangs from another service's thing, as an attachment does from a file, takes who may see it from that thing and adds no way of its own. No relation admits everyone, and a person is related straight to a thing only by the one relation that shares it for viewing; every other way in is through a floor, a project or a role of the core module |

## Consequences

- **Positive:**
  - One fewer service to build and run, and nothing on any start-up path.
  - Declarations are versioned with the code and visible as a difference between releases.
  - Generating a release is the single place where the pieces are joined, and where a mismatch is caught (R-15.6).
- **Negative:**
  - An application installed later cannot join without a new release.
  - No live list of instances. `docker compose ps` answers "what is running".
  - Applications live in their own repositories (ADR 0002), so a release must collect their files from there.
  - Everything generated depends on tooling that does not exist yet. ADR 0028 decides its shape.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-15.1 | R-15.2: regenerating a service's declarations gives the committed file | `chassis declarations export --check`, on every pull request | Block |
| FF-15.2 | R-15.3: regenerating the release set from the declarations gives the committed files | Generator with `--check` (FF-28.1), on every pull request | Block |
| FF-15.3 | R-15.6: the declarations of all services are consistent, and a name or a gateway-only route that R-15.6 forbids is refused; the permission types they declare are exactly the types in the assembled authorization model beyond the core; no module changes a relation another module defined; no module, the core included, uses an exclusion, a condition, a relation open to everyone, or an extension that takes relationships directly; a type that hangs from another service's thing has no viewing relation but that thing's; and a read model's check names the viewing relation the owner's module gives the thing, and no weaker one (ADR 0022, R-22.15) | The generator's validation, on every pull request | Block |
| FF-15.4 | R-15.1: no literal URL or host for another service in service code or config | Lint rule and a pattern scan, on every pull request | Block |
| FF-15.5 | R-15.4, R-15.5: a service publishing on a topic it did not declare, or calling a service it did not declare, is refused; nothing in a service registers itself at start-up | Conformance test against the generated configuration | Block |

### Revisit when

- Applications are installed at run time. A registry is needed then, and chassis ADR 0020 is the design to return to.
- The platform runs on more than one host.
