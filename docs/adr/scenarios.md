# Architecture scenarios and standing constraints

The decision records in this folder are judged against this page. A record's Context names the scenarios it serves (`S-n`) and the constraints it works inside (`C-n`). A decision that serves no scenario is a candidate for removal.

Sources: `docs/designs/setpiece-product-definition.md` (work in progress), Harry's rulings of 17 to 20 Nov 2026, and the measurements in `docs/adr/evidence/`. Numbers marked *assumed* were derived for this page and have not been ruled.

## Standing constraints

| ID | Constraint | Source |
|---|---|---|
| C-1 | **One builder working with coding agents.** Agents copy the pattern in front of them, so rules must be checkable by machine | Product definition |
| C-2 | **Personal project. The simplest option wins,** and rework later is an accepted cost | Ruling, 19 Nov |
| C-3 | **One Docker Compose host with 16 GB of memory.** No second host, no cluster | Rulings, 19 and 20 Nov |
| C-4 | **No availability target.** Everything on the host is down together | Ruling, 19 Nov |
| C-5 | **One organisation per deployment** in the first release | Ruling, 18 Nov |
| C-6 | **Applications written by other people are not installed at run time** in the first release. First-party applications ship with a platform release | Ruling, 19 Nov |
| C-7 | **Clean slate.** Nothing from AUGUR is binding | Ruling, 17 Nov |
| C-8 | **Technical names do not contain the product name,** because each customer names its own platform | Product definition |
| C-9 | **The chassis records are evidence, not decisions.** Where they disagree with this folder, this folder wins | `docs/adr/README.md` |

## Scale

About 250 people in one organisation (product definition). *Assumed* from that: at most 60 people active at once, under 50 requests a second at the gateway at peak, under 100 events a second, tens of gigabytes of files. Nothing in the first release needs more than one instance of a service for load.

Also *assumed*: the longest outage the platform is built to recover from without losing an event is seven days.

## Scenarios

| ID | Scenario | Measure |
|---|---|---|
| S-1 | **First journey.** A signed-in person uploads a report through the library application into a team floor | The report is listed in the platform's file browser, and is still there, and can be downloaded, with every service of the library application stopped |
| S-2 | **Project privacy.** A person on the Finance floor who is not in a project asks for that project's output | Refused, by every service that holds the output or a copy of it |
| S-3 | **Revoke.** A person is removed from a project | Their next request for its work is refused. *Assumed* bound: within 5 seconds, in every service |
| S-4 | **No permission answer.** The permission engine is unreachable | Requests that need a check fail. None is allowed through |
| S-5 | **Tenant isolation.** A query runs with no tenant set, or with another tenant's id | It returns no rows |
| S-6 | **Atomic publish.** A service crashes at any point while changing data and publishing the event | Either both the change and its event exist, or neither. Every consumer ends with each thing at its latest committed state, never goes back to an older one, and applies no change twice |
| S-7 | **Poison message.** One event cannot be handled | The failed event is set aside and every other event keeps flowing, the same thing's later ones included, since a newer event makes an older one harmless. A consumer that has to see every version in order holds only at the gap. The operator redrives the event or discards it. A command that cannot be handled is refused, not held |
| S-8 | **Work across services.** An operation changes data in two services and the second step fails | The first step is undone by a compensating step. The caller can learn the outcome. No operation in the first release is one of these, so this applies from the first that is declared |
| S-9 | **New service.** An agent adds a platform service, or an application | It is generated from the template, and no other service's source changes. It builds, tests and starts alone. An application joins the platform by having its bundle pinned in a release, and brings its own kinds of thing and their permissions with it. One exception: calling a route whose owner chooses to name its callers needs that owner to name the new one |
| S-10 | **Breaking change.** A change removes a field from an API response or an event, within a version | CI fails before merge |
| S-11 | **Install.** An operator starts the platform on a fresh 16 GB host | With the host's own inputs written and the registry token in place, one command: applying a release. Every container reports healthy, and the memory limits add up to at most 12 GiB, leaving about 3.5 GiB |
| S-12 | **Restart.** The host reboots, or loses power | The platform returns to healthy with no manual step and no lost committed change |
| S-13 | **Diagnose.** A request fails somewhere behind the gateway | One id finds its log lines, spans and events across the gateway, every service and Kafka |
| S-14 | **Stuck pipeline.** Event publishing stops | An alert condition is true within 5 minutes, well before the database disk fills |
| S-15 | **Who did what.** An admin changes a person's access | A record of who did it exists exactly when the change committed, and does not depend on logs |
| S-16 | **One shell.** A person moves between the library application and the shell's own file browser | The surround (notification bar, menu) and the sign-in do not change |
| S-17 | **Drift.** A change breaks a rule in an accepted record | The record's fitness function fails in CI, or the change appears on the review checklist |
| S-18 | **Publish.** A person publishes a report from their personal floor to their team's floor | Before, only its owner can see it. After, members of that team floor can, and a person on a neighbouring floor cannot. Published to the floor above, it is seen from every floor beneath that one |
| S-19 | **Faulty service.** A platform service, through a fault or a breach, tries to write another service's topic, reach an admin interface, read another service's database, or act in a person's name | Each is refused by something other than the service's own code. Three exceptions are accepted for the first release: the permission engine's own interface, which every service's key opens; the one service that signs the tokens naming people, which can therefore act as anyone; and what a service says in the calls it makes, the messages it publishes and the telemetry it sends, where the person its work is for, the tenant, and the name it reports under are its own word |
| S-20 | **New person.** A person in the organisation's directory signs in for the first time | They are signed in through the directory and exist in the platform from then, under one id that every service uses. The platform creates no account and holds no password. On a bench with no directory, the operator makes the account |
| S-21 | **Undo.** A release is applied and found to be bad | Before the operator confirms the release, the gateway has taken no request, and an undo restores the backup taken as the release began and loses nothing. After confirmation, an undo restores the same backup and loses what was written since |
| S-22 | **Admin-made role.** An admin creates a role and gives it to a person | The person gains what the role grants at once, with no release and no change to the authorization model. Taking it away takes effect within the bound in S-3 |

## What is deliberately not a scenario

Surviving the loss of the host. More than one organisation in a deployment. Installing someone else's application into a running platform. Enforced network egress. Search-engine visibility. Fields that an admin adds to the standard object model at run time. Each has a "Revisit when" line in the record that would change.

One scenario is kept although the product does not yet need it. S-5 (tenant isolation) tests a boundary that one organisation per deployment never crosses; it is there because ADR 0021 is insurance, and insurance that is not tested is not held. Records 0008, 0019 and 0020 serve no scenario at all, and say so.
