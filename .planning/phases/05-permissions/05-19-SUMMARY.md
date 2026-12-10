---
phase: 05-permissions
plan: 19
subsystem: platform-generator
tags: [clients.json, calls, declarations, edge-auth, acceptsOnBehalfOf]
requires:
  - phase: 05-permissions
    provides: 05-02 declarations v1 with calls, authz and acceptsOnBehalfOf (chassis a3f584a)
provides:
  - vendored declarations.v1.json identical to chassis a3f584a
  - the calls part of edge-auth/clients.json, generated
  - edge-auth ClientsSchema accepts calls
  - generator refusal of acceptsOnBehalfOf outside permissions
affects: [05-20, 05-21, 05-22]
key-files:
  modified:
    - platform/generate/schema/declarations.v1.json
    - platform/generate/inputs.ts
    - platform/generate/clients.ts
    - platform/generate/test/clients.test.ts
    - platform/generate/test/kong.test.ts
    - platform/generate/test/golden/clients.json
    - services/edge-auth/src/inputs.ts
    - services/edge-auth/src/types.ts
    - services/edge-auth/test/startup.test.ts
    - edge-auth/clients.json
    - compose.services.yaml
  created:
    - platform/generate/test/fixtures/declarations/permissions.json
key-decisions:
  - "clients.json always carries a calls object (empty today); only services with non-empty calls get a key; values sorted and unique"
  - "buildClients refuses a calls entry naming no declared service, listing every one"
status: complete
commits: 3
plan_head_before: 73176ac96053ef060cf2edba21de3f41cde05652
plan_head_after: 978e3f6a88af16d14a0ad1babf654be2491c4ff7
actuals:
  tokens: 12000
  tasks: 3
  commits: 3
---

# Phase 5 Plan 19: The calls part of clients.json Summary

The generator now writes a `calls` part into `edge-auth/clients.json` (per service, the sorted audiences it declares), edge-auth accepts it at start-up, the vendored declarations schema matches chassis a3f584a, and `acceptsOnBehalfOf` is refused on any service but `permissions`.

## Commits (Setpiece, branch claude/out-198-phase-5)

- 25a4913 feat(05): the calls part of clients.json and the vendored declarations schema
- f60402e feat(05): refuse acceptsOnBehalfOf outside permissions
- 978e3f6 feat(05): regenerate clients.json with the calls part

## Verification

- `cmp platform/generate/schema/declarations.v1.json <(git -C ../chassis show a3f584a:packages/chassis-core/schema/declarations.v1.json)` exited 0 (the chassis checkout was still at d19ee71, so the file was read from a3f584a with `git show`).
- `pnpm --dir platform/generate test`: 19 files, 192 tests passed. New named cases: `clients: the calls part lists each service's declared audiences`, `on-behalf-of-only-permissions`, `on-behalf-of-permissions-allowed`, `service-routes-not-served`, `calls-unknown-service-refused`.
- edge-auth: `startup: clients.json with a calls part is accepted` passed; full edge-auth run 5 files passed, 1 skipped (45 tests passed, 6 skipped).
- `node platform/generate/main.ts --check`: "Generated files are current (11)".
- `jq -e '.calls.sample == ["permissions"]' platform/generate/test/golden/clients.json`: true.
- `generate` workflow for 978e3f6: success, run 46655670720 (read through the REST API). Also green on that commit: compose, kong, repo-checks, data-check-lint, edge-check-lint, slot-recovery-lint. `chain` and `realm` were still running when I last looked.

## Deviations from Plan

**1. [Rule 1 - Bug] The permissions fixture uses `"idempotent": false`, not `"none"`.**
Declarations still record idempotency as a boolean (05-02 and the vendored schema at a3f584a); `"none"` fails validation with "must be boolean".

**2. [Rule 3 - Blocking] The sample fixture keeps `"calls": []`.**
Plan asked for `calls: ["permissions"]` in the sample fixture. Twelve other tests build `buildClients` from the sample fixture alone, and the unknown-service refusal would throw for all of them. The golden test and the calls test instead substitute `["permissions"]` in the sample text and load it with the permissions fixture. The golden `clients.json` still has `calls.sample == ["permissions"]`.

**3. [Rule 3] `compose.services.yaml` regenerated.** Its only change is edge-auth's `setpiece.config-hash` label, which hashes clients.json; `--check` requires it to be committed with the new `"calls": {}`.

**4. edge-auth's `Clients` type gained an optional `calls` field** (`services/edge-auth/src/types.ts`), so 05-20 can read it typed.

No golden update switch exists for clients.json; the golden was written with a one-off script under `.work/gold.ts` (not committed).

## Pending

- Nothing needs the host. 05-20 enforces the audience check on the calls part.
- The `services` workflow still fails at start-up (known: chassis tags and the D-13 grant); not this plan's.

## Checkpoints auto-resolved (D-14)

None.

## Known Stubs

None.

## Threat Flags

None. T-05-48 to T-05-50 are mitigated by the generated calls part, `service-routes-not-served` and the generator refusal.

## Self-Check: PASSED

Commits 25a4913, f60402e and 978e3f6 are on the branch and pushed; the files above exist.
