# ADR 0001 · Runtime and deployment target

> **Superseded by** master ADR 0003, in part. Recorded 25 Nov 2026, in E01 build step 0.
>
> - **No longer stands:** Kubernetes in every environment, and every part of this record that depends on it.
> - **Replaced by:** master ADR 0003: Docker Compose on one host.
> - **Still stands:** the runtime contract: one process, health routes, a config file, secrets as files, JSON logs to stdout, a read-only root and one port.
> - **Read with:** the E01 design checkpoint, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, sections 1.2 and 6. Where this record and the checkpoint differ, the checkpoint wins.

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet. Harry chose Kubernetes from day one, in every environment.
- **Flagged for rework:** 19 Nov 2026. Master ADR 0003 (`docs/adr/`) chose Docker Compose over Kubernetes. **This record's decision is reversed.** Kubernetes in every environment no longer stands. Its runtime contract is kept. Not yet reworked: the text below still describes Kubernetes.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: The runtime contract's Config row now follows ADR 0014 K-1 (it said environment variables), and the secret path is confirmed by ADR 0014 X-1. No decision changed.
- **Batch:** 1 (ground)
- **Reversal cost:** Medium for the platform, low for the chassis, provided the chassis follows the runtime contract below.

## Context

AUGUR is being rebuilt from a clean slate. Services built on the chassis need somewhere to run, and that choice shapes how health checks, secrets, config, egress control and app installation work.

Two AUGUR facts make this more than a hosting choice:

1. **AUGUR installs apps at run time.** Today an updater drives `docker compose` through a Docker-socket proxy so that it can start app containers. Whatever runs AUGUR needs an API the platform can call to create workloads, and the scope of that API is a security boundary.
2. **One organisation per deployment, run by an operator.** AUGUR ships releases on channels to deployments it does not host itself. The target has to be something an operator can install and upgrade. It cannot be an account only Harry owns.

### Decision drivers

1. Least privilege for whatever installs apps
2. Declared egress is enforceable, not advisory
3. Operating cost for one builder with agents
4. Startup, liveness, readiness and graceful shutdown handled natively
5. Secrets delivered as files, not environment variables (OWASP; see the research brief)
6. A path from one node to several without a rewrite
7. The same model in development, CI and production

### Options considered

#### A. Docker Compose on one host (today)

