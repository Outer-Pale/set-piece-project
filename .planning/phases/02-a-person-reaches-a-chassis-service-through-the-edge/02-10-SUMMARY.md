---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 10
subsystem: chassis
tags: [fastify, http, health-check, drain, release]
requires: ["02-09"]
provides:
  - "chassis:packages/chassis-http `http({ routes, logger, trustProxy?, lifecycle? })` returning a Promise of a Fastify 5 instance"
  - "chassis-http `RouteDeclaration`, `checkRoutes`, `routeMeta`, `RouteError`, `registerHealth`"
  - "chassis-core `createLifecycle` exported"
  - "Chassis 0.1.1 published for all eight packages"
affects: [02-11, 02-12, 02-13, 02-15, 02-17]
tech-stack:
  added: ["fastify 5.12.8", "@fastify/otel 1.0.2"]
  patterns: [TypeBox 1.x compiled as the Fastify validator and serializer, drain gate in an onRequest hook, real child-process drain test]
key-files:
  created:
    - "chassis:packages/chassis-http/src/http.ts"
    - "chassis:packages/chassis-http/src/routes.ts"
    - "chassis:packages/chassis-http/src/health.ts"
    - "chassis:packages/chassis-http/test/http.test.ts"
    - "chassis:packages/chassis-http/test/health-drain.test.ts"
    - "chassis:packages/chassis-http/test/fixtures/slow-svc.ts"
    - "chassis:packages/chassis-http/test/fixtures/config.yaml"
    - "chassis:.changeset/fastify-preset-and-lifecycle.md (consumed by `changeset version`)"
  modified:
    - "chassis:packages/chassis-http/package.json"
    - "chassis:packages/chassis-http/src/index.ts"
    - "chassis:packages/chassis-http/etc/chassis-http.api.md"
    - "chassis:packages/chassis-core/src/index.ts"
    - "chassis:packages/chassis-core/etc/chassis-core.api.md"
    - "chassis:pnpm-workspace.yaml"
    - "chassis:pnpm-lock.yaml"
    - "chassis:packages/*/package.json and CHANGELOG.md (0.1.1)"
decisions:
  - "`http()` is async (it awaits the `@fastify/otel` registration) and returns the Fastify instance; the service calls `app.listen(...)` itself and becomes ready on the server's `listening` event"
  - "The drainer waits until every non-health request in flight is done, then calls `app.close()`. While draining, non-health routes answer 503 with `Connection: close`; `/livez` stays 200 and `/readyz` is 503 on new connections. Fastify's own `return503OnClosing` is set too, but it would also 503 `/livez` once the server closes, so the gate is ours"
  - "Schema rule (H-1): a response schema is always required; a params schema when the path has `{name}` parameters; a body schema for POST, PUT and PATCH. A `query` schema is optional"
  - "Schemas are compiled with TypeBox (`typebox/compile`) as the Fastify validator (with `Convert` for params and query) and serializer (with `Clean`), so JSON Schema 2020-12 keywords such as `prefixItems` are enforced and responses are cleaned to their schema"
  - "The route `timeoutMs` (default 15000, max 18000, above is a `RouteError`) sets Fastify's `requestTimeout` to the largest declared value and is stored in the route config; enforcement with a 504 is plan 02-13. Fastify's `handlerTimeout` is not used because it answers 503"
  - "The 10 s `connectionTimeout` would kill a route that runs longer than 10 s, so a route's socket timeout is raised to its `timeoutMs` plus 5 s while the request runs and returns to the keep-alive timeout afterwards"
  - "Request id is the `traceparent` trace id, else the active span's trace id, else 16 random bytes in hex; logged as `trace_id`. `x-request-id` is never read"
  - "chassis-core exports `createLifecycle` so tests can use an isolated lifecycle (a small addition to its API report)"
metrics:
  tasks: 3
  completed: 2026-12-01
status: complete
plan_head_before: d2ad025fe8b91d7f380b7929b9f8881c1ada6aeb
plan_head_after: ef78ca8a278cb2df47f7ed1bdc0dc1108533fc12
actuals:
  tokens: 14000
  tasks: 3
  commits: 3
---

# Phase 2 Plan 10: Fastify preset with health routes and a real-route drain Summary

`chassis-http` now builds the Fastify 5 service (`http({ routes, logger })`) with schema-checked routes, `/livez` and `/readyz` bound to chassis-core's lifecycle, and a drain that lets a real 10 s request finish after SIGTERM; chassis 0.1.1 is published for all eight packages.

## Chassis delivery (Outer-Pale/chassis)

- Branch `claude/02-10-http-preset-health`, PR #6, squash-merged as `ef78ca8a278cb2df47f7ed1bdc0dc1108533fc12`. CI (`ci`) was green on the branch and on `main` after the merge.
- Branch commits (the `actuals.commits` count; `plan_head_before` is the chassis `main` head before the branch, `plan_head_after` the merge commit): `dc3edad` (Task 1, tracer), `67436c3` (Task 2), `e18bf1d` (Task 3, version 0.1.1).
- Publish run `46567054192` on `main` (`publish` workflow) succeeded, and so did `verify-published`.

## Checks run

