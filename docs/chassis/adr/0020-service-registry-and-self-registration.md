# ADR 0020 · Service registry and self registration

> **Superseded by** master ADRs 0007, 0010 and 0015, in part. Recorded 25 Nov 2026, in E01 build step 0.
>
> - **No longer stands:** the registry and self registration (20.2 to 20.5): Kubernetes Services, pod names, the controller and the deployer's service account.
> - **Replaced by:** master ADR 0015: no registry; Compose names are the addresses, and each service's declarations are a generated file. Master ADRs 0007 and 0010: Kafka users, topics and connectors are generated from the declarations.
> - **Still stands:** 20.1, the declarations format.
> - **Read with:** the E01 design checkpoint, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, sections 1.2 and 4.10. Where this record and the checkpoint differ, the checkpoint wins.

## Status

- **Status:** Proposed, 18 Nov 2026. Harry ruled the pattern on 18 Nov: a service registry, filled by self registration (20.2), with callers using the Kubernetes Service address the registry gives (20.3). The rest of this record is proposed for his ruling: the registry's contents (20.1), when declarations are registered (20.4) and behaviour when it is down (20.5).
- **Flagged for rework:** 19 Nov 2026. Master ADR 0003 (`docs/adr/`) chose Docker Compose over Kubernetes. It relies on Kubernetes Services, pod names, a controller and the deployer's service account. Addresses by service name still work on Compose; the rest needs a new design. Not yet reworked: the text below still describes Kubernetes. Also, master ADR 0007 chose Apache Kafka: broker users and topics are generated in Kafka's terms. Also, master ADR 0010 chose Debezium: registering a service's connector joins what is generated from its declarations. **Also, master ADR 0015 (20 Nov) withdraws the registry service and self registration.** There is no registry: services are found by name, and declarations are generated files. Part 20.1, the declarations document, stands as the file's format. The rules on registration, heartbeats and start-up no longer apply.
- **Amended:** 19 Nov 2026, to follow ADR 0023 (accepted in drafting, 19 Nov): the `events` declarations gain each published type's payload kind.
- **Amended:** 19 Nov 2026, by Harry's rulings on the second design review: R2, the declarations gain a `commands` section.
- **Amended:** 19 Nov 2026, by Harry's rulings on the independent review: I11, the registration job uses the deployer's identity and a controller turns declarations into infrastructure; I15, the declarations gain a version and five sections; I19, a service's address comes from its name, and the hash check runs only before first readiness.
- **Batch:** 5 (cross-cutting, from the 18 Nov review)
- **Chassis package:** `@outer-pale/chassis-core` (the registration client). The registry itself is a platform service in Setpiece.
- **Reversal cost:**
  - **High for the shape of a registration**, because every service writes it and every deploy-time tool reads it.
  - Medium for how callers find instances, because only the chassis client and the edge do the lookup.

## Context

The 18 Nov review found that the records rely on things a service *declares*, but no record says where those declarations live once the app manifest (ADR 0017) was removed (finding M1):

| Record | Needs to know, per service |
|---|---|
| ADR 0008 | The relations it checks and their sensitivity (Z-2), and its model module (M-2, M-3) |
| ADR 0009, ADR 0016 | Each route's timeout and limits, for the edge |
| ADR 0011 | The subjects it publishes and the streams it subscribes to, to generate NATS permissions; stream retention |
| ADR 0016 | Its declared egress hosts, and the dependencies `/readyz` checks |
| ADR 0018 | That code and declarations agree |
| ADR 0006 | Which services it may call, for audience-restricted tokens (ADR 0022) |

Harry's direction (18 Nov 2026) is the Service Registry pattern with Self Registration: "Implement a service registry, which is a database of services, their instances and their locations. Service instances are registered with the service registry on startup and deregistered on shutdown. Client of the service and/or routers query the service registry to find the available instances of a service" ([Service registry](https://microservices.io/patterns/service-registry.html); [Self registration](https://microservices.io/patterns/self-registration.html)).

Two facts shape the details:

