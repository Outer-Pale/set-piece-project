---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 02
subsystem: platform-generator
tags: [generator, keycloak, realm, tenants, ci, typebox, yaml]
requires: []
provides:
  - "pnpm platform:generate with --check (deterministic, atomic writes)"
  - "deploy/tenants.yaml schema and loader (TenantsSchema, loadTenants)"
  - "keycloak/realm.json generated deploy realm"
  - "generate-check CI job"
affects: [02-05, 02-07, 02-08, 02-17, 02-27, 02-28]
tech-stack:
  added: [yaml 2.9.1, typebox 1.4.7, vitest 5.1.2]
  patterns: ["generate(inputs) -> Map<path,string> with write and --check modes", "standalone pnpm project with its own lockfile"]
key-files:
  created:
    - package.json
    - pnpm-lock.yaml
    - .node-version
    - .github/workflows/generate.yml
    - platform/generate/package.json
    - platform/generate/pnpm-workspace.yaml
    - platform/generate/pnpm-lock.yaml
    - platform/generate/main.ts
    - platform/generate/emit.ts
    - platform/generate/tenants.ts
    - platform/generate/realm.ts
    - platform/generate/test/main.test.ts
    - deploy/tenants.yaml
    - keycloak/realm.json
  modified:
    - .gitignore
key-decisions:
  - "Dev tenant: alias dev, id 6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90 (A14); changing it later touches every row, event and RLS policy"
  - "client_id claim uses oidc-usersessionmodel-note-mapper with note clientId in the shared edge scope; unproven (RESEARCH A5), plan 02-05's realm job proves or fixes it"
  - "Edge client is public with redirectUris [] for now; later plans fill sign-in details"
metrics:
  duration: "about 15 min"
  completed: 2026-12-01
status: complete
actuals:
  tokens: 9000
  tasks: 2
  commits: 3
plan_head_before: fc16f5d44f72a2b8f1df0abd76e9d24871c9e139
plan_head_after: fbfc9a99d982e278dd95a0617aa372950db218c4
---

# Phase 2 Plan 02: The platform generator, from tenant list to Keycloak realm Summary

`pnpm platform:generate` turns `deploy/tenants.yaml` into `keycloak/realm.json` deterministically; `--check` names every stale or missing file, and a CI job runs the tests, the check and `git status --porcelain` on every push.

## Commits

- `75322bc` feat(02): add platform generator with realm output (OUT-195)
- `2922021` ci(02): show what the stale check found (OUT-195)
- `fbfc9a9` ci(02): ignore .work/ in the repository (OUT-195)

## Legitimacy checked (D-14), 2026-12-01

Task 1 (checkpoint, resolved by the executor under D-14):

| Package | Registry | Repository found | Version |
|---------|----------|------------------|---------|
| yaml | npm | github.com/eemeli/yaml | 2.9.1 |
| typebox | npm | github.com/sinclairzx81/typebox | 1.4.7 |
| vitest | npm | github.com/vitest-dev/vitest | 5.1.2 |
| turbo | npm | github.com/vercel/turborepo | 2.11.13 |
| jose | npm | github.com/panva/jose | 6.2.19 |
| copier | PyPI | github.com/copier-org/copier | 9.19.1 |
| zizmor | PyPI | github.com/zizmorcore/zizmor | 1.33.1 |

All repository URLs matched the expected ones. The SUS flags were recency only; `minimumReleaseAge: 4320` holds back anything younger than 3 days. `@testcontainers/keycloak` (SLOP) was never installed. Only yaml, typebox and vitest were installed in this plan; the pnpm install ran under `trustPolicy: no-downgrade`, `strictDepBuilds: true`, empty `allowBuilds`, and no install script ran.

## Checkpoints auto-resolved (D-14)

- Task 1 package legitimacy: approved as recorded above.

## Checks run

- `pnpm --dir platform/generate test`: 12 passed (bad-tenant table, five realm settings, write idempotence, `--check` on missing/changed files, stale after a tenants change).
- `pnpm platform:generate --check`: "Generated files are current (1)." Run twice with write: no diff.
- Appending one space to `keycloak/realm.json`: `--check` exits 1 and prints `keycloak/realm.json (differs)`.
- `git diff --quiet HEAD -- .github/workflows/ci.yml`: unchanged.
- `generate` workflow on `fbfc9a9`: success (the earlier two commits ran red, see deviations).

## Deviations from Plan

**1. [Rule 3 - Blocking] pnpm 12 writes a root `pnpm-lock.yaml` on any run**
- Found during: Task 2 verify. Running `pnpm platform:generate` in the root creates a lockfile pinning pnpm itself, which would make CI's `git status --porcelain` fail.
- Fix: committed the root `pnpm-lock.yaml` (not in the plan's file list).
- Commit: 75322bc

**2. [Rule 3 - Blocking] `allowBuilds` must be a mapping in pnpm 12**
- `allowBuilds: []` is rejected; used `allowBuilds: {}`. Same intent (no build scripts allowed).

**3. [Rule 3 - Blocking] `.work/` was not ignored in CI**
- The tests write scratch copies under `.work/` (not `/tmp`); the local startup hook ignores it but CI has no such exclude, so the stale check saw an untracked `.work/`. Added `.work/` to `.gitignore`; added a diagnostic print to the final workflow step (it shows what is dirty).
- Commits: 2922021, fbfc9a9

## Known Stubs

None. `redirectUris: []` on the edge client is intentional for this slice; plans 02-05 and later add sign-in details.

## Pending / not proven here

- The exact Keycloak mapper JSON (audience, `client_id` note, organization mapper) is unproven until plan 02-05's realm import job runs (RESEARCH A5).
- The `generate` workflow's negative case (CI red on a stale commit) was proven locally with the one-byte change, and in CI by the earlier failing runs for the dirty tree, not with a deliberately stale pushed commit.
- GitHub Actions pins: checkout v7.0.1, setup-node v7.1.0, pnpm/action-setup v6.1.1 (SHAs from `git ls-remote`). `gh` had no repo access for tag lookup at first; the Actions runs API worked afterwards.

## Self-Check: PASSED

All 14 plan files plus root `pnpm-lock.yaml` exist; commits 75322bc, 2922021, fbfc9a9 are on `claude/out-195-phase-2` and pushed.
