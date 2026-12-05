---
phase: 04-events-through-the-outbox
plan: 06
subsystem: chassis-events
tags: [cloudevents, envelope, kafka-headers, chassis]
requires: ["04-03"]
provides:
  - "Envelope TypeBox schema, toCloudEvent"
  - "eventType, commandType, auditType, parseType, ceDataschema, eventTopic, auditTopic, commandTopic"
  - "buildHeaders, toKafkaHeaders, readHeaders"
affects: [04-10, 04-15, 04-26, 04-28]
tech-stack:
  added: []
  patterns: ["typebox/schema Compile against the official CloudEvents JSON Schema in a unit test"]
key-files:
  created:
    - "chassis:packages/chassis-events/src/envelope.ts"
    - "chassis:packages/chassis-events/src/identities.ts"
    - "chassis:packages/chassis-events/src/headers.ts"
    - "chassis:packages/chassis-events/test/envelope.test.ts"
    - "chassis:packages/chassis-events/test/identities.test.ts"
    - "chassis:packages/chassis-events/test/fixtures/cloudevents.json"
    - "chassis:.changeset/04-06-envelope.md"
  modified:
    - "chassis:packages/chassis-events/src/index.ts"
    - "chassis:packages/chassis-events/tsconfig.json"
    - "chassis:packages/chassis-events/etc/chassis-events.api.md"
decisions:
  - "readHeaders reports { ok: false, missing, invalid }: missing lists absent required ce_* names, invalid lists present-but-wrong ones (for example a non-numeric ce_aggregateversion)"
status: complete
actuals:
  tokens: 9000
  tasks: 3
  commits: 3
---

# Phase 4 Plan 06: The envelope, event identities and headers in chassis-events Summary

`chassis-events` now holds the TypeBox event envelope (checked against the official CloudEvents JSON Schema), chassis-computed `ce_type`, `ce_dataschema` and topic names, and a `ce_*` header codec that round-trips.

## Result

- Chassis PR: https://github.com/Outer-Pale/chassis/pull/34 (Linear OUT-259), squash-merged as `3e217a4626e6bec811c4310db197298d77f71deb`.
- CI run: 46604191141 (ci on the branch), success. Branch commits before squash: `96b75e5` (envelope), `03cdc89` (identities), `c6a9b9b` (headers, exports, API report, changeset). The chassis worktree is removed.
- Local checks: `pnpm test` in chassis-events passes 11 tests (tracer `envelope-matches-cloudevents-schema`, `ce-type-format`, `dataschema-names-revision`, `topic-is-set-by-chassis` and the header cases); `pnpm check` passes with the refreshed API report. The identities test failed red (module missing) before `identities.ts` existed.
- CloudEvents fixture: `https://raw.githubusercontent.com/cloudevents/spec/main/cloudevents/formats/cloudevents.json`, fetched 2026-12-01 (3559 bytes, draft-07). Test data, not shipped.
- Changeset: patch for chassis-events. `pnpm-lock.yaml` untouched; no dependency change.

## Exported signatures

```ts
EnvelopeSchema; type Envelope
toCloudEvent(envelope: Envelope, data: unknown): Record<string, unknown>   // adds datacontenttype and data
eventType(service, aggregate, verb, major): string      // <svc>.<agg>.<verb>.v<major>; aggregate "audit" refused
commandType(target, command, major): string             // <target>.<command>.v<major>
auditType(service, action, major): string               // <svc>.audit.<action>.v<major>
parseType(ceType): ParsedType | undefined               // kind: event | command | audit
ceDataschema(schemaBase, service, ceType, rev): string  // <base>/<svc>/<ce_type>/<rev>.json; trailing slash refused
eventTopic(service, aggregate) / auditTopic(service) / commandTopic(target)   // ev.<svc>.<agg>, audit.<svc>, cmd.<target>
buildHeaders(envelope): Record<string,string>           // ce_<attr> plus content-type; unset optionals omitted
toKafkaHeaders(record): Map<Buffer, Buffer>
readHeaders(map): { ok: true, envelope } | { ok: false, missing: string[], invalid: string[] }
```

Envelope fields: id, source, type, specversion ("1.0"), subject, time, dataschema, tenantid, aggregateversion (integer), correlationid, causationid (optional), traceparent (optional), authtype, authid, authclaims (JSON string). Names validate against `^[a-z][a-z0-9-]*$`.

## Checkpoints auto-resolved (D-14)

None.

## Deviations from Plan

**1. [Rule 3 - Blocking] chassis-events tsconfig gained `"types": ["node"]`.** `headers.ts` uses `Buffer`, and the shared tsconfig sets `types: []`; chassis-core already does the same. File: `chassis:packages/chassis-events/tsconfig.json`. Commit `c6a9b9b`.

**2. Verify commands.** The plan's `gh run list` check was read through `gh api repos/Outer-Pale/chassis/actions/runs/<id>` instead, as the brief allows.

## JiT

Skipped through `jit.js skip` (executor has no subagent tool); phase-level JiT runs in the ship plan. Stated in the PR body.

## Known Stubs

None.

## Threat Flags

None. T-04-17 (readHeaders validates with the envelope schema and names missing attributes) and T-04-18 (identities computed by chassis functions with the name regex, no topic parameter) are implemented as planned.

## Pending

Nothing for Harry. Linear OUT-259 is for the orchestrator to close.

## Self-Check: PASSED

PR 34 merged (3e217a4), CI run 46604191141 green, source and test files present on chassis main.
