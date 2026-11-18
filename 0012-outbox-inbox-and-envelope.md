# ADR 0012 · Outbox, inbox and the event envelope

- **Status:** Accepted, 17 Nov 2026.
- **Batch:** 3 (data and events)
- **Chassis package:** `@augur-chassis/events`, using `@augur-chassis/db`'s transaction
- **Reversal cost:** **High.** The research brief ranks this fifth of the day-one items: event history is replayed and can't be rewritten. The envelope and the schema rules are permanent. The relay mechanism can change.

## Context and problem

The collaboration standard already specifies the behaviour in detail:

- atomic publish (§4.3)
- schemas and compatibility (§4.4)
- ordering (§4.5)
- payload kinds (§4.6)
- retention and bootstrap (§4.7)
- idempotent consumers (§6)

This ADR decides **what the chassis uses to implement it**, and which parts AUGUR builds.

The reference code had two outbox designs. Its domain relay held a transaction open across HTTP, and nothing deduplicated on the consumer side.

## Decision drivers

1. Services can't publish except through the outbox. There is no direct publish API
2. Every rule in §4.3 and §6 is implemented once, in the chassis
3. The envelope is CloudEvents 1.0.2 exactly as the standard's §4.2 table defines it
4. Event schemas are JSON Schema, versioned and checked in CI against every prior version (FULL_TRANSITIVE)
5. Use off-the-shelf parts wherever they work on Node 26

## 12.1 Envelope

