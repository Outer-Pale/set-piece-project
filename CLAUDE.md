# set-piece-project

The Setpiece builds repository: the platform's services and their contract packages are built here (ADR 0002), next to the decision records, epic folders, process docs and the scripts that check them. The chassis and service template are built in `Outer-Pale/chassis`; each product application gets its own repository later. `Outer-Pale/setpiece` is unused.

@.planning/PROJECT.md
@.planning/ROADMAP.md
@.planning/STATE.md

# Commands

Run from the repo root with Node 26 and pnpm via corepack (`package.json` pins both). The `adr-*` scripts need nothing installed. Service work needs `pnpm install`, which reads the chassis packages from GitHub Packages with a token in `~/.config/setpiece/packages-token`.

- `node scripts/adr-check.mjs`: format check for `docs/chassis/adr/`. It runs in the `ci` workflow and must pass before a PR.
- `node scripts/adr-build.mjs --check`: fails if `docs/chassis/adr-combined.md` is stale. To rebuild it, run `node scripts/adr-build.mjs` and commit the output.
- `node scripts/adr-trace.mjs`: checks the two-way trace between the chassis records and `docs/chassis/chassis-requirements.md`.
- `node scripts/adr-links.mjs`: probes every cited URL. It needs network access and isn't in CI.
- `node platform/generate/main.ts --check`: fails if a generated platform file (`kong/kong.yaml`, `compose.services.yaml`, `keycloak/realm*.json`, `edge-auth/clients.json`) is stale. To regenerate, run `pnpm platform:generate` and commit the output. It runs in the `generate` workflow.
- Other CI workflows: `services` (builds and tests each changed service on the chassis packages), `stack` (Phase 1's stack checks with `scripts/up` on a runner), `edge` (Phase 2's S1 edge and container checks with `scripts/up --dev`), `scripts-lint` (`shellcheck -x` on `scripts/`).
- `node scripts/authz-contract-check.mjs`: checks that the copies of the grant command and the `/v1/grants` and `/v1/revokes` bodies in `contracts/permissions/` match what chassis-authz ships (D-16). It runs in the `services` workflow.
- `node --test platform/images/init/test/ scripts/test/`: the script and init-image tests. They need no Docker and no chassis packages, so they run in the cloud session. Tests that need the `yaml` package skip when it isn't installed, because `repo-checks` runs them with no install.
- `pnpm --dir platform/generate test`: the generator tests (vitest).
- API contract lint, which CI runs in the `services` workflow: run it before pushing a change to a route. It reads the committed contract, so export that first: `pnpm exec chassis openapi export --routes src/routes/index.ts --out ../../contracts` in `services/<service>`. Then `npm install --prefix /tmp/spectral --ignore-scripts @stoplight/spectral-cli@6.17.1` once, then `/tmp/spectral/node_modules/.bin/spectral lint contracts/*/openapi.yaml --ruleset services/sample/node_modules/@outer-pale/chassis-http/contract/spectral.yaml --fail-severity error`. A route that answers with `items` must take `pageSize` and `pageToken`.
- `scripts/chain-check`: Phase 4's chain tests against a running stack (`scripts/up --dev` first, `.env.dev` sourced). It runs in the `stack-chain` workflow and refuses a deployed host.
- `scripts/secret-set <name>`: supplies or changes a secret marked `supplied` in `platform/secrets.base.yaml`; the next `scripts/up` or Coolify redeploy picks it up. The container that mounts it must treat an empty file as not set.
- `scripts/slot-recovery <svc>`: the replication-slot recovery runbook. Stack only; its test-only override is outside `scripts/up`.
- `scripts/authz-check` (host only, on `harry-msi-server`): the Phase 5 host check. `--list` shows the host tests and the skips with reasons; `--dry-run` touches nothing.
- The chain stand-in in `platform/chain/ci/` stays for the fast `chain` job; the Compose proof is the `stack-chain` workflow on Phase 1's stack.

# Sources and authority

- `docs/adr/` holds the 29 master records. They are locked and win over everything else. Don't edit them unless Harry asks.
- `docs/chassis/adr/` holds the chassis records, all Proposed and 14 of them superseded. Edit the records, never `docs/chassis/adr-combined.md`, which is generated.
- After the master records, authority runs: `epics/E01-…/notes/design-checkpoint.md` (rulings R-0 to R-16, punch list P-1 to P-15, §6 build plan), then `checkpoint-scenarios.md`, then the chassis records. The full order is in `docs/process/overnight-project-instructions.md`.
- Linear project descriptions and epic plans are indexes, never sources. Cite a file and section for every requirement or decision.
- ADR 0017 in the chassis set was removed on purpose (`KNOWN_GAPS` in `scripts/adr-lib.mjs`). Don't reuse the number or "fix" the gap.

# Where work happens

- Planning runs through GSD (`.planning/`, milestone v1.0 Walking skeleton): 7 phases derived from the requirements in `.planning/REQUIREMENTS.md`, not from the epic split. Each phase has one parent Linear issue (team OUT, OUT-194 to OUT-200 for Phases 1 to 7), and each GSD plan becomes a sub-issue of it. Chassis work is planned inside the phase that needs it. Design-checkpoint §6 and the epic folders are reference for ordering, risks and checks. The specs and plans in `epics/<CODE>-…/notes/` are reference for a phase. Their issue lists were retired on 30 Nov 2026, and the old Linear issues are canceled: don't follow them.
- Commit and PR titles use `<type>(<phase>): <what> (<OUT-NNN>)`, for example `fix(02): … (OUT-225)`. The type follows the change (docs, feat, fix, ci); the scope is the phase number. Name the plan's sub-issue, not the phase parent: a merged PR that names an issue marks it Done in Linear.
- Claude may squash-merge its own PRs here once CI is green.
- The stack is code: `scripts/up` brings it up on any Docker host. Checks run in Actions (`stack`, `edge`) or in a cloud session with Docker: run `docker info` first, and start the daemon with `scripts/cloud-dockerd`. The host `harry-msi-server` (stacks in `/opt/stacks`) is only for capacity, deploys and `cosign verify` (Harry, 7 Dec 2026).

# Gotchas

- When `KONG_PUBLISH_PORT` isn't 443, `PUBLIC_URL` must end in that port; `scripts/up` refuses a mismatch. The workflows use 8443.
- curl to the local Kong needs `--noproxy '*' --cacert secrets/kong_tls.crt`.
- Kong must start after the routed services (`depends_on` in the generated Compose file): it keeps a failed DNS lookup, and no DNS TTL setting fixes that.
