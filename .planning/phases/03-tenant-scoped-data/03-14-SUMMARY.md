---
phase: 03-tenant-scoped-data
plan: 14
subsystem: host-checks
tags: [data-check, k6-check, shell, shellcheck, rls, etag, idempotency]
requires: ["03-11"]
provides:
  - "scripts/data-check with subcommands tenant, etag, idempotency, order, readiness for the host run in plan 03-21"
  - "scripts/k6-check with subcommands run and list: K-6 from every <svc>-migrate container"
  - ".github/workflows/data-check-lint.yml (shellcheck, bash -n, help counts)"
affects: [03-21]
key-files:
  created:
    - scripts/data-check
    - scripts/k6-check
    - .github/workflows/data-check-lint.yml
key-decisions:
  - "data-check inserts the second-tenant row as the Postgres superuser over TCP inside the postgres container, with the password read from the secret file there into PGPASSWORD (never on a command line or in output)"
  - "Every row or pgmigrations change is undone by an EXIT trap (T-03-53)"
  - "k6-check reads node from `docker image inspect` Config.Entrypoint and runs a positive control that must connect (T-03-55)"
requirements-completed: [DATA-01, DATA-02, DATA-03, DATA-04, DATA-05]
status: complete
commits: 3
plan_head_before: d8b4135795e12eca8b1a922d7ea29e89a5b23511
plan_head_after: c6f0f6b50114d38357e3b26777f7cde24c17cedd
actuals:
  tokens: 9000
  tasks: 2
  commits: 3
---

# Phase 3 Plan 14: The host check scripts Summary

Two host scripts, written and linted now, run on `harry-msi-server` in plan 03-21: `scripts/data-check` for the through-Kong tenant, ETag, idempotency, start-order and readiness checks, and `scripts/k6-check` for K-6 repeated from a real migrate container.

## Commits (branch claude/out-196-phase-3)

- 9a7259d feat(03): data-check tenant check through Kong and its lint workflow (Task 1, tracer)
- eb52fbf feat(03): data-check etag, idempotency, order, readiness and k6-check (Task 2)
- c6f0f6b fix(03): silence shellcheck SC2329 on the trap-invoked cleanup

## Subcommands

`scripts/data-check`: `tenant` (foreign row 404, own row 200), `etag` (ETag "1"; PATCH 428, stale 412, current 200 with ETag "2"), `idempotency` (replay of status, Location, body; 422; 400), `order` (migrate exit 0 and finished before sample started), `readiness` (503 while the last `pgmigrations` row is gone, 200 after, StartedAt unchanged).
`scripts/k6-check`: `run`, `list`.
Each prints `PASS <name>` or `FAIL <name>: <reason>` and exits non-zero on any failure. Tokens are fetched through Kong with `--cacert`, never `-k`, and never printed.

## Checks run

- `shellcheck`, `bash -n` on both scripts: clean locally. `--help` counts: data-check 5, k6-check 2.
- Acceptance greps: fixed tenant UUID 1; `8083`, `5432`, `Config.Entrypoint` each present; no diff to `deploy/tenants.yaml` or `keycloak/` against the Phase 2 branch.
- CI `data-check-lint` run **46584080147** on c6f0f6b: success. (Run 46583808452 on eb52fbf failed: CI's newer shellcheck reports SC2329 on the trap-called `cleanup`; fixed in c6f0f6b.)
- The scripts themselves were not executed: they need Docker, Kong and Postgres (no daemon here).

## Deviations from Plan

**1. [Rule 1 - Bug] shellcheck SC2317/SC2329** on the trap-invoked `cleanup`, reported by CI's newer shellcheck. Fixed with a scoped `disable` directive and a comment.

**2. Task 1 workflow covered data-check only.** `k6-check` did not exist at the tracer commit, so the workflow referenced it only from task 2's commit.

## Assumptions to reconcile in 03-21 (Phase 1 is not merged)

- `scripts/compose` exists (plan 03-13); the Kong certificate is `secrets/kong-tls.crt`; the test password file is `secrets/keycloak-test-password` (as in 02-23).
- Postgres container `postgres`, superuser `postgres`, secret `/run/secrets/postgres_password` (03-11's assumption); database `sample`; table `examples` with `tenant_id, id, version, name`.
- Template v3 routes (03-19): `POST /v1/examples` with `{"name"}` answers 201 and a body with `id`, and a `Location` header; Problem codes appear as `code` or the end of `type`. Env vars `EXAMPLES_PATH`, `DATA_DB` and others allow overrides.
- Compose service names `sample`, `sample-migrate`, `connect`; a network name ending `_data`.
- The readiness check assumes `/readyz` notices a removed `pgmigrations` row within 30 s (03-17's design).

## Checkpoints auto-resolved (D-14)

None.

## Pending (needs the host)

- Running both scripts: plan 03-21 on `harry-msi-server`, outputs saved to `03-EXIT-EVIDENCE.md`.
- The running-twin 409 is not in data-check; chassis and Setpiece CI prove it (03-15, 03-20).

## Needs Harry: tags

None.

## Known Stubs

None.

## Threat Flags

None.

## Self-Check: PASSED

scripts/data-check, scripts/k6-check, the workflow and commits 9a7259d, eb52fbf, c6f0f6b exist on the branch and are pushed.
