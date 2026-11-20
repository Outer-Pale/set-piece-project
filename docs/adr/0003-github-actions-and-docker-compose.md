# ADR 0003 · GitHub, GitHub Actions and Docker Compose

## Status

- **Status:** Accepted, 19 Nov 2026. R-03.12, on how the operator gets in, was added by review and ruled by the owner on 20 Nov 2026.
- **Level:** Architecture
- **Serves:** S-11, S-12, S-17 · **Within:** C-2, C-3, C-4, C-6
- **Reversal cost:** Low for GitHub and GitHub Actions. Medium for Docker Compose: services depend only on the runtime contract (R-03.4), so moving to Kubernetes later changes how the platform is deployed, not the services.
- **Chassis records affected:** 0001 (reversed: Kubernetes in every environment). 0006, 0010, 0011, 0012, 0015, 0016, 0019 and 0020 each rely on a Kubernetes object and need rework.

## Context

The platform needs a place for its code, a way to build and test it, and something to run it on. It is a personal project with one operator (C-2), on one 16 GB host (C-3), with no availability target (C-4) and no applications installed at run time in the first release (C-6).

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| Kubernetes in every environment (k3d locally, k3s on the host) | Readiness gates, rolling deploys, network policy, admission control, run-time install of applications without the Docker socket | A cluster, operators, charts and policies to learn and run, for one host and one operator |
| **Docker Compose on one host** | One set of files describes the platform, and one command starts it. The same files serve development, CI and production | One host. No readiness gate, no rolling deploy, no network policy, no admission control |
| A hosted platform, such as Fly or Railway | Nothing to operate | Kafka, Debezium and the rest do not fit a small hosted plan, and data leaves the operator's host |

## Decision

- **Code is hosted on GitHub.**
- **Build, test and release run on GitHub Actions.**
- **The platform runs on Docker Compose, on one host.**

### Rules

| ID | Rule |
|---|---|
| R-03.1 | The whole platform is described by Compose files and a release set in the repository. On a fresh host, one command brings every container to healthy: applying a release (ADR 0028) |
| R-03.2 | Every container has a memory limit, which covers swap as well, so a container that passes it is stopped and does not swap. The limits add up to at most 12 GiB on the 16 GB host, which leaves about 3.5 GiB for the operating system, Docker and file cache. The first release has at most ten platform services and application services, one container of each, each limited to 256 MiB, which is an assumption until a service built on the chassis has been measured. Short-lived containers that run beside the services, for migrations, row-change jobs and operator commands, run one at a time, under one lock on the host that everything which starts one takes: apply, its subcommands, its timer and the operator's commands. The largest of their limits is counted in the sum. An eleventh service, or a larger one, needs the budget in `evidence/capacity-spike/results.md` redone first |
| R-03.3 | Every long-running container has a health check that fails when the product is up but not working, and start order is set by `depends_on` with `condition: service_healthy`, on infrastructure only. No service waits for another service: a callee that is away is what the circuit breaker is for (ADR 0020), and apply starts the services itself (ADR 0028, R-28.6). Health checks do not assume the image has a shell. The gateway waits for `edge-auth` and for no other service, so one bad service cannot keep the platform shut |
| R-03.4 | A service depends only on the runtime contract: one process per container, a drain on SIGTERM, `/livez` and `/readyz`, a mounted config file, secrets as files, JSON logs on standard output, OTLP out. No service calls a Docker or Compose API |
| R-03.5 | No container mounts the Docker socket, runs privileged, is given a host device, weakens its security profile, or shares the host's network, process, IPC or user namespace, or another container's. None takes a name on a network other than its own service name, so no container can answer to another's. Every container drops all Linux capabilities and adds back only those listed for its image (ADR 0029, R-29.3). A host path outside the project is mounted only read-only and only where it is listed: Docker's log folder and the host's cgroup files, by the Collector (ADRs 0016 and 0018), and the folder of public keys, by whatever checks tokens (ADR 0029, R-29.4). The credentials folder on the host (ADR 0028, R-28.4) reaches a container only as Compose secrets, never as a volume |
| R-03.6 | A deploy replaces a container in place. The gateway checks each service's `/readyz` and answers 503 for a service that is not ready, and for about half a minute after a container is replaced (ADR 0006, R-06.8). No zero-downtime deploy is claimed |
| R-03.7 | Every long-running container restarts unless stopped. A process that cannot recover exits, because Compose restarts a container that exits and not one that is only unhealthy. Every JVM is set to exit when it runs out of memory. A lost replication slot and a failed connector task do not exit anything, so the supervisor puts them right (ADR 0010, R-10.12). A process that hangs without exiting is not put right by anything: its container turns unhealthy, and that is an alert (ADR 0018, R-18.4) |
| R-03.8 | Every image is pinned to a version, and in a release by digest (ADR 0028, R-28.17). Images are published to GitHub's container registry, and the chassis's packages to GitHub's package registry. Only the gateway publishes a port to the network. An operator screen publishes on the host's loopback address only, and only where it is listed (R-03.12); so does the Collector's intake, for what the host itself reports (ADR 0018, R-18.5) |
| R-03.9 | State lives in named volumes: Postgres, Kafka, the file store (ADR 0026), MongoDB and the telemetry stores. Removing and recreating every container loses nothing |
| R-03.10 | Every container's log output is rotated, with a stated size |
| R-03.11 | Networks follow ADR 0029: admin interfaces are on a network no platform service joins |
| R-03.12 | **The operator has two ways in, and no others.** A shell on the host, for apply and its subcommands (ADR 0028), for Docker's own commands, which is how accounts are made on a bench (ADR 0014, R-14.6), and for the operator commands, which are these and no others: listing, redriving or discarding parked work (ADR 0007, R-07.5); resolving a saga that needs a person (ADR 0009, R-09.10), once a service declares a saga; and removing the relationships of a permission type that a release retires, which is the users service's and which apply runs (ADR 0028, R-28.8). Each of those runs as a short-lived container of the service's own image, on that service's networks and no other, with a memory limit and a database connection of its own, so it cannot push the running service over its limits. And the screens of the telemetry stores and of GrowthBook, published on the host's loopback address, reached through an SSH tunnel and guarded by each product's own sign-in. Neither way in depends on the gateway, `edge-auth`, Keycloak or OpenFGA, so both work when the platform does not; a command that acts on one service needs what that service needs. An operator command writes an audit record through the outbox, and shows ids and errors, never the content of a message |