**CloudEvents 1.0.2, binary mode over NATS:** `ce-*` headers, with the payload as the body ([NATS binding](https://github.com/cloudevents/spec/blob/main/cloudevents/bindings/nats-protocol-binding.md)). The attributes are the standard's §4.2 table:

- `specversion`, `id`, `source`, `type`, `subject`, `time`, `dataschema`, `datacontenttype`
- the extensions `aggregateversion`, `correlationid`, `causationid`, `partitionkey` and `traceparent`
- **`tenantid`** from ADR 7. The standard's `scope` carries the floor.

| Option for building it | Benefits | Drawbacks |
|---|---|---|
| The `cloudevents` npm SDK 10.0 | Official | Declares `engines: ">=20 <=24"`, so not Node 26, and hasn't released in about 17 months |
| **A TypeBox schema of AUGUR's envelope, in the chassis** | Small. Exactly the attributes AUGUR requires, all of them required. The same schema language as everything else (ADR 5). Tested against the official CloudEvents JSON Schema ([cloudevents.json](https://github.com/cloudevents/spec/blob/main/cloudevents/formats/cloudevents.json)) | AUGUR maintains about a hundred lines |

**Proposed: the TypeBox envelope.** Revisit the SDK if it declares Node 26 support.

## 12.2 Outbox (write side)

The chassis creates one table per service database:

```sql
create table augur_outbox (
  seq          bigint generated always as identity primary key,
  writer_xid   xid8   not null default pg_current_xact_id(),   -- loss fence, standard §4.3 r4
  tenant_id    text   not null,
  kind         text   not null,   -- 'event' | 'command' | 'fga-tuple'
  destination  text   not null,   -- NATS subject, or the OpenFGA store
  partition_key text  not null,   -- aggregate id
  aggregate_version bigint,
  headers      jsonb  not null,   -- the ce-* attributes
  body         jsonb  not null,
  created_at   timestamptz not null default now(),
  sent_at      timestamptz
);
```

| Rule | Detail |
|---|---|
| O-1 | `trx.publish(event)`, `trx.command(cmd)` and `trx.grant(tuple)` exist only on the `db.tx` transaction (ADR 10). **There is no other publish API.** Lint rule: no NATS import outside the chassis |
| O-2 | The payload is validated against its declared schema **before the transaction commits**, so an invalid event fails the change (§4.4 rule 5) |
| O-3 | `aggregateversion` comes from the aggregate row's version, which the same statement increments (standard §3.2 rule 3) |
| O-4 | `tenantid`, `correlationid`, `causationid` and `traceparent` are filled from the request or message context, never by the caller |
| O-5 | One outbox carries three kinds: events to NATS, commands to other services (§4.3 rule 7), and OpenFGA tuple writes (ADR 8, W-2). They share the relay, retry, park and alert behaviour |

## 12.3 Relay

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. A polling relay in the chassis** | Runs inside each service's pod, so there is nothing new to deploy. Uses the standard's `xid8` fence so a late commit is never passed (§4.3 rule 4). Works behind PgBouncer for reads | AUGUR owns about 300 lines. It polls (every 100 ms to 1 s) |
| B. Debezium Server with the Outbox Event Router, writing to NATS | Off the shelf. Log tailing, so no polling ([outbox router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html); [server sinks](https://debezium.io/documentation/reference/stable/operations/debezium-server.html)) | One JVM process **per service database**, plus a replication slot each. A stuck slot grows WAL without bound. It can only route events, not OpenFGA writes or commands. It duplicates after a crash too |
| C. Postgres `LISTEN`/`NOTIFY` to wake a relay | Lower latency | `LISTEN` is a session feature, so it can't go through the transaction pooler (ADR 10). It is an optional speed-up for A |

**Proposed: A.** The relay must also deliver commands and OpenFGA tuples, which Debezium's router doesn't do. Running a JVM per service would outweigh the code saved.

Relay rules, from the standard:
- One active relay per service, holding a Kubernetes `Lease` (§4.3 rule 4).
- Read rows below `pg_snapshot_xmin(pg_current_snapshot())`, in `seq` order.
- Publish with `Nats-Msg-Id`, then mark the row `sent_at` in a short transaction. Never hold a transaction across the network.
- A refused event is set aside per key and raises an alert (§4.3 rule 6).
- Prune sent rows after 7 days (§4.3 rule 8).
- Alert on fence age and on long transactions.

## 12.4 Inbox (consumer side)

```sql
create table augur_inbox (
  subscriber text not null, source text not null, id text not null,
  partition_key text not null, received_at timestamptz not null default now(),
  primary key (subscriber, source, id)
);
create table augur_parked (
  subscriber text not null, partition_key text not null, seq bigint not null,
  headers jsonb not null, body jsonb not null, attempts int not null, last_error text,
  parked_at timestamptz not null default now(),
  primary key (subscriber, partition_key, seq)
);
```

| Rule | Detail |
|---|---|
| N-1 | `subscribe(type, handler)` runs each handler inside `db.tx`. It inserts the inbox row first. A duplicate key means the effect already happened, so the chassis acks and skips (§6 rule 3) |
| N-2 | Inbox rows are kept for the life of the stream's retention plus 30 days, longer than any resend (§6 rule 7). Views that dedupe on `aggregateversion` instead (§6 rule 3) may opt out of the inbox |
| N-3 | **Per-key parking (ADR 11):** when retries run out, or a key already has parked messages, the message is written to `augur_parked` and acked. An alert fires per parked key |
| N-4 | `aggregateversion` gaps hold the key for a bounded time, then alert (§4.5 rule 3) |
| N-5 | Handlers that emit messages do so through `trx.publish`, in the same transaction as the inbox row (§6 rule 8) |
| N-6 | Redrive is a chassis admin endpoint and CLI (`augur-events redrive <subscriber> <key>`) that replays a key's parked messages in order through the handler |
| N-7 | Consumers ignore unknown fields and unknown types (§4.4 rule 3). Validation on receipt warns but never rejects on extra fields |

## 12.5 Schemas, contracts and compatibility

| Rule | Detail |
|---|---|
| S-1 | Each event type and version is a TypeBox schema in the producer's **contract package** (ADR 5, H-5). It is published as JSON Schema 2020-12 at its `dataschema` URI, and each schema declares an open content model (§4.4 rule 2) |
| S-2 | Each service's events are described in an **AsyncAPI 3.1** document, generated from its declarations and committed next to its OpenAPI file ([@asyncapi/specs](https://www.npmjs.com/package/@asyncapi/specs)) |
| S-3 | In CI, `@asyncapi/diff` (0.6, `standards/v3` ruleset, [repo](https://github.com/asyncapi/diff)) classifies channel and message changes. A JSON Schema compatibility check runs each new schema against **every prior schema of its version**. `json-schema-diff` 1.0 is the candidate, to be confirmed in the skeleton. A breaking change fails unless it is a new version |
| S-4 | There is no runtime schema registry. The contract packages and published URIs are the registry. Revisit if outside producers appear |

## Consequences

- **Positive:**
  - There is no way to publish outside the transaction.
  - One relay carries events, commands and OpenFGA tuples.
  - Dedupe lasts as long as duplicates can arrive.
  - Per-key parking and redrive come with the chassis.
  - Schemas are checked against every prior version.
- **Negative:**
  - AUGUR owns the relay, the inbox, parking and redrive. This is the largest custom part of the chassis, so it needs the strongest tests (ADR 18).
  - Polling adds up to a second of latency, until `LISTEN` wake-up is added.
  - The inbox table grows with retention.
  - The FULL_TRANSITIVE checker still has to be proven.

## Confirm in the walking skeleton

- A rollback publishes nothing.
- A commit always publishes, even across a relay crash.
- A row from a late-committing transaction isn't skipped (the `xid8` fence).
- A duplicate delivery has no second effect.
- An incompatible schema change fails CI.
- An OpenFGA tuple written in a transaction shows up in OpenFGA.

## Revisit when

- Latency or throughput needs log tailing. Reconsider Debezium for the event kind only.
- The `cloudevents` SDK supports Node 26.
- Outside producers appear. Add a schema registry.
