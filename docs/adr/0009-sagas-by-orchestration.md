# ADR 0009 · Sagas, coordinated by orchestration

## Status

- **Status:** Accepted, 19 Nov 2026. R-09.11 rests on ADR 0029, accepted on 20 Nov 2026.
- **Level:** Architecture
- **Serves:** S-8 · **Within:** C-1
- **Reversal cost:** Medium. Each saga is written against the style chosen, and sagas in flight belong to the engine that runs them.
- **Chassis records affected:** 0013 (its allowance for choreography in small sagas is removed).

## Context

Each service has its own database (ADR 0004), so one operation that changes several services cannot be one transaction. The pattern is a [saga](https://microservices.io/patterns/data/saga.html): a sequence of local transactions, each with a compensating step that undoes it if a later step fails.

### Options considered

| Option | How it works | Strength | Weakness |
|---|---|---|---|
| Choreography | Each service reacts to the previous service's event | No extra component | The flow is spread across services: hard to follow, hard to time out, easy to make circular |
| **Orchestration** | One orchestrator tells each participant what to do and waits for the reply | The whole flow, its compensations and its timeouts are in one place | The orchestrator's state must survive a crash |
| Choreography for small sagas, orchestration for the rest | Cheapest for two-step flows | Needs a rule for when a saga has outgrown choreography, and two styles for agents to copy |

## Decision

- **An operation that changes data in more than one service is a saga.**
- **Every saga is coordinated by orchestration.** One style, one way to write a saga, whatever its size.

### Rules

| ID | Rule |
|---|---|
| R-09.1 | Each saga has one orchestrator, in the service that owns the operation. Its state is in the same database as that service's outbox, so a change of state and the command that follows from it commit together |
| R-09.2 | The orchestrator sends commands on its own topic and reads each participant's replies on that participant's topic, all through the outbox and keyed by the saga's id (ADRs 0010 and 0025). It does not call participants synchronously. A command names the participant and the step it is for, and a reply names its step; a participant skips a command that is for another, and never refuses it |
| R-09.3 | Every step that changes data has a compensating step, or is marked as the point of no return. Steps after that point must be retryable until they succeed |
| R-09.4 | A participant's step is idempotent: the same command twice has one effect (the inbox, ADR 0010). A command the orchestrator sends again has a new message id, so the inbox does not swallow it. The participant knows the step by its saga and step, which it records (R-09.5), and so does it once |
| R-09.5 | A participant records each saga it has taken part in, and each forward step it refused, so a command that arrives after the saga was compensated is refused, and so is a refused forward step that is sent again before the point of no return. A compensation is never refused from that record: it is tried each time it is sent (R-09.10). After that point a step is retried until it succeeds (R-09.3). The record is kept for good, one small row per saga, because a command can be sent again long after (ADR 0010, R-10.4) |
| R-09.6 | Each saga states how it guards against another saga seeing its half-finished work: a pending state on the record, or a version check |
| R-09.7 | A saga started by a request answers `202 Accepted` with a resource the caller can poll for the outcome (ADR 0023) |
| R-09.8 | Every saga has an overall deadline. Past it, the orchestrator compensates, unless the saga has passed its point of no return (R-09.3): then it keeps retrying the remaining steps, and asks for a person if they keep failing (R-09.10) |
| R-09.9 | Two operations are not sagas, by stated exception: a grant or revoke of a permission, which follows its own protocol (ADR 0022, R-22.16), and a file upload, which is one service's operation (ADR 0026, R-26.7) |
| R-09.10 | A command that a participant cannot handle, after a stated number of retries, is answered with a refusal, and the refusal is recorded in its inbox. That holds for a compensation too, and for a command of a type the participant does not know (ADR 0025, R-25.4). A command is never parked, and a participant never retries one without limit: the saga's own undo has the same key, and every other saga's commands share the topic. Only the orchestrator sends a command again (R-09.4). It sends a refused compensation again a stated number of times, waiting longer each time. If the undo is still refused, or a reply cannot be read, the saga stops in a state that needs a person, and says so with an alert (ADR 0018). The operator resolves it with a chassis command (ADR 0003, R-03.12) |
| R-09.11 | A saga step runs as the service, not as the person who started the saga (ADR 0029, R-29.9), so a compensation is never refused because that person has since lost access. The orchestrator checks that person's permission on everything the saga will touch before it starts (ADR 0029, R-29.12) |
| R-09.12 | The chassis builds no saga support until a service declares a saga. No operation in the first release is one, so S-8 applies from the first saga declared |

## Consequences

- **Positive:**
  - Every saga reads the same way and lives in one place.
  - Timeouts, retries and compensation apply to the whole flow.
  - No rule is needed for when a saga has outgrown choreography.
- **Negative:**
  - Even a two-step saga needs a durable orchestrator.
  - The owning service knows about every participant.
  - Sagas are not isolated from each other. R-09.6 is work in every saga.
  - The model behind FF-09.1 covers a refusal, a deadline, a duplicate delivery and a command that cannot be handled. A compensation refused and sent again, and two participants on one topic, have models of their own beside it. None covers an orchestrator crash, a reply that cannot be read, or two sagas on the same thing.
- **Implementation note.** The engine is a chassis choice. Chassis ADR 0013 proposes DBOS, added to a service only when it has a saga. It keeps workflow state in a database of its own on the same server ([DBOS architecture](https://docs.dbos.dev/architecture)), and creates that database's tables when it starts. As it stands, that does not meet R-09.1 or ADR 0028, R-28.9. The chassis has to place the engine's state beside the outbox, or choose another engine.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-09.1 | S-8 and R-09.1, R-09.2, R-09.4, R-09.5, R-09.10: with the second step refusing or unable to handle its command, a deadline passing mid-flight, a participant receiving another's command, a compensation sent again after a fault has cleared, and any command or reply delivered twice or late, a saga ends either fully applied or fully compensated. In the chassis's test only, which the models do not cover: a crash between a saga's change of state and its command leaves both or neither, and the engine's tables are in the service's own database | `python docs/adr/evidence/models/saga_model.py` for the design, with `saga_shared_topic.py` and `saga_refused_undo.py` beside it for R-09.2 and R-09.5. Runnable now. Then a fault-injection test per saga in the chassis's test kit, on every pull request | Block |
| FF-09.2 | R-09.2: no saga step calls another service through the outbound HTTP client | Lint rule on saga files, on every pull request | Block |
| FF-09.3 | R-09.3, R-09.8, R-09.11: every saga definition declares a compensation or a point of no return for each step, and a deadline; a step's context holds a service identity and no person | Type-level check in the chassis's saga definition, at compile time | Block |
| FF-09.4 | R-09.9: no service consumes another service's event and changes its own data as a step of a multi-service operation without an orchestrator, other than the two stated exceptions | Review checklist: a tool cannot tell this apart from a read-model update | Review |
| FF-09.5 | R-09.6, R-09.7, R-09.12: each saga definition names its guard against half-finished work and the resource a caller polls; a service that declares no saga depends on no saga package | Type-level check in the chassis's saga definition, at compile time | Block |

### Revisit when

- Two-step sagas are common and the orchestrator's cost outweighs its clarity.
- The chosen engine fails its checks on the platform's Node.js version.
