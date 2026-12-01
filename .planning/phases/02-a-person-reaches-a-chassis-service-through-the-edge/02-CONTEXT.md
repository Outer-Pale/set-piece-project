# Phase 2: A person reaches a chassis service through the edge - Context

**Gathered:** 2026-12-01
**Status:** Ready for planning
**Linear:** [OUT-195](https://linear.app/outer-pale/issue/OUT-195/phase-2-a-person-reaches-a-chassis-service-through-the-edge) (parent issue; each GSD plan becomes a sub-issue of it)

<domain>
## Phase Boundary

A person holding a Keycloak access token can call `sample`, a service built from the chassis template, through Kong, and every bad identity is refused. This is the first thin slice through every layer: the first chassis release (`Outer-Pale/chassis`), template v1 and v2, Setpiece CI on the reusable workflow, the real stateless `edge-auth`, the generators (`pnpm platform:generate`), the generated Keycloak realm and Kong. Requirements SVC-01 to SVC-04, IDN-01, IDN-02, IDN-04 and PLAT-03. It covers design-checkpoint §6 steps 2 to 5 and ends at gate G2.

**Runs in parallel with Phase 1** (Harry, 1 Dec 2026). Gate G1 does not block Phase 2. Harry's instruction for this discussion: infer every decision from Phase 1's expected result, assume Phase 1 passes, and fix later if it does not.

</domain>

<decisions>
## Implementation Decisions

Harry chose not to discuss these areas. Every decision below is inferred from the sources, on the assumption that Phase 1 passes. Each one names its source and what changes if the assumption fails.

### Running alongside Phase 1
- **D-01:** Assume G1 is go: the host carries the stack, K-1 and K-2 pass, so **R-0 option A stands** (Kong 3.9 `pre-function`/`post-function` Lua calling `edge-auth`). Build the edge on option A now. If K-1 fails and Harry picks option B, the Kong generator and the `edge-auth` call path are reworked. `edge-auth` itself (a stateless token-exchange service) carries over. — **Reversibility:** costly — option B replaces the generated `kong.yaml`, the Lua and the gateway container in `compose.base.yaml`.
- **D-02:** Order the work so that what CI can prove comes first: the chassis packages, base image, reusable workflow, Setpiece workspace and CI, `chassis-core`, `chassis-http`, `chassis-testing`, template v1/v2 and `sample`'s `inject`-level conformance suite. None of these needs the host. Host-level checks (log driver to the Collector, telemetry in otel-lgtm, exec-form health check, drain under `docker stop`, the Kong-to-`sample` call) come last and run once Phase 1's `compose.base.yaml`, `scripts/up` and `scripts/secrets-init` are merged.
- **D-03:** Phase 2 consumes Phase 1's files (`compose.base.yaml`, the §4.12 networks, `scripts/up`, `scripts/secrets-init`, the hand-written Keycloak realm, the Kong 3.9 container) as Phase 1 defines them. It does not write its own copies. Where Phase 2 needs a file before Phase 1 has merged it, it codes against the shape in design-checkpoint §4.10 and §4.12 and reconciles when Phase 1 merges.
- **D-04:** Phase 1's K-4 (the Keycloak token carries `typ: at+jwt`, the edge client in `aud`, `client_id` and `tenant_id`) is assumed to pass with the five realm settings in §4.6. Step 5's generated realm replaces Phase 1's hand-written one.

### Internal token and edge (E04 Q-1, Q-2, Q-8; step 5)
- **D-05 (Q-1):** Step 4 builds neither C0006 I-6 (the outbound client and token source, which §6 step 3 puts in step 8) nor I-7's key rotation (§4.15 puts it after the skeleton). Keys are still Ed25519 with a `kid`, as REQ-4.5 says.
- **D-06 (Q-2):** The internal token's `iss` is `http://edge-auth:8080`, the base URL of the service that issues it and serves its JWKS, reached by Compose name (M0015). `chassis-http` verifies it as an exact match, and `edge-auth` mints it. It is one config value on each side. — **Reversibility:** reversible — a config value, changed in step together while the skeleton has no outside clients.
- **D-07 (Q-8):** Kong 3.9's upstream keep-alive idle timeout defaults to 60 s (`upstream_keepalive_idle_timeout`). The generated config leaves it at the default, and `chassis-http` sets `keepAliveTimeout` to 65 s. The phase's research confirms the default against Kong 3.9's docs.
- **D-08 (step 5, no spec):** No E05 spec exists. The researcher writes step 5's requirements from design-checkpoint §4.6 and §4.10, scenario S1 and C0006: the stateless `edge-auth` with `/v1/authorize` and its JWKS; `deploy/tenants.yaml`; the generated `keycloak/realm.json` applied by `keycloak-init` with `keycloak-config-cli` (fallback `kcadm.sh` as §4.6 says); `pnpm platform:generate` for `kong.yaml`, `compose.services.yaml` and the route part of `edge-auth/clients.json`; the stub `edge-auth` removed. `/v1/service-tokens` is not needed for S1's identity half; build it only if the planner shows S1 needs it.

### Permanent names (E04 Q-3, Q-4, Q-6)
- **D-09 (Q-3):** Problem `type` URIs follow R-1's schema URL rule. No owned domain is named in any source, so they use R-1's stated no-domain form: `https://outer-pale.github.io/set-piece-project/problems/<code>`. `augur.dev` is never used. — **Reversibility:** one-way — clients read Problem `type` URIs for good once published; changing them breaks every client that matches on them. **Harry to confirm or name a domain before the first release that publishes a Problem type** (planner: `checkpoint:decision` before the task that fixes the base).
- **D-10 (Q-4):** A chassis service reads its own secrets from `/run/secrets/chassis/<name>` (R-1 lists the secret path among the names that take the `chassis` prefix; the checkpoint wins over C0001's `/run/secrets/augur/`). Compose mounts them there with the long-form `secrets: target:`. Off-the-shelf containers keep Compose's default `/run/secrets/<name>`, as Phase 1 sets them up. — **Reversibility:** costly — the path is in the chassis config loader, the template and every service's Compose entry.
- **D-11 (Q-6):** `sample`'s contract package is `@outer-pale/sample-contract`, and every service's contract package takes the `@outer-pale` scope. GitHub Packages needs the scope to equal the owner (the reason behind P-12), and §4.14 has app repositories read contract packages from it. — **Reversibility:** one-way once published — a package name on GitHub Packages cannot be renamed.

### Chassis start-up and package access (E04 Q-5, Q-7)
- **D-12 (Q-5):** Q-5 came from steps 3 and 4 being separate gates. In one phase they no longer are. `/livez` and `/readyz` are served by `chassis-http`'s Fastify instance from the start; `chassis-core` owns the ready and draining state and the drain on SIGTERM. `sample`'s first host run happens after `chassis-http` exists (D-02), so there is no interim listener. REQ-3.13's drain test uses a real route.
- **D-13 (Q-7):** GitHub has no REST API for a package's "Manage Actions access" setting, so granting `Outer-Pale/set-piece-project` read access to each of the eight `@outer-pale/chassis-*` packages is a step for Harry in each package's settings, once, after the first publish. The planner makes it a `checkpoint:human-action` before step 2's exit check (REQ-2.10).

### Unattended run (Harry, 1 Dec 2026)
- **D-14:** Harry authorised the run to proceed without him: "you don't need my permissions and you can approve everything". Every checkpoint Claude can resolve is resolved by the orchestrator and recorded in the plan's SUMMARY, including D-09 (default base pre-approved) and the package legitimacy checks (the RESEARCH "Package Legitimacy Audit" lists; flagged only for recent releases, held back by `minimumReleaseAge: 4320`). Checkpoints only Harry can physically do stay open: the D-13 grant, and making `harry-msi-server` available for host runs.
- **D-15:** No personal `read:packages` token exists in the executor environment. Until D-13 is granted, Setpiece-side plans test against chassis packages built and packed from the local `Outer-Pale/chassis` checkout (`pnpm pack` tarballs wired through `pnpm.overrides` in a dev-only, uncommitted way or a workspace link under `.work/`); the real GitHub Packages install is proven in Setpiece CI after the grant (plan 20).
- **D-16:** Titles: the project CLAUDE.md's `docs(<EPIC>): <what> (<OUT-NNN>)` form predates GSD phases. For this phase the scope is the phase number and the type follows the change: `docs(02): …`, `feat(02): …`, `fix(02): …`, `ci(02): …`, each ending `(OUT-195)`. Setpiece work lands on branch `claude/out-195-phase-2` and ships as one PR for OUT-195 at the end of the phase. Chassis work uses PRs in `Outer-Pale/chassis`, which Claude squash-merges once CI is green (needed so tags can publish releases); `jit:run` runs before each PR opens. Harry to confirm and update the project CLAUDE.md.

### Claude's Discretion
- How Phase 2 is split into GSD plans. The E04 plan's 19 issues (`epics/E04-chassis-packages-and-the-first-service/notes/plan.md`) are a reviewed starting point for steps 2 to 4; step 5 needs new plans.
- The spec choices E04 already marks as such (start-up span name, the drain fixture, exit code 0 on a clean drain, `retryable` on the JWKS 503, 400 for a tampered `pageToken`).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.** Authority order (`docs/process/overnight-project-instructions.md`): master ADRs, then the design checkpoint, then the scenarios, then the chassis ADRs.

### Phase scope
- `.planning/ROADMAP.md` "Phase 2" — goal, requirements, success criteria, gate G2, the parallel-with-Phase-1 ruling
- `.planning/REQUIREMENTS.md` — SVC-01 to SVC-04, IDN-01, IDN-02, IDN-04, PLAT-03
- `epics/E01-design-the-service-chassis/notes/checkpoint-scenarios.md` — scenario S1 (identity half), S5, S7

### Steps 2 to 4 (chassis packages, `sample`, `chassis-http`)
- `epics/E04-chassis-packages-and-the-first-service/notes/spec.md` — REQ-2.1 to REQ-4.15 with tests; §5 open questions answered by D-05 to D-13 above
- `epics/E04-chassis-packages-and-the-first-service/notes/plan.md` — 19 reviewed issues (three review rounds in `notes/reviews/`); written for gated epics, so re-cut into GSD plans

### Step 5 (edge, generators, Keycloak)
- `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` §4.6 — Kong and `edge-auth`, the five realm settings, `keycloak-init`
- `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` §4.10 — generation, release and deploy; secrets; building images on the host
- `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` §1.3 — rulings R-0 (option A) and R-1 (names and URLs)
- `epics/E01-design-the-service-chassis/notes/design-checkpoint.md` §3.3, §3.4, §4.7, §4.12, §4.14, §4.17, §6 steps 2 to 5
- `epics/E05-sign-in-through-the-edge/` — no spec; reference only

### Master ADRs (locked)
- `docs/adr/0005-nodejs-26-and-fastify.md`, `docs/adr/0006-kong-api-gateway.md`, `docs/adr/0012-token-validation-at-the-gateway.md`, `docs/adr/0013-configuration-and-secrets.md`, `docs/adr/0014-keycloak-identity-provider.md`, `docs/adr/0015-discovery-by-name-and-generated-declarations.md`, `docs/adr/0016-opentelemetry.md`, `docs/adr/0017-logging.md`, `docs/adr/0023-rest-api-style.md`, `docs/adr/0026-testing-strategy.md`, `docs/adr/0027-release-and-versioning.md`, `docs/adr/0028-health-checks-and-graceful-shutdown.md`

### Chassis ADRs (Proposed; the checkpoint wins)
- `docs/chassis/adr/0001-runtime-and-deployment-target.md`, `0002-language-toolchain.md`, `0004-chassis-template-and-upgrades.md`, `0005-http-framework-and-contract-style.md`, `0006-identity-provider-and-token-model.md`, `0009-sync-api-conventions.md`, `0014-config-and-secrets.md`, `0015-observability.md`, `0018-testing-conformance-and-fitness.md`, `0019-supply-chain-and-release.md`, `0020-service-registry-and-self-registration.md`, `0024-exception-tracking.md` (all under `docs/chassis/adr/`)

### Phase 1 (consumed, not built here)
- `epics/E03-prove-the-host/notes/spec.md` and `plan.md` — the base stack Phase 2 runs on

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- None in code: `Outer-Pale/chassis` has no code yet, and this repository holds design docs, epics and `scripts/` (ADR and process checks) only. Phase 2 creates the Setpiece pnpm workspace.

### Established Patterns
- Every requirement cites a file and section; a punch-list item applies only in the build step it names (PROJECT.md Constraints).
- Docker checks run on `harry-msi-server` (`/opt/stacks`); the cloud dev environment has no Docker daemon.

### Integration Points
- Two repositories: chassis work lands in `Outer-Pale/chassis`, platform work here. A session executing chassis plans needs that repository attached.
- Phase 1's `compose.base.yaml`, `scripts/up`, `scripts/secrets-init` and Keycloak realm (D-03).

</code_context>

<specifics>
## Specific Ideas

- Harry, 1 Dec 2026: "all work according to gsd happens by inferring the result of phase 1, assume it's fine and we can rectify later."

</specifics>

<deferred>
## Deferred Ideas

- If Phase 1 fails K-1: rework Phase 2's Kong generator and edge call path for R-0 option B (D-01).
- An owned domain for Problem types and event schema URLs (D-09).
- C0006 I-6 and I-7 (D-05): step 8 and after the skeleton.

</deferred>

---

*Phase: 02-a-person-reaches-a-chassis-service-through-the-edge*
*Context gathered: 2026-12-01*
