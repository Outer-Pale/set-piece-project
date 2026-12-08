---
phase: 02-a-person-reaches-a-chassis-service-through-the-edge
plan: 22
subsystem: platform
tags: [compose, dev-overlay, build, ci, shellcheck]
requires: ["02-21", "02-07"]
provides:
  - "scripts/build-local and scripts/up --dev"
  - "compose.dev.yaml (overrides only) and its dev-overlay check"
  - "scripts-lint workflow"
affects: ["02-24"]
key-files:
  created:
    - scripts/build-local
    - compose.dev.yaml
    - .github/workflows/dev-overlay.yml
    - .github/workflows/scripts-lint.yml
  modified:
    - scripts/up
    - spike/tests/telemetry.sh
status: complete
completed: 2026-12-08
---

# Phase 2 Plan 22: Local image builds, the dev overlay rule, and Phase 1's spike routes kept Summary

Delivered on PR #37 with plan 02-21. The host proof of `scripts/up --dev` is plan 02-24, as the plan says.

## What was built

- `scripts/build-local`: builds every `services/*` image from the repository root with the package token only as the BuildKit secret `id=npm` (default `~/.config/setpiece/packages-token`), tags `setpiece/<svc>:<hash>` from the service's files (Dockerfile included, so the base digest), its contract, the lockfile and workspace files, and writes `IMAGE_<SVC>=<tag>` to `.env.dev`. Exits 2 when the token file is missing.
- `scripts/up --dev`: refuses on a host with `/etc/setpiece/deployed`, runs `build-local` every time, loads `.env.dev`, sets `SEED_TEST_USERS=true`, and adds `compose.dev.yaml`.
- `compose.dev.yaml`: per service, the source mounted read-only at `/app/src` and `node --watch`. No `image`, no `build`. Config files are not mounted; a config change needs the rebuild the next `--dev` does.
- `dev-overlay.yml`: fails when any service in `compose.dev.yaml` sets `image` or `build`.
- `scripts-lint.yml`: `shellcheck -x` and `bash -n` on every shell script in `scripts/`.
- Spike routes (Task 2): the overlay's Kong mounts `kong/kong.spike.yaml`, and K-4 reads `organization[alias].tenant_id[0]`. Both landed with plan 02-21.

## Checks

- The dev-overlay expression, run with both mikefarah yq 4 (as on the runner) and python yq: the committed file gives no names; adding `image: x` to `sample` prints `sample`, adding `build: .` to `edge-auth` prints `edge-auth`, so the step exits non-zero.
- `shellcheck -x` on the seven scripts: clean. `docker compose -f compose.base.yaml -f compose.services.yaml -f compose.dev.yaml config`: valid.
- Agent review of the increment: no blocking findings.

## Deviations

- `scripts/up --dev` sources `.env.dev` with `set -a` rather than passing `--env-file`; the interpolation is the same.
- K-4 lives in `spike/tests/k4.sh`, not in `scripts/spike-check` itself, so the plan's grep on `spike-check` doesn't apply.
- Out of the file list: `spike/tests/telemetry.sh`'s I-3 checks now grep a here-string, fixing a `pipefail` broken-pipe failure seen in one stack run.
- The dev-overlay check sees literal keys only; `extends:` or YAML merge keys could hide an image. No file uses them.