- **Kubernetes already keeps a registry of instances.** A Service and its EndpointSlices list the ready pods of a workload, kept up to date by the platform from the readiness probe (ADR 0016), and cluster DNS resolves the Service name ([Kubernetes Services](https://kubernetes.io/docs/concepts/services-networking/service/); [EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/)). microservices.io calls this arrangement [3rd party registration](https://microservices.io/patterns/3rd-party-registration.html) with [server-side discovery](https://microservices.io/patterns/server-side-discovery.html). A second record of instance health can disagree with the first.
- **Some readers need a service's declarations before its first instance starts.** A service cannot connect to NATS until its permissions exist (ADR 0011), cannot check a relation until the model holds its types (ADR 0008 M-3), and cannot call out until its egress is allowed (ADR 0016). Registration at startup is too late for these.

### Decision drivers

1. One place answers "which services exist, at which version, and what do they declare"
2. Declarations are written once, in `defineService`, and never copied by hand into a chart
3. The registry is not a new single point of failure on the request path
4. A service can register only itself
5. No second, conflicting source of truth for whether an instance is healthy

## Decision

### 20.1 What the registry holds

A platform service, `registry`, built on the chassis, with its own database (ADR 0010). Its domain is the catalogue of services. It holds three kinds of record:

| Record | Fields | Written by |
|---|---|---|
| Service | Name, owner (platform or an application), the Kubernetes Service address | The first registration of a version |
| Service version | Version, chassis version, a hash of the declarations, and the **declarations document** | See 20.4 |
| Instance | Instance id (the pod name), address and port, version, started at, last heartbeat | The instance itself (20.2) |

The **declarations document** is the JSON form of what a service passes to `defineService` (ADR 0004, 4.3). This record fixes its contents:

| Section | Contents | Read by |
|---|---|---|
| `api` | The OpenAPI document reference, and per route: path, method, timeout, `public`, `idempotent` | The edge (ADR 0006, ADR 0009 9.6) |
| `events` | Types published and subscribed, with schema references and stream retention. Each published type states its kind, `notification` or `state` (ADR 0023, P-1) | NATS permissions and streams (ADR 0011) |
| `commands` | The commands the service accepts, and the targets it sends commands to | NATS permissions and command streams (ADR 0011) |
| `authz` | Relations checked, each with its sensitivity; the model module reference | The model Job (ADR 0008 M-3) |
| `egress` | Hosts the service may call | The outbound client and the network policy (ADR 0016) |
| `calls` | Other services it calls | Token audiences (ADR 0022) |
| `uses` | Dependencies (database, NATS, OpenFGA, workflows) | Readiness (ADR 0016), the chart |
| `config` | The config JSON Schema (ADR 0014, K-4) | The chart and CI |
| `aggregates` | Aggregate type names, and which data the service marks sensitive (ADR 0023, ADR 0025) | The audit service, CI |
| `views` | Each view: its source service and events, and how stale it may be (ADR 0023) | The registry's check that the source publishes `state` events; alerting |
| `sagas` | Declared sagas and jobs (ADR 0013) | Operators |
| `subscriptions` | For each subscription and job, whose authority it uses: `actsFor` (ADR 0021, 21.3) | The chassis at start-up |
| `callers` | For each route, whether a person, a service or both may call it (ADR 0022, P-5) | The chassis, the edge |

The document carries a `schemaVersion`, so its shape can change without breaking older services (ruled 19 Nov, I15). The five sections from `aggregates` to `callers` were added on the same day, because other records already required them.

`chassis declarations export` prints the document from the service's code, so it is never written by hand.

### 20.2 How instances register

**Decided (Harry): self registration.** The options, for the record:

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. Self registration: each instance registers itself through the chassis** | The instance knows its own version and declarations. No extra component watches the cluster. Works the same outside Kubernetes | Couples every service to the registry. A crashed instance cannot deregister, so heartbeats and expiry are needed |
| B. 3rd party registration: a registrar watches Kubernetes and registers instances | Services stay unaware of the registry. Kubernetes already knows when a pod is ready | A registrar to build and run. It cannot see declarations, only pods |
| C. No registry: Kubernetes Services only | Nothing to build | Leaves finding M1 open: nothing holds declarations |

Rules (proposed):

| Rule | Detail |
|---|---|
| G-1 | The chassis registers the instance once `/startupz` passes, and before `/readyz` first succeeds. Services write no registration code |
| G-2 | The instance sends a heartbeat every 10 s. The registry drops an instance after 30 s without one |
| G-3 | On SIGTERM the instance deregisters as the first step of the drain (ADR 0016, 16.2) |
| G-4 | Registration is authenticated with the service's own token (ADR 0006). The registry accepts a registration only for the caller's own service name **The deploy-time job (20.4) is different:** it authenticates with the deployer's identity, the Kubernetes service account of the release, not with a service token. A new service therefore needs nothing registered before its first registration (ruled 19 Nov, I11) |
| G-5 | The instance sends the hash of its declarations. If it differs from the hash registered for that version, startup fails. The check runs only before the instance first becomes ready. A mismatch found later raises an alert and does not stop a serving instance (ruled 19 Nov, I19). This is ADR 0018's "code and declarations agree" check, made at run time |

### 20.3 How callers find a service

Harry's direction allows clients, routers or both to query the registry. The options:

| Option | Benefits | Drawbacks |
|---|---|---|
| A. Client-side discovery: the chassis client asks the registry for instances and picks one | The registry is the only source. Per-instance choices (version pinning, canaries) become possible ([client-side discovery](https://microservices.io/patterns/client-side-discovery.html)) | The registry, or a cache of it, sits on every call. Instance health is now tracked twice, by heartbeats and by Kubernetes readiness, and the two can disagree. The chassis client must do load balancing itself |
| **B. The registry gives the service's address, which is its Kubernetes Service name. Kubernetes picks the instance** | One source of truth for instance health (readiness, ADR 0016). No load balancing in the chassis. A registry outage does not stop calls between services | Callers do not choose instances. Instance records in the registry are for operators and audit, not for routing |
| C. Both: routers use A, services use B | Flexible | Two behaviours to test |

**Decided (Harry, 18 Nov 2026): B.** The chassis client derives a target's address from its service name by the Kubernetes convention and calls it; no registry lookup is on the call path (ruled 19 Nov, I19). The edge reads routes and timeouts from the registry's declarations. Instance records are kept, as Harry's direction requires, and answer "what is running, where, at which version". They are not used to route. This keeps driver 3 and driver 5.

### 20.4 When declarations are registered

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. The service *version* is registered at deploy time, from the exported declarations. *Instances* register at startup** | NATS permissions, the model and egress rules exist before the first instance starts. Instances still self-register, as ruled | Two registration moments. The deploy step is a kind of 3rd party registration for versions |
| B. Everything at startup. Platform controllers then build permissions from the registry, and the instance waits in startup until they exist | One moment. Pure self registration | A new instance of a new service cannot reach the registry's dependants until controllers catch up. Startup time depends on other components. Controllers to build |

**Proposed: A.** The service's chart runs a Job before the rollout that posts the exported declarations for the new version. The registry stores them, and the readers in 20.1 are driven from there. Each instance then registers itself and proves it matches (G-5).

**Ruled 19 Nov (I11), whichever option is chosen:** a small platform controller watches the registry and creates what the declarations call for: broker users and streams, edge routes, network policy, the permission model and token audiences. A chart cannot do this, because it cannot read the registry when it renders. The registry and the core platform services are installed first, with their own declarations supplied by the platform release.

### 20.5 When the registry is down

| Rule | Detail |
|---|---|
| G-6 | The registry is not on the request path. Calls between services do not use the registry at all: the address comes from the service's name (20.3), so they continue when it is unreachable |
| G-7 | An instance that cannot register keeps retrying with backoff, logs a stable event code, and still becomes ready. A failed registration is an alert, not an outage |
| G-8 | The registry runs at least two replicas, like every service on every request's start-up path |

G-7 is an exception to ADR 0004 4.3 ("a missing required dependency stops startup"). It is deliberate: otherwise a registry outage would stop every service from restarting.

## Consequences

- **Positive:**
  - Finding M1 is closed: declarations have one home, one format and one export.
  - Chart values, NATS permissions, model composition, edge routes and token audiences are generated from one document.
  - Operators can ask what is running, where and at which version.
- **Negative:**
  - One more platform service to build, run and secure, and it holds a map of the whole platform.
  - Under 20.3 B the instance list duplicates what Kubernetes already knows, and exists for visibility only.
  - Every service gains a start-up call and a heartbeat.
  - G-7 is a stated exception to fail-closed startup.
- **Changes to other records, if accepted:** ADR 0004 4.3 (the declarations are defined here); ADR 0008 M-3 and ADR 0011 Security (generated from the registry); ADR 0016 16.4 (egress list); ADR 0018 18.3 (the Declarations check). ADR 0017 stays removed: installing apps at run time is still open, but an app's declarations use this same document.

### Confirm in the walking skeleton

- A service that starts appears in the registry, and disappears within 30 s of being killed without a SIGTERM.
- A service cannot register under another service's name.
- An instance whose code declares an event the registered version does not is refused at startup.
- With the registry stopped, calls between two running services still succeed.
- NATS permissions and the edge route for a new service exist before its first pod starts.

### Revisit when

- Callers need to choose instances (canaries, version pinning). Move to 20.3 A.
- Apps are installed at run time. Decide whether 20.4 B is then needed for them.
- A second cluster or a non-Kubernetes target appears. The registry's addresses stop being Service names.