- **Benefits:**
  - The least to learn and run.
  - Docker itself says "the easiest way to deploy an application is to run it on a single server" ([Docker, Compose in production](https://docs.docker.com/compose/how-tos/production/)).
  - Secrets mount as files at `/run/secrets/<name>`, granted "on a per-service basis" ([Docker, Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/)).
- **Drawbacks:**
  - **Installing apps needs the Docker daemon.** Docker warns that "only trusted users should be allowed to control your Docker daemon", because control means unrestricted access to the host filesystem ([Docker security](https://docs.docker.com/engine/security/)). A socket proxy narrows that but doesn't remove it. The FD review found the updater could still EXEC and POST.
  - No native egress policy, so declared egress stays advisory unless AUGUR builds its own firewall layer.
  - Compose healthchecks have no separate liveness and readiness semantics. A failed check marks the container unhealthy; it does not restart it or take it out of rotation.
  - Single host only. Scaling out means Swarm, a separate and shrinking ecosystem.
- **Industry standard:** a common, defensible choice for small single-server products. It is not where multi-tenant platforms that install third-party workloads end up.

#### B. k3s (single server first, multi-node later)

- **Benefits:**
  - **App installs need only a namespace-scoped role.** "A Role always sets permissions within a particular namespace" ([Kubernetes RBAC](https://kubernetes.io/docs/reference/access-authn-authz/rbac/)). The installer can create workloads in `apps` and nothing else.
  - **Egress enforcement through NetworkPolicy**, which supports `Egress` rules. It needs a controller, and "creating a NetworkPolicy resource without a controller that implements it will have no effect" ([Kubernetes NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/)). k3s documents an embedded policy engine you can disable for another CNI ([k3s networking](https://docs.k3s.io/networking/basic-network-options)); confirm it is on in the spike. **Amended 17 Nov 2026:** core NetworkPolicy, including k3s's built-in controller, matches IPs and CIDRs only, not hostnames. **Egress by hostname is an open item**, deferred with the app manifest (ADR 0017, removed). The two candidates are default-deny NetworkPolicy plus an egress proxy with a per-service allowlist, or Cilium as the CNI with `toFQDNs` policies.
  - Native startup, liveness and readiness probes with the semantics the research brief requires ([Kubernetes probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)).
  - Secrets mount as files ([Kubernetes Secrets](https://kubernetes.io/docs/concepts/configuration/secret/)). Rolling updates come built in.
  - The same API runs from one node to many, and in any managed Kubernetes.
- **Drawbacks:**
  - More to learn and operate: manifests or Helm, CNI, ingress, certificates.
  - Minimum server size is "2 cores, 2 GB" ([k3s requirements](https://docs.k3s.io/installation/requirements)), which is more overhead than Compose.
  - A single server uses SQLite, which "cannot be used on clusters with multiple servers". High availability means embedded etcd and three servers ([k3s datastore](https://docs.k3s.io/datastore)).
  - "Secrets are, by default, stored unencrypted" in the datastore. Encryption at rest has to be turned on ([Kubernetes Secrets](https://kubernetes.io/docs/concepts/configuration/secret/)).
  - Local development needs k3d or kind and an inner-loop tool, which is slower to start than Compose.
- **Industry standard:** Kubernetes is the default substrate for platforms that schedule other people's workloads. k3s is a CNCF-certified distribution sized for single nodes and the edge.

#### C. Managed PaaS (Fly.io, Railway, Render)

- **Benefits:** the least operations work, with TLS, deploys and scaling handled.
- **Drawbacks:**
  - Breaks "an operator installs and runs it".
  - Installing apps at run time goes through a vendor API.
  - Lock-in, cost per app part, and data-residency limits.
- **Industry standard:** the right call for a hosted SaaS with one operator. It doesn't fit a distributed, self-hosted product.

#### D. HashiCorp Nomad

- **Benefits:** simpler than Kubernetes, and schedules containers and plain binaries.
- **Drawbacks:**
  - HashiCorp moved "all future releases" from MPL 2.0 to BSL 1.1 in August 2023 ([HashiCorp](https://www.hashicorp.com/blog/hashicorp-adopts-business-source-license)). That needs a licence review for a product others install; check Nomad's own licence file.
  - A smaller ecosystem, and no NetworkPolicy equivalent without Consul.
- **Industry standard:** a niche choice.

## Decision

**Kubernetes from day one, in every environment.** The target is the conformant Kubernetes API, not one distribution. AUGUR's manifests and charts MUST use only portable APIs: Deployments, Services, Ingress or Gateway API, NetworkPolicy, Secrets and RBAC.

| Environment | Distribution | Why |
|---|---|---|
| Local development | k3d (k3s in Docker), with Tilt or Skaffold for the inner loop (to be chosen in the skeleton) | Same API and manifests as production. One command brings up the platform |
| CI | k3d or kind | Contract and deploy tests run against a real API server |
| Self-hosted operator, default | k3s, starting with one server | Smallest certified distribution. Three servers with embedded etcd when HA is needed |
| Managed cloud, optional | EKS, GKE or AKS | Same manifests. Only the storage class and ingress class differ |

No Docker Compose path is maintained. Behind all of this sits a **runtime contract** that the chassis implements. Services depend on the contract, never on Kubernetes objects:

| Contract item | Rule |
|---|---|
| Process | One process per container. Stop on SIGTERM, drain within a grace period, exit non-zero on fatal error |
| Health | `/livez` checks the process only. `/readyz` checks the process and its dependencies. Optional `/startupz` |
| Config | Non-secret config comes from a mounted ConfigMap file, validated at start. Environment variables carry only the runtime settings the chart sets (ADR 14, K-1) |
| Secrets | Read only from files under `/run/secrets/augur/` (ADR 14, X-1). Never from environment variables |
| Logs and telemetry | Structured JSON to stdout. OTLP to `OTEL_EXPORTER_OTLP_ENDPOINT` |
| Filesystem | Read-only root, non-root user, writable `/tmp` only |
| Network | Listens on one port. All egress is declared. Network enforcement by hostname is open (see Option B) |

The chassis is tested against this contract, not against any one distribution. The contract keeps services portable. It is not a plan to return to Compose.

**Why Kubernetes early, not later:** moving to Kubernetes later would mean rewriting every service's deploy files, secret handling and probes, and rebuilding app installation and egress on a new API. Doing it now costs learning time while there are no services to migrate.

**Why not A:** app installation and egress are the two things AUGUR does that a single-server product doesn't. Kubernetes gives both a native, least-privilege answer. On Compose, AUGUR would have to build and secure those answers itself.

**Why not C:** AUGUR is installed by operators, so the target can't be a hosted account.

## Consequences

- **Positive:** the installer gets least privilege. Egress becomes enforceable by IP range now. Enforcement by hostname is open. Probe semantics match the research brief. The path to more nodes stays open.
- **Negative:**
  - More infrastructure to learn up front.
  - Charts must be maintained. Helm or Kustomize is decided in ADR 19.
  - Secrets encryption at rest and a NetworkPolicy controller have to be turned on and tested on every distribution.
  - Operators of today's Compose-based AUGUR get no upgrade path. This is accepted, because the rebuild is a clean slate.
  - The local inner loop is heavier than Compose.
- **Follow-ups:**
  - ADR 14: secret path and store
  - ADR 16: probe details
  - Egress enforcement by hostname (open)
  - ADR 19: images, charts and signing
  - The skeleton chooses between Tilt and Skaffold

### Confirm in the walking skeleton

- k3d locally and k3s on the target host size, both with NetworkPolicy blocking undeclared egress and secrets encryption on.
- An installer bound to a namespace Role creates and removes an app, and is refused elsewhere.
- From a clean checkout, one command brings up the platform locally on k3d.

### Revisit when

- Operators report that they can't run Kubernetes. Only the runtime contract would carry over, so a fallback would be a new ADR, not a switch.
- AUGUR becomes a hosted SaaS with one operator. Managed Kubernetes becomes the default.
