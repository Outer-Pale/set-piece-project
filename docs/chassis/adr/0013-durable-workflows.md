# ADR 0013 · Durable workflows and background jobs

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: Package names are `@outer-pale/chassis-*` (they were `@augur-chassis/*`), per ADR 0019 19.1; "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Batch:** 3 (data and events)
- **Chassis package:** `@outer-pale/chassis-workflows` (optional, added by a service when it needs it)
- **Reversal cost:**
  - Low while nothing uses it.
  - Medium once orchestrated sagas exist, because in-flight workflow state is engine-specific.

## Context

The collaboration standard requires:

- sagas with persisted state, timeouts as timers, retried compensations, and parking for a person (§7)
- orchestration rather than choreography past three participants or any branch (§7.3)

Services also need background jobs: scheduled work, retries of external calls, long imports.

The research brief puts durable workflow engines among the things that "earn a seam, not a day-one slot". Its trigger is flows with more than three steps, timers, or human waits. Hand-built orchestrators end up rebuilding state persistence, retries, timeouts and crash recovery.

The reference code pulled DBOS into every service through its kit, but only one service used it.

### Decision drivers

1. Saga and job state stays the owning service's data, in its own database (standard §7.3)
2. No new cluster to run unless the need is proven
3. Works on Node 26 with no decorators and no bundler step
4. Permissive licence
5. Timers, retries, crash recovery and parking for a person come built in

### Options considered

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. DBOS Transact (TypeScript)** | A library, not a cluster: "Every workflow input and step output is durably stored in the system database", which is Postgres ([DBOS](https://docs.dbos.dev/architecture)). MIT, 5.6.0, `node >=20`. A functional API (`DBOS.registerWorkflow`), so decorators are optional. Queues with concurrency, rate limits and **partitioned queues** keyed by `queuePartitionKey`, plus dedupe ids ([queues](https://docs.dbos.dev/typescript/tutorials/queue-tutorial)). Recovery attempts are capped, then the workflow stops in a dead-letter state. The standard already names it ([DBOS-WF]) | Node 26 isn't declared or proven. It may need session features (`LISTEN`) that the transaction pooler blocks, which would mean a direct connection. A smaller community than Temporal's. A company drives the project |
| B. Temporal | The most mature durable execution, MIT | Its TypeScript SDK is "officially supported on Node 20, 22, and 24", **not 26** ([sdk-typescript](https://github.com/temporalio/sdk-typescript)). Workflows are bundled with webpack and swc and run in a `node:vm` sandbox, outside ADR 2's no-build model. A server cluster (frontend, history, matching, worker) plus a store to run |
| C. Restate | Light server, good TypeScript SDK | The server is under **BSL 1.1**, which becomes Apache after four years |
| D. Hatchet | MIT | A separate engine and database to run |
| E. Inngest | Good developer experience | **SSPL** with a delayed Apache grant |
| F. Hand-built saga records with the outbox (choreography, plus orchestration tables) | No dependency. The standard allows it (§7.3) | It rebuilds timers, retries and recovery. This is the failure the brief warns about |

## Decision

### Decision: A, DBOS, opt-in, with a seam

- **Choreographed sagas** (at most three participants, linear) need no engine. They use the outbox and inbox (ADR 12) and per-participant state.
- **Orchestrated sagas and background jobs** use **DBOS**, through `@outer-pale/chassis-workflows`, added to a service only when it needs one. Until then, no service carries DBOS. This fixes the reference kit's "DBOS in every service".
- The DBOS system database is **a schema inside the service's own database** (`dbos`), owned by `<svc>_owner` and used by `<svc>_app`. Workflow state stays the service's data (standard §7.3).
- **The seam:** services write sagas against a small chassis API: `defineSaga({ steps, compensations, timeouts })` and `defineJob(...)`. It maps onto DBOS workflows, steps and queues. Swapping engines later means rewriting the adapter and draining in-flight workflows, not rewriting the sagas.

#### Rules

| Rule | Detail |
|---|---|
| W-1 | Every orchestrated saga is declared with its steps, its pivot, a compensation per compensatable step, and a timeout per wait (standard §7.2). The chassis refuses to register one that is missing any of these |
| W-2 | Commands a step sends go through the outbox (ADR 12, O-5), carrying the saga id and step id as their idempotency key (standard §7.5) |
| W-3 | Timeouts are DBOS timers inside the workflow that branch to compensate or to a person. They are never engine cancellation (standard §7.2 rule 5) |
| W-4 | A compensation that exhausts its retries puts the saga into `parked`, alerts, and keeps its semantic locks (standard §7.2 rule 2) |
| W-5 | Background jobs that must be ordered per key use a partitioned queue keyed by the aggregate id, with concurrency 1 per partition |
| W-6 | Workflow code is deterministic: no `Date.now()`, randomness or I/O outside steps. A lint rule in workflow files enforces it |

## Consequences

- **Positive:**
  - No cluster to run.
  - State lives in the service's database and is backed up with it.
  - Timers, retries and recovery come off the shelf.
  - Only services that need it carry it.
- **Negative:**
  - Node 26 and pooler compatibility are unproven.
  - DBOS is younger than Temporal.
  - Determinism rules are new for agents to follow.
  - A second engine later would mean draining in-flight workflows.

### Confirm in the walking skeleton (before the first saga ships, not before batch acceptance)

- DBOS 5.x runs on Node 26 under type stripping.
- It works through the CloudNativePG pooler, or needs a direct connection; record which.
- A workflow killed mid-step resumes.
- A timer fires a compensation.
- A partitioned queue keeps per-key order.

### Revisit when

- DBOS fails the Node 26 or pooler checks. Fall back to F for the first saga, and re-run this ADR, with Temporal reconsidered once it supports Node 26.
- Workflows need cross-service visibility or a central UI. Consider a cluster engine.
