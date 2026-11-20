# Ready to design the chassis?

A one-page reading of the records in this folder, as of 20 Nov 2026, against their purpose: to let the service chassis and template be designed, domain boundaries be set, and the first services be scoped.

## Fixed

Accepted. Each record states what it costs.

| Area | Decision | Records |
|---|---|---|
| Shape | Services bounded by domain; platform services in one repository, each application in its own; an application is services from the same template plus one package of screens | 0001, 0002 |
| Host | Docker Compose on one 16 GB host; no availability target; at most ten services in the first release, and fewer if the parts not yet chosen need more than the 0.9 GiB left for them | 0003 |
| Runtime | Node.js 26 and Fastify, reached through the chassis | 0005 |
| Data | Postgres, a database per service on one server; a tenant on every row, enforced by the database | 0004, 0021 |
| Events | Kafka on one node; a transactional outbox published by Debezium; CloudEvents as Kafka headers; newer-wins for state events; outbox rows kept and re-read in commit order | 0007, 0010, 0025 |
| Work across services | Orchestrated sagas only; read models for queries across services | 0009, 0011 |
| Edge and identity | Kong calling the platform's own `edge-auth`; Keycloak; a short-lived internal token per service, checked by every service | 0006, 0012, 0014 |
| Access | OpenFGA decides every permission a person has, asked through the chassis, refused when it cannot be asked. What one service may ask of another is decided by declaration (0029) | 0022 |
| Interfaces | REST with one set of conventions and a generated contract; gRPC only by measured exception; a React single-page front end | 0023, 0008, 0024 |
| Wiring | No registry: services found by name, and everything else generated from each service's declarations | 0015 |
| Operations | Config from a file, secrets from files; OpenTelemetry; logs, exception reports and audit kept apart; a fixed list of platform metrics; a circuit breaker on outbound calls; GrowthBook for flags | 0013, 0016 to 0020 |

## Ruled on 20 Nov 2026

The owner ruled on everything the review raised. The README has the full table; this is what each ruling gives the chassis.

| Ruling | What the chassis now builds to |
|---|---|
| Releases (0028): a pinned commit from one trunk, applied with one command; undone by restoring a backup; one chassis major in a release | Migrations run from the image in a short-lived container while the service is stopped. A release may change anything in one step. Only one version of each shared format is written |
| Service identity (0029): separate networks, per-service credentials, no token exchange, keys read at start-up | Four secret files and one key folder, all read once. A service calls another as itself, after checking the person. Handlers and saga steps run as the service |
| The browser's session in `edge-auth` (0027) | The front end holds no token; `edge-auth` runs the sign-in flow |
| File storage (0026) | Streamed request bodies, a clean-up job, and the grant operation's checks on a home (0022, R-22.17) |
| Accounts (0014, R-14.6): the platform creates none; a deployment signs people in through Microsoft Entra ID | `edge-auth` has no account route. It publishes an event at each sign-in, and the users service makes a person from the first |
| The operator's ways in (0003, R-03.12) | Operator commands for parked work, stuck sagas and retired permission types, run as short-lived containers |
| Lists filtered by permission (0022, R-22.14) | One list helper: narrow, then check each row |
| Screens (0024, R-24.5 and R-24.10) | One screens target in the template, for platform services and applications alike |
| The users service is the one writer to OpenFGA (0022) | The chassis's write call is exported to the users service only |
| The audit trail is built from audit records (0017, R-17.8) | The chassis writes an audit record in the transaction of each change a service declares accountable |

Seven scenarios were changed by review and confirmed: S-7, S-11, S-18, S-19, S-20, S-21 and S-22. S-19, S-20 and S-21 were then reworded to follow the rulings on 0029, 0014 and 0028.

## Open, and able to wait

**Backup and recovery can no longer wait.** Every release after the first install is applied behind a backup and undone by restoring it (0028, R-28.11), so it is the next design to make. Able to wait: personal data and erasure; admin-defined fields; which stores hold telemetry, exception reports and audit records; how an alert reaches a person; how the platform sends email, now for alerts only; how soon a person stopped in the organisation's directory loses a session they already have; which engine runs sagas, since no operation in the first release is one (R-09.12). Each is in the README's table with the record it belongs to.