- `pnpm --filter @outer-pale/chassis-http test`: 6 tests passed (2 files). Whole chassis: 33 core tests and 6 http tests passed; `pnpm check` passed after the two API reports were refreshed.
- Tracer gate (Task 1): `health-drain` passed, then re-run green with the rest before expanding. A 10 s request in flight at SIGTERM returned 200; `/readyz` went 503 while `/livez` stayed 200; a new `/v1/slow` request got 503; the completion line `fixture.slow.done` was logged; the process exited 0 in under 20 s.
- The acceptance grep `keepAliveTimeout: 65000\|keepAliveTimeout: 65_000` on `http.ts` prints `0`, not `1`: the option is written `keepAliveTimeout: KEEP_ALIVE_TIMEOUT_MS` with the constant `= 65_000`. The intent (the value is explicit, D-07) is met and the options test asserts `app.initialConfig.keepAliveTimeout === 65000`; I did not open another chassis PR to change the spelling.
- Task 2 cases (one per behaviour bullet): preset options and `hasPlugin('@fastify/otel')`; forged `x-request-id` never logged and a `traceparent` trace id logged; missing response schema stops start-up and `prefixItems` rejects `[1,"a"]` and `["a",1,2]`; 19000 ms is an error and 18000 is accepted; an idle keep-alive socket held 11 s is reused (one connection).
- Task 3 verify command, run as written in `/home/user/set-piece-project` (`.work/published.txt`, 8 lines):

```
published-check @outer-pale/chassis-authz@0.1.1 ok
published-check @outer-pale/chassis-core@0.1.1 ok
published-check @outer-pale/chassis-db@0.1.1 ok
published-check @outer-pale/chassis-eslint-config@0.1.1 ok
published-check @outer-pale/chassis-events@0.1.1 ok
published-check @outer-pale/chassis-http@0.1.1 ok
published-check @outer-pale/chassis-testing@0.1.1 ok
published-check @outer-pale/chassis-tsconfig@0.1.1 ok
```

- `jit:run`: triage said run; skipped by decision (real child-process and socket tests pin the behaviour; the generator agent is not available in this run); recorded in the PR body.

## Checkpoints auto-resolved (D-14)

- Package legitimacy (one check for the first lockfile commit, per RESEARCH): approved `fastify` 5.12.8 and `@fastify/otel` 1.0.2. Evidence: `npm view` shows repositories `fastify/fastify` and `fastify/otel`; fastify 5.12.8 was published 2026-11-02 and `@fastify/otel` 1.0.2 on 2026-11-25, both older than the 3-day `minimumReleaseAge` (today 2026-12-01); `pnpm install` reported "Lockfile passes supply-chain policies" and no install script outside `allowBuilds`.

## Deviations from Plan

**1. [Rule 3 - Blocking] `http()` is async.** `@fastify/otel` must be registered with `await`, so the plan's "returns a Fastify 5 instance" is a Promise of one. Plans 02-11 onward and the template must `await http(...)`.

**2. [Rule 1 - Bug] The 10 s `connectionTimeout` killed long routes.** The first drain run failed with a socket reset at 10.6 s. The fix raises the socket timeout for a route's duration (see decisions). My first version reset it to 10 s afterwards, which also closed idle keep-alive sockets after 10 s; the Pitfall 6 test caught it and the reset now returns to the keep-alive timeout.

**3. [Rule 3] Drain gate in our own hook.** `return503OnClosing` and `app.close()` alone would refuse new connections and 503 `/livez`, so `/readyz` and `/livez` could not be probed during the drain as REQ-3.11 requires. See decisions.

**4. [Rule 2] Extra export.** `createLifecycle` is now exported from chassis-core (needed for isolated tests); both API reports were updated.

**5. Schema scope and `return503OnClosing` test.** `query` schemas are optional (see decisions). `return503OnClosing` is not visible in `initialConfig`, so the options test does not assert it; the drain behaviour is tested through the real process instead.

**6. TDD order.** The tracer implemented the preset before Task 2's tests were written, so Task 2's options and keep-alive cases did not start red; the schema, timeout and request-id behaviour tests were written against code that already existed. The two failures they found (deviation 2, and `socket.setTimeout` missing on `inject`'s fake socket) were fixed before the commit.

## Pending

- Host evidence stays with plan 02-24 (the `docker stop` drain with a span in otel-lgtm).
- Setpiece can install 0.1.1 only with a `read:packages` grant (D-13, D-15); nothing here reads the registry locally.
- 504 enforcement of `timeoutMs`, Problem responses and token verification are plans 02-11 to 02-13; the 503 drain response is a minimal `application/problem+json` body until plan 02-11.

## Known Stubs

None.

## Threat Flags

None. T-02-29 (`x-request-id` ignored, tested), T-02-30 (routes without schemas refused, 2020-12 validation tested) and T-02-31 (timeout cap, 10 s connection timeout) each have a passing test. T-02-SC: only the two cleared packages were added.

## Self-Check: PASSED

Chassis commits `dc3edad`, `67436c3`, `e18bf1d` are on the PR branch and `ef78ca8` is the squash on chassis `main`; the files above exist in the chassis tree; the `verify-published` log shows eight `published-check ... @0.1.1 ok` lines.
