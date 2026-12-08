---
phase: 04-events-through-the-outbox
plan: 04
subsystem: platform-init-image
tags: [connect, debezium, cosign, ghcr, init-image]
requires: []
provides:
  - platform/images/init/connector-up.sh (the <svc>-connector entry point)
  - ghcr.io/outer-pale/setpiece-init, signed keyless, pinned by digest in pin.env
  - scripts/env-dev-init-image.mjs (writeInitImagePin)
  - HARRY-ACTIONS.md for Phase 4
affects: [04-14, 04-29, 04-30]
key-files:
  created:
    - platform/images/init/Dockerfile
    - platform/images/init/connector-up.sh
    - platform/images/init/pin.env
    - platform/images/init/test/connector-up.test.mjs
    - platform/images/init/test/stub-connect.mjs
    - scripts/env-dev-init-image.mjs
    - scripts/test/env-dev-init-image.test.mjs
    - .github/workflows/init-image.yml
    - .planning/phases/04-events-through-the-outbox/HARRY-ACTIONS.md
decisions:
  - "Base image alpine 3.22 (index digest 49340b34...898f, resolved 2026-12-01); Docker Hub rate-limited the lookup of 3.24, so the digest already in hand was used"
status: complete
commits: 4
plan_head_before: 1defb2b
plan_head_after: see the final docs commit
actuals:
  tokens: 14000
  tasks: 3
  commits: 4
---

# Phase 4 Plan 04: The platform init image Summary

The init image (bash, curl, jq, `connector-up.sh`) is built, pushed to GHCR, signed keyless and pinned by digest from a green `init-image` run on the phase branch; the connector script is proven against a stub Connect for every outcome without Docker.

## Tasks

| Task | Commit | Result |
|------|--------|--------|
| 1 Tracer: connector-up.sh and stub Connect | bbe8e02 | RUNNING first time: one PUT with the file's bytes, PASS, exit 0 |
| 2 Outcomes and the .env.dev pin helper | e7604f2 | task FAILED then repaired, never RUNNING, Connect late, Connect never up, PUT 400, usage error; pin helper replaces the old line and refuses a bad pin |
| 3 Workflow, Dockerfile, pin, HARRY-ACTIONS | 732e9fe (workflow, Dockerfile), final docs commit (pin, HARRY-ACTIONS, SUMMARY) | green run, digest, both cosign outcomes |

The tracer's test file already held every outcome case (they passed with the first script), so Task 2 added only the pin helper and its test.

## Evidence

- `node --test platform/images/init/test/ scripts/test/env-dev-init-image.test.mjs`: pass 10, fail 0 (7 connector cases, 3 pin cases). `shellcheck` and `bash -n` clean.
- Workflow run `init-image` id **46602717101** on `claude/out-197-phase-4` at 732e9fe: jobs `test` and `image` both success.
- Digest: `sha256:294774def4af76726a2527a3afdde27d739ad611cfbc95abb3d8afaa9783f864`
- Log, last line: `IMAGE_INIT=ghcr.io/outer-pale/setpiece-init@sha256:294774def4af76726a2527a3afdde27d739ad611cfbc95abb3d8afaa9783f864`
- Passing verify: `PASS cosign verify: identity https://github.com/Outer-Pale/set-piece-project/.github/workflows/init-image.yml@refs/heads/claude/out-197-phase-4`
- Refused verify: `PASS cosign verify refused identity https://github.com/Outer-Pale/set-piece-project/.github/workflows/other.yml@refs/heads/claude/out-197-phase-4` (the step fails the job if cosign accepts it)
- `grep -c "restart?includeTasks=true&onlyFailed=true" connector-up.sh` is 1; every `uses:` in the workflow (7 of 7) is pinned by a 40-hex SHA; `git check-ignore -q .env.dev` exits 0.
- The `writeInitImagePin` helper was run against the real `pin.env` in a scratch directory and wrote the exact line.

## Deviations from Plan

- The task 3 verify command uses `gh run list`/`gh run view`, which this session cannot use (only REST works). Run state and logs were read through `gh api` instead; the same log lines were checked.
- `docker/build-push-action` is run with `provenance: false` so the pushed digest is the single image manifest that cosign signs and the host pulls. Not in the plan; no plan text depends on attestations of the init image.

## Checkpoints auto-resolved (D-14)

None.

## Pending (needs host or Harry; nothing faked)

- The image has not been pulled or run in Docker (no daemon here). Running it in a `<svc>-connector` container is plan 04-14 (generation) and 04-29 (host).
- GHCR pull from `harry-msi-server` needs Harry's login or a public package (HARRY-ACTIONS.md).
- The `refs/heads/main` identity is re-proven after the OUT-197 merge (E7-G-8).
- `scripts/build-local` and `scripts/secrets-init` do not exist on this branch; HARRY-ACTIONS "Reconcile" records the calls they must make.

## Known Stubs

None.

## Threat Flags

None. T-04-09 to T-04-12 mitigated as planned (exact cosign identity with a refused wrong path, no config in output as the 400 test asserts, `USER 65532:65532`, alpine and actions pinned).

## Self-Check: PASSED

All nine listed files exist; commits bbe8e02, e7604f2 and 732e9fe are on the branch.
