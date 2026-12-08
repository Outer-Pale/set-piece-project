---
phase: "2"
slug: "a-person-reaches-a-chassis-service-through-the-edge"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-01"
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Source: `02-RESEARCH.md` "Validation Architecture".

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest (chassis, `edge-auth`, `sample`, generator); shell checks in `scripts/edge-check` for host runs |
| **Config file** | none — Wave 0 installs (chassis root `vitest.config.ts`; Setpiece per package) |
| **Quick run command** | `pnpm --filter <pkg> test` |
| **Full suite command** | `pnpm -r test && pnpm platform:generate --check` |
| **Estimated runtime** | ~30 seconds per package, no containers |

Where checks run: **C** chassis CI (`Outer-Pale/chassis`), **S** Setpiece CI, **H** host `harry-msi-server` (Docker; not available in the cloud dev environment).

---

## Sampling Rate

- **After every task commit:** the owning package's quick test, and `pnpm platform:generate --check` once the generator exists
- **After every plan wave:** `pnpm -r test` in the repository changed, plus the CI jobs touched
- **Before `/gsd:verify-work`:** full suite green in both repositories; host checks recorded or listed as pending on the host
- **Max feedback latency:** 30 seconds (unit level)

---

## Per-Task Verification Map

Filled by the planner per task; requirement-level map:

| Requirement | Behavior | Test Type | Automated Command | Where | File Exists | Status |
|-------------|----------|-----------|-------------------|-------|-------------|--------|
| SVC-01 | Runs from `.ts` on Node 26 distroless; health; drain 20 s | unit + host | chassis unit (ready/draining); `docker inspect`, `docker exec sample node -v`, `docker stop` timing | C, H | ❌ W0 | ⬜ pending |
| SVC-02 | Bad config lists every error; `config describe` hides secrets | unit | `pnpm --filter chassis-core test -- config` | C (H repeat) | ❌ W0 | ⬜ pending |
| SVC-03 | Fixed log fields; logs reach the store; one report on throw | unit + host | `pnpm --filter chassis-core test -- logger`; `inject` throwing route; LogQL query | C, S, H | ❌ W0 | ⬜ pending |
| SVC-04 | CI installs chassis with `GITHUB_TOKEN`; conformance runs | CI | Setpiece `ci.yml` install job; `pnpm --filter sample test` | S | ❌ W0 | ⬜ pending |
| IDN-01 | Person token through Kong reaches `sample` as a 60 s internal token | unit + host | `pnpm --filter edge-auth test -- mint`; `scripts/edge-check s1` | S, H | ❌ W0 | ⬜ pending |
| IDN-02 | Forged headers, ID token, wrong `aud`, HS256, unknown/reserved tenant refused | unit + conformance + host | `pnpm --filter edge-auth test`; `pnpm --filter sample test`; `scripts/edge-check refusals` | S, H | ❌ W0 | ⬜ pending |
| IDN-04 | Spent budget gives 504, no onward call, no report | conformance | `pnpm --filter sample test -- conformance` | C, S | ❌ W0 | ⬜ pending |
| PLAT-03 | Generated files match declarations; CI fails when stale; Kong and Compose output valid | CI | `pnpm platform:generate --check`; `kong config parse`; `docker compose ... config` | S | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] Chassis repo: Vitest config, shared `tsconfig` and ESLint configs
- [ ] Setpiece: `pnpm-workspace.yaml`, root `package.json`, `.node-version`, `.npmrc`, `ci.yml` jobs
- [ ] `platform/generate/` with fixtures: declarations fixtures for `sample` and `edge-auth`, a `tenants.yaml` fixture, golden outputs
- [ ] `services/edge-auth/test/` token fixtures (test JWKS, Keycloak-like claims including the nested `organization` claim)
- [ ] `scripts/edge-check` (host) with subcommands `s1`, `refusals`, `token-shape`
- [ ] Realm CI job with a pinned Keycloak container
- [ ] Framework install: `vitest` through the pnpm catalog

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Each chassis package grants `Outer-Pale/set-piece-project` Actions read access | SVC-04 | No REST API for package Actions access (D-13) | Harry, in each of the 8 package settings: Manage Actions access → add the repository, read |
| Host checks (container, log driver, drain, Kong-to-`sample`) | SVC-01, SVC-03, IDN-01, IDN-02 | Need Docker on `harry-msi-server` | Run `scripts/up --dev`, `scripts/build-local`, `scripts/edge-check s1 refusals` on the host and record output in the phase folder |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
