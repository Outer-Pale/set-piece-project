---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 30
subsystem: e2e
tags: [e2e, edge-auth, sample, jwks, two-process]
requires: ["02-19", "02-17", "02-12"]
provides:
  - "platform/e2e (platform-e2e): a test-only workspace package that runs edge-auth and sample as separate processes"
affects: [02-20, 02-25]
tech-stack:
  added: []
  patterns: ["each service started from its own entry file, no source import (ADR 0002)", "recording pass-through in front of edge-auth to prove sample fetched the JWKS"]
key-files:
  created:
    - "platform/e2e/package.json, edge-to-sample.test.ts"
    - "platform/e2e/fixtures/tenants.yaml, clients.json, listen-port.mjs"
key-decisions:
  - "Both services hard-code port 8080, so a test-only --import preload (listen-port.mjs) moves a listen on 8080 to E2E_PORT instead of changing service code"
  - "JWKS fetch is proven by a small HTTP pass-through between sample and edge-auth that records request paths"
metrics:
  tasks: 2
  completed: 2026-12-01
status: complete
plan_head_before: 6aa3df9d62672a333358fb784c29417a09ca8679
plan_head_after: 8ed166a3c97ba2b6d7e132c5f83a50f8b3f762e7
actuals:
  tokens: 6000
  tasks: 2
  commits: 1
---

# Phase 2 Plan 30: edge-auth to sample, two processes, no Kong Summary

`platform/e2e` starts the real `edge-auth` (with a generated Ed25519 key under `.work/e2e/`) and the real `sample` as child processes. A Keycloak-like RS256 person token goes through `/v1/authorize` and the returned internal token gets 200 from `sample`'s `/v1/examples/42` with the dev tenant. `sample` takes its keys from `edge-auth`'s JWKS URL via `AUTH__JWKS_URL` and its issuer name via `AUTH__ISSUER`.

## Commits (Setpiece, branch claude/out-195-phase-2, pushed)

- `8ed166a` test(02): edge-auth to sample over two processes, no Kong (both tasks)

## Evidence

- `pnpm --filter platform-e2e test`: 1 file, 4 tests passed (positive case with 200 and body `{id:"42",tenant:<dev>}`; token from another key 401; token for another service (`aud` mismatch) 401; sample configured for another issuer 401).
- The positive case asserts the pass-through saw `GET /.well-known/jwks.json`.
- `grep -rn "services/sample/src\|services/edge-auth/src" platform/e2e/*.ts | grep -v "main.ts" | wc -l` prints `0`.
- No file under `.work/` is tracked (`git check-ignore` confirms).

## Checkpoints auto-resolved (D-14)

- Tracer gate after Task 1: all four cases were written and run together; green end to end, expanded (no red phase, as the cases were written against already-built services).
- Package legitimacy: no new package; `vitest`, `@types/node` and `@outer-pale/chassis-testing` come from the workspace catalog.

## Deviations from Plan

**1. [Rule 3 - Blocking] Port override.** The plan says `PORT` free, but neither service reads `PORT`; both listen on 8080. Instead of editing service code, a test-only preload (`fixtures/listen-port.mjs`, `--import`) rewrites a listen on 8080 to `E2E_PORT` on 127.0.0.1.

**2. Environment names.** Per 02-12 and 02-19, `sample` uses `AUTH__JWKS_URL` and `AUTH__ISSUER` (the plan text said `CHASSIS_AUTH_*`); `edge-auth` uses `KEYCLOAK_JWKS_URL`, `KEYCLOAK_ISSUER`, `EDGE_AUTH_ISSUER`, `TENANTS_FILE`, `CLIENTS_FILE`.

**3. JWKS proof by pass-through** rather than a log line, since the services do not log inbound requests.

**4. One commit** for both tasks (the four cases were written together).

## Pending

- In Setpiece CI the test runs after plan 02-20's `services` job installs the chassis packages (D-13 grant). Locally it ran against the dev-only 0.1.3 tarballs.

## Known Stubs

None.

## Self-Check: PASSED

`platform/e2e/package.json`, `edge-to-sample.test.ts`, `fixtures/{tenants.yaml,clients.json,listen-port.mjs}` exist; commit `8ed166a` is on `origin/claude/out-195-phase-2`.