Three things about the records themselves are known and left as they are. R-14.6, R-07.5, R-28.4 and R-28.6 each carry many obligations under one id, so a dropped clause is hard to trace. ADR 0028 holds four decisions: what a release is and how it is applied, how it is undone, how credentials are made, and which chassis version a release is built on. And no scenario measures signing in, signing out or a session ending, or setting up floors, seats and project invitations; those are written with the domain boundaries.

Three are the chassis design's own to settle, and cannot wait past it. **How an idempotency record is stored**: R-23.4 binds every create from the first service, and the chassis's present design for it cannot be built as written. **The package scope** that the chassis, the contract packages and the shell's package are published under (0002, 0003): GitHub's registry ties a scope to the account that owns the repository, so the scope also fixes which account holds them, and it must not hold the product's name (C-8). **A permanent address for the error types** of R-23.3, which the first error a service returns carries.

Three can wait for the chassis and not for what follows it. **The core module of the authorization model** (the tenant, people, floors, projects, and which service owns each) is set with the domain boundaries; the chassis needs the fixed names of the relations it checks before that, and nothing else of the module. **What the parts not yet chosen cost in memory** (an exception tracker, an audit store, alert delivery, the telemetry stores) decides how many services fit, so it comes before the services are scoped. **TLS at the gateway** is needed for the first deployment, because the session cookie needs HTTPS.

One open item has to be settled before the first service consumes a message: **Kafka's sign-in mechanism**. R-29.5 fixes what it must do. A generated list of users is the simplest that fits and SCRAM the alternative, and neither has been tried with Kafka Connect or the Node client. Either way a client is given a user name and a password, so the chassis's events package can be designed first.

## What has been tested, and what has not

| Tested | Not tested |
|---|---|
| The whole infrastructure starts from one command, returns after every container is recreated, and uses 4.2 GiB with eight service databases and little load | Any load. Any real service's memory: ten services at 256 MiB is an assumption |
| The envelope reaches Kafka as headers through Debezium, from an outbox under row-level security | A host reboot, a restart of the Docker daemon, a power cut |
| A lost replication slot loses nothing, once a supervisor drops it. Nothing notices it otherwise | Kafka with sign-in and access rules beside Kafka Connect and the Node client |
| A database outage does not stop publishing for good | The gateway's script against a real `edge-auth`, and a real sign-in through Keycloak |
| Kong calls a stand-in for `edge-auth`, passes on the internal token, and strips everything else. It finds a restarted service in 1 to 2 s and a replaced container in up to about half a minute | The apply command, which does not exist |
| Admin interfaces can be closed to services; every container drops all capabilities, three images needing five added back | Disk use |
| The event path, the permission write path and a saga hold under every interleaving of failures that was modelled, and fail when a safeguard is removed | The models are of the design, not of code |

## Next

1. Design backup and recovery, which every release after the first install now depends on (0028, R-28.11).
2. Set domain boundaries. `docs/designs/candidate-domains.md` is a starting point: six candidate services for the first two journeys, and six boundary questions.
3. Price the parts not yet chosen (an exception tracker, an audit store, alert delivery, the log and trace stores), because what they cost decides how many services fit.
4. Scope the first services: `edge-auth`, users and files. Together they exercise the least proven parts of the design. The users service owns people, roles and membership and is the one writer to OpenFGA (0022). Whichever service first owns the floor and project types keeps them, because nothing moves a kind of thing between services later (0028, open questions), so that is chosen before Files is scoped; the users service is the default. The audit store is not among the first services: its consumer has to exist before the first deployment whose history matters (0017, open questions).
5. Try sign-in on Kafka with Kafka Connect and the Node client: a generated list of users first, SCRAM if the restart it needs is a nuisance.
6. Rework the chassis records against `docs/chassis/changes-from-master-records.md`.
7. Build generate and apply beside the chassis, for a first install and for one service's part of a release, since the template's own CI runs a service through them (0028, R-28.13).