## Consequences

- **Positive:**
  - Far less to learn and operate than a cluster.
  - Measured: the infrastructure reached healthy from one command in under two minutes, returned in about a minute after every container was removed and recreated, and used 4.2 GiB in the kept run, 4.15 to 4.29 GiB across the three runs in which a container's limit covered swap, with up to eight service databases and little load (`evidence/capacity-spike/results.md`).
  - R-03.4 keeps the way to Kubernetes cheap.
- **Negative:**
  - **One host.** Everything is down together, and a lost disk loses everything not backed up.
  - **The memory budget holds only at limits below three vendors' own guidance,** and has not been tried under load. At the vendors' figures, three services fit, not ten. If the limits have to rise, GrowthBook is the first thing to give back (ADR 0019).
  - **Egress is not enforced.** A service's declared egress is a statement only.
  - **No readiness gate.** R-03.6 replaces it with the gateway's own check, which protects callers but does not hold back a bad deploy.
  - **No admission control.** Nothing refuses an unsigned image at the point it starts.
  - **Run-time install of an application would need the Docker socket,** which is root on the host. It is out of scope (C-6) and stays so under R-03.5.
  - After a host reboot, Docker restarts containers without regard to `depends_on`. Each container has to tolerate starting before the things it needs, and retry. Not tested.
  - R-03.12 was weighed against operator routes through the gateway, behind an operator permission in OpenFGA. Those need the gateway, `edge-auth`, Keycloak and OpenFGA to be working at the moment an operator is most likely to be needed, and they need a permission and something to seed it. What the commands cost: an audit record that says "the operator" and names no person, and no screen for parked work.
  - The host's disk has no budget yet. Files, Postgres's change log, Kafka and telemetry share it; uploads stop at a free-space floor and a replication slot has a cap (ADRs 0026 and 0010), but Kafka keeps by time, telemetry has no stop yet, and nothing adds them up. The alert at 80% full is the only guard for the whole (ADR 0018).

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-03.1 | R-03.2, R-03.3, R-03.5, R-03.7, R-03.8, R-03.9, R-03.10, R-03.11, R-03.12: limits present and within budget; health checks that can fail; start order by health, with the gateway waiting for `edge-auth` and nothing else (that no service waits for another is the generator's to check, since only it knows which entries are services); restart policy; pinned images; no Docker socket, privilege, host device, weakened security profile, capability beyond those listed, or shared namespace; no host path but the listed read-only ones; no published port but the gateway's and the listed loopback screens; a named volume at the data folder of every stateful container; log rotation; all capabilities dropped; every container on exactly its listed networks | `node scripts/compose-policy.mjs <compose-file>`, on every pull request. Runnable now | Block |
| FF-03.2 | S-11, R-03.1: from nothing, applying a release ends with every container healthy (FF-28.2). Until the apply command exists, `docker compose up -d --wait` on the spike stands in for it | Runnable now against the spike, by hand and nightly in the scheduled workflow `spike-nightly.yml`, which has not yet run and whose runner has about 8 GB. Before a release, where FF-28.2 says | Block the release |
| FF-03.3 | S-12, R-03.9: after `docker compose down` and `up`, and after a restart of the Docker daemon, every container is healthy, earlier data is present, and a row written to an outbox just before arrives, at least once | Nightly test on the walking skeleton. The first half is `evidence/capacity-spike/run-tests.sh` section 7 now. The scheduled workflow `spike-nightly.yml` writes a row, restarts the daemon, waits for the containers to come back by themselves, and requires that row and a later one to have arrived; it has not yet run | Block the release |
| FF-03.4 | R-03.4: no import of a Docker, Compose or Kubernetes client in service code | Lint rule, on every pull request | Block |
| FF-03.5 | R-03.3, R-03.6: while one service's container is replaced with a new one, requests to it get 503 from the gateway, requests to other services succeed, and the gateway finds the new container within 45 seconds without being restarted | `evidence/capacity-spike/run-tests.sh` section 6 now, for one service; the scheduled workflow `spike-nightly.yml` does the same and has not yet run. Then a deploy test with two services on the walking skeleton, on every release | Block the release |
| FF-03.6 | R-03.2 in production: no container within 10% of its memory limit, and the host's disk under 80% full | Alert conditions (ADR 0018) | Warn |
| FF-03.7 | R-03.2 under load: at 50 requests and 100 events a second for 30 minutes, no container is killed for memory and the host swaps nothing in | Load test at the full limits, on the host itself: before the first install, and after any change to a limit in a quiet hour, since there is no second machine of that size (C-3) | Block the release |
| FF-03.8 | R-03.12: an operator command runs apart from the service, within a memory limit and a connection of its own, on its service's networks only; listing parked work shows ids and errors; redriving, discarding, removing a retired type's relationships and, once a service declares a saga, resolving one each leave an audit record; none prints a payload | Chassis integration test, on every chassis pull request, for what a command does; `scripts/compose-policy.mjs` on the generated Compose entry for its limits and networks | Block |

### Open questions

- **Backup and recovery.** The next design to make: every release after the first install is undone by restoring a backup (ADR 0028, R-28.11). Whatever is chosen has to respect what these records already fix: a backup is of the whole Postgres server at one moment, because restoring one database alone would hand out version numbers a second time (ADRs 0022 and 0025); a restore discards Kafka's contents and re-reads every outbox (ADR 0010); the file volume is backed up after the database (ADR 0026); and a backup is taken before upgrading any product that holds state (ADR 0028).
- Whether signed images are verified before `up`, since nothing verifies them at start.
- A way back when no administrator is left. If the last one is disabled or loses the role, nothing in R-03.12's list restores one; an audited operator command run through apply would.
- What each store keeps and for how long. It is stated with the disk budget, which is open in the README.
- A budget for the host's disk. No disk use has been measured.

### Revisit when

- The platform must survive the loss of a host.
- Applications written by other people are installed at run time.
- Declared egress must be enforced.
- More than one person operates the platform, or parked work needs a screen. Operator routes behind a permission are the design to return to.
- The limits no longer fit under R-03.2, or FF-03.7 fails.
