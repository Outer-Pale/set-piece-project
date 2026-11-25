# ADR 0003 · GitHub, GitHub Actions and Docker Compose

## Status

- **Status:** Accepted, 19 Nov 2026. Locked in by Harry, who stated that this changes the earlier choice of Kubernetes.
- **Reversal cost:**
  - Low for GitHub and GitHub Actions. They were already assumed.
  - **High for Docker Compose**, because it reverses chassis ADR 0001 and nine chassis records lean on Kubernetes.

## Context

The platform needs a place for its code, a way to build and test it, and something to run it on. Chassis ADR 0001 chose Kubernetes in every environment and said "No Docker Compose path is maintained". Its two reasons were that the platform installs applications at run time, and that declared network egress must be enforceable.

## Decision

- **Code is hosted on GitHub.**
- **Build, test and release run on GitHub Actions.**
- **The platform runs on Docker Compose.**

## Consequences

- **Positive:**
  - Far less to learn and operate. One file describes the platform, and one command starts it.
  - Local development, continuous integration and production can use the same Compose files.
  - No cluster, operators, charts or admission controllers to run.
- **Negative:**
  - **One host.** Compose does not spread services across machines. Rules that ask for two replicas protect against a crashed process, not a lost host.
  - **Egress is not enforced.** Compose has no network policy. A service's declared egress is a statement, unless the platform builds its own proxy.
  - **Installing an application at run time needs the Docker socket,** which is root on the host. Chassis ADR 0001 chose Kubernetes to avoid this.
  - **No readiness.** A Compose health check marks a container unhealthy. It does not take it out of rotation or hold back a deploy, so "rolling deploys drop no requests" has no mechanism.
  - **No admission control.** Nothing refuses an unsigned image at the point it starts.

### Against the chassis records: a large deviation

GitHub and GitHub Actions match chassis ADR 0019. Docker Compose reverses chassis ADR 0001 and reaches into nine more.

| Chassis record | What it relies on | What happens to it |
|---|---|---|
| 0001 Runtime | Kubernetes in every environment | **Reversed.** Its runtime contract (one process, health routes, secrets as files, logs to stdout) still holds and should be kept |
| 0006 Identity | Envoy Gateway, a Kubernetes controller | The edge needs a gateway that runs as a plain container |
| 0010 Data | CloudNativePG for databases, roles, pooling and backups | Needs a plain Postgres container, a pooler, and scripts for databases, roles and backups |
| 0011 Broker | The NATS chart, three replicas | One NATS container. The single point of failure it names becomes permanent on one host |
| 0012 Outbox | A Kubernetes Lease so one relay is active | Needs another lock, for example a lease row in the service's database |
| 0014 Config | ConfigMaps and mounted secret files | Fits well. Compose mounts config files and secrets at `/run/secrets/` |
| 0015 Observability | The OpenTelemetry Operator | One Collector container |
| 0016 Health | Liveness, readiness and start-up probes; draining | Probes lose their meaning. Draining on SIGTERM still works |
| 0019 Release | Helm, Flux, Kyverno, signed-image admission | Replaced by Compose files and a release script. Signing can stay; enforcing it at start cannot |
| 0020 Registry | Kubernetes Services for addresses, pod names, a controller, the deployer's service account | Addresses still come from the service name, which Compose also gives. The controller and the deployer's identity need a new design |

**What carries over:** the other 14 chassis records, and every rule written against the runtime contract instead of against Kubernetes objects. Eight of the 14 never mention Kubernetes. Six mention it in passing and need a wording check: 0003, 0008, 0013, 0018, 0021 and 0024.

### Confirmed by Harry, 19 Nov 2026

I advised staying on a lighter Kubernetes. Harry kept Docker Compose, for these reasons:

- **This is a personal project.** Simplicity matters more than the things Kubernetes adds.
- **Applications written by other people will not be installed at run time in the first release.** That was the main reason chassis ADR 0001 chose Kubernetes, and it is out of scope for now.
- **Enforced egress can wait** for the same reason.
- **Kubernetes can be redone later if it is needed.** The rework is accepted as a later cost.

Two things follow:

- **Keep the runtime contract from chassis ADR 0001.** It was written so that services never depend on Kubernetes, and it is what keeps the way back cheap.
- **No availability target is promised.** One host means everything is down together.

### Revisit when

- The platform must survive the loss of a host.
- Applications written by other people are installed at run time.
- Declared egress must be enforced.
