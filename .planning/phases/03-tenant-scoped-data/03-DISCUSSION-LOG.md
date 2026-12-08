# Phase 3: Tenant-scoped data - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-01
**Phase:** 3-Tenant-scoped data
**Mode:** `--auto` (single pass; recommended option chosen for every question; no questions asked of Harry)
**Areas discussed:** Building on Phases 1 and 2, Database access, Declarations hand-off, Migrations and readiness, Roles and secrets, Aggregates, Idempotency, Template and checks, Delivery

[--auto] Selected all gray areas. No pending todos matched Phase 3.

---

## Building on Phases 1 and 2

| Option | Description | Selected |
|--------|-------------|----------|
| Assume both pass; extend their files; reconcile on merge | Harry's 1 Dec ruling; Phase 2 did the same for Phase 1 | ✓ |
| Wait for Phase 1 and 2 to merge before planning | Blocks the pipeline | |
| Write Phase 3's own copies of base files | Two sources of truth | |

**Choice:** recommended (D-01, D-02). Where Testcontainers run (OQ-6): GitHub Actions; host only for Compose-level checks (D-03).

## Database access

| Option | Description | Selected |
|--------|-------------|----------|
| `chassis-http` takes `chassis-db` as optional peer | No cycle; `edge-auth` stays db-free | ✓ |
| `chassis-db` depends on `chassis-http` | Puts HTTP into the data package; cycle risk | |
| Idempotency inside `chassis-db` | Spec places it in `chassis-http` | |

`tenant_id` type: `text` (§4.5 SQL, spec TN-1) ✓ vs `uuid` (not in the sources). One password path `/run/secrets/chassis/db-password` for both containers ✓ vs two paths.

## Declarations hand-off

| Option | Description | Selected |
|--------|-------------|----------|
| Optional additive `database: { poolMax }` in v1 | Generator and `secrets-init` read it | ✓ |
| Declarations v2 | A schema bump for one field | |
| Generator infers a database from `migrations/` | Generator would read service sources, not declarations | |

`idempotent`: three values on `RouteDeclaration`, boolean kept in declarations ✓ vs changing the declarations field type.

## Migrations and readiness

Expected version = last file shipped in the image ✓ vs a version constant in code. Rules as E06 MG-4 ✓.

## Roles and secrets

OQ-5: `secrets-init` writes `<role>.scram` verifiers ✓ (adopted in E06 plan) vs computing in the generator (impossible: committed output, random salt) vs psql `\password` (interactive). Pool-sum: read `max_connections` from `compose.base.yaml` plus a fixed base reservation ✓. Hash labels: keep `setpiece.config-hash` ✓.

## Aggregates

| Question | Selected |
|----------|----------|
| OQ-1: A-6 before events exist | Skip until Phase 4 ✓ (stub publisher rejected) |
| OQ-2: data-migration helper | Move to Phase 4 ✓ |
| OQ-3: "written reason" | `{ reason: string }` option ✓ (lint comment, review rule rejected) |
| `ETag` form | Strong `"n"` ✓ (weak rejected: spec says `"n"`) |

## Idempotency

Route scope = declared `METHOD /path/template` ✓ vs raw URL. Request hash = SHA-256 of canonical JSON of method, route, params, query, body ✓ vs raw body bytes (whitespace would give 422).

## Template and checks

Cross-tenant check through Kong: insert a second-tenant row directly on the host ✓ vs adding a second tenant to the test realm. K6-1 as E06 spec ✓. Exit command as OQ-7 ✓.

## Delivery

Chassis releases stay 0.1.x ✓ (keeps 0.2.0 for Phase 7's upgrade proof) vs a 0.2.0 now. Branch `claude/out-196-phase-3`, one PR ✓.

## Claude's Discretion

Plan split; codegen tool and versions; `Idempotency-Key` header validation; internal file and fixture names.

## Deferred Ideas

A-6 and the data-migration helper (Phase 4); grants and revokes (Phase 5); idempotency pruning and `db.system` (after the skeleton); rollback proof (Phase 7).
