---
phase: "1"
slug: "host-and-gateway-proven"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-01"
---

# Phase 1 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Source: `01-RESEARCH.md` § Validation Architecture.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | bash runner `scripts/spike-check` with `spike/lib.sh` (`check`, `not_run`) and groups in `spike/tests/<group>.sh`; Node 26 scripts for K-5 |
| **Config file** | none — Wave 0 creates the runner, groups, `expected-acls.txt`, `expected-networks.json` |
| **Quick run command** | `scripts/spike-check static` (Tier S: runs in the cloud session, no Docker daemon) |
| **Full suite command** | `scripts/spike-check all \| tee .planning/phases/01-host-and-gateway-proven/exit-evidence.md` (Tier G: clean checkout on `harry-msi-server`) |
| **Estimated runtime** | static ~30 s; full host run ~15–20 min (image pulls excluded) |

---

## Sampling Rate

- **After every task commit:** Run `scripts/spike-check static`. Tasks touching `secrets-init`, the stub or compose files show their own Tier S assertion green.
- **After every plan wave:** Run each host group the wave touched (`scripts/spike-check <group>`) on `harry-msi-server`.
- **Before `/gsd:verify-work`:** Clean checkout on the host (`down -v`, remove `./secrets`, `./generated`, `pg/hba.d/*.conf`), then `scripts/spike-check all`, saved as `exit-evidence.md`. Then stop at gate G1.
- **Max feedback latency:** 60 seconds for Tier S.

---

## Per-Task Verification Map

Filled by the planner per task. Requirement-level map from research:

| Requirement | Behavior | Test Type | Automated Command | File Exists | Status |
|-------------|----------|-----------|-------------------|-------------|--------|
| PLAT-02 | Every long-running container healthy twice; memory recorded; health check, restart and `services.txt` present | host + static | `scripts/spike-check up-twice`, `stats`, `static` | ❌ W0 | ⬜ pending |
| PLAT-04 | Secret files, formats, modes and mounts; non-root read; no secret in `docker inspect` | static + host | `scripts/spike-check static` (B-1 to B-4), `secrets` (B-5, B-6) | ❌ W0 | ⬜ pending |
| PLAT-05 | Networks; 8083 and 9093 closed; Collector mounts and capabilities; no `NET_RAW`; digests | static + host | `scripts/spike-check static`, `net`, `k6`, `k5` (K-5b) | ❌ W0 | ⬜ pending |
| PLAT-06 | Outbox row with all headers; foreign topics dropped; heartbeat; re-snapshot; token claims; read-only reader | host | `scripts/spike-check k3`, `k4`, `k5` | ❌ W0 | ⬜ pending |
| IDN-03 | Strip, rate limit by real address, 2 s call, 503, over-limit never reaches stub; unhealthy target out and back | host | `scripts/spike-check k1`, `k1 --from HarrySurface`, `k2` | ❌ W0 | ⬜ pending |

Per task (planner, 2026-12-01). Tier S = cloud session; Tier H = harry-msi-server.

| Task | Requirement | Spec ids | Tier | Automated Command | Status |
|------|-------------|----------|------|-------------------|--------|
| 01-01 T1 (tracer) | IDN-03, PLAT-04 | F-1, F-2, K-1 | S | `node --check` both servers, `compose config -q` base plus overlay; stub 200/401 on a free port | ⬜ pending |
| 01-01 T2 (tracer) | IDN-03, PLAT-04 | B-1 to B-4, K-1, host tools | S | `bash -n` + `shellcheck` on runner, lib, k1, secrets-init; `secrets-init` in a temp copy; `spike-check nosuchgroup` exits 1 | ⬜ pending |
| 01-01 T3 | IDN-03 | K-1 a to e, K-1b, HOST-TOOLS | H | `overlay up` + `scripts/spike-check k1`, `k1 --from HarrySurface`; executor gate on `k1-host-run1.txt` | ⬜ pending |
| 01-02 T1 | PLAT-02, PLAT-05 | A-4, A-7, A-8, K-6c per service, K-6d | S | `bash -n` + `shellcheck` on static.sh | ⬜ pending |
| 01-02 T2 | PLAT-02, PLAT-04, PLAT-05 | B-1 to B-4, probe, overlay | S | `scripts/spike-check static`; `bash -n` + `shellcheck` on probe and overlay | ⬜ pending |
| 01-02 T3 | PLAT-02 | probe (COMPOSE_VERSION, ports, tools) | H | `scripts/spike-check probe`; executor gate on `host-probe.txt` | ⬜ pending |
| 01-03 T1 | IDN-03 | K-2 | S | `scripts/spike-check static` + jq on targets | ⬜ pending |
| 01-03 T2 | IDN-03 | K-2 | H | `scripts/spike-check overlay k2` | ⬜ pending |
| 01-04 T1 | PLAT-02, PLAT-04 | C-1 to C-4, B-5 (OpenFGA) | S | `scripts/spike-check static` + jq depends_on + config render | ⬜ pending |
| 01-04 T2 | PLAT-02 | A-2, A-3, A-5 | S | `scripts/spike-check static` + version shim exits 2 | ⬜ pending |
| 01-04 T3 | PLAT-02 | C-1 to C-4 | H | `scripts/up` twice, `scripts/spike-check pg` | ⬜ pending |
| 01-05 T1 | PLAT-04, PLAT-06 | D-1, D-2 | S | `scripts/spike-check static` + shellcheck kafka scripts | ⬜ pending |
| 01-05 T2 | PLAT-02, PLAT-06 | D-3, D-4 | S | `scripts/spike-check static` + jq connect networks | ⬜ pending |
| 01-05 T3 | PLAT-02, PLAT-06 | D-1 to D-4 | H | `scripts/up` twice, `scripts/spike-check kafka` | ⬜ pending |
| 01-06 T1 | PLAT-06 | section 2a fixtures | S | `scripts/spike-check static` + jq connector | ⬜ pending |
| 01-06 T2 | PLAT-06 | K-3 (incl. K-3-source-forged) to K-3d | S | shellcheck + check count | ⬜ pending |
| 01-06 T3 | PLAT-06 | K-3 to K-3d | H | `scripts/spike-check overlay k3` | ⬜ pending |
| 01-07 T1 | PLAT-06 | package gate | human + S | npm page check (blocking); `npm view` integrity equals the researched value | ⬜ pending |
| 01-07 T2 | PLAT-06, PLAT-05 | K-5, K-5b | S | `npm ci --ignore-scripts` + lockfile version + static | ⬜ pending |
| 01-07 T3 | PLAT-06, PLAT-05 | K-5, K-5b | H | `scripts/spike-check overlay k3 k5` | ⬜ pending |
| 01-08 T1 | PLAT-06, PLAT-04 | E-1, E-2, B-5 (Keycloak) | S | static + realm jq + conf render | ⬜ pending |
| 01-08 T2 | PLAT-06 | K-4 | S | shellcheck + check count | ⬜ pending |
| 01-08 T3 | PLAT-06 | E-1, E-2, K-4 | H | `scripts/up` twice, `scripts/spike-check k4` | ⬜ pending |
| 01-09 T1 | PLAT-02, PLAT-05 | I-1 to I-4, A-8 sidecars | S | static + jq logging, mounts, ports | ⬜ pending |
| 01-09 T2 | PLAT-05 | I-1 to I-4 (I-3 metrics, logs and traces retention read back) | S | shellcheck + check count | ⬜ pending |
| 01-09 T3 | PLAT-02, PLAT-05 | I-1 to I-4 | H | `scripts/up` twice, `scripts/spike-check telemetry` | ⬜ pending |
| 01-10 T1 | PLAT-05 | J-1, K-6, K-6-9093 to K-6d | S | shellcheck + jq expected networks + static | ⬜ pending |
| 01-10 T2 | PLAT-04 | B-4-declared, B-4-mounts, B-5, B-6 | S | shellcheck + static (two PASS B-4-declared; host checks NOT-RUN in cloud) | ⬜ pending |
| 01-10 T3 | PLAT-04, PLAT-05 | J-1, B-4 to B-6, K-6, K-6-9093 to K-6d | H | `scripts/spike-check net secrets overlay secrets k6` | ⬜ pending |
| 01-11 T1 | PLAT-02 | A-1, A-2, A-3, A-5, A-6 | S | shellcheck + static | ⬜ pending |
| 01-11 T2 | all five | every id, Q-1 | H (clean clone) | `scripts/spike-check all \| tee exit-evidence.md` | ⬜ pending |
| 01-11 T3 | all five | gate G1 | human | Harry's go or no-go; executor gate greps STATE.md for the recorded choice | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

**Host checkpoint exemption (orchestrator ruling, 2026-12-01).** A `checkpoint:human-action` task on `harry-msi-server` is exempt from Check 8a's rule that its `<automated>` command performs the work: the work needs the host's Docker daemon, which the cloud session lacks. Each such task instead names the evidence file it produces and carries an `<automated>` gate the executor runs on that file afterwards (file present and non-empty, no `FAIL` line, a minimum count of `PASS <id>` lines, plus task-specific conditions). The tasks and files: 01-01 T3 `k1-host-run1.txt` (and `k1b-HarrySurface.txt`), 01-02 T3 `host-probe.txt`, 01-03 T2 `k2-host-run1.txt`, 01-04 T3 `pg-host-run1.txt`, 01-05 T3 `kafka-host-run1.txt`, 01-06 T3 `k3-host-run1.txt`, 01-07 T3 `k5-host-run1.txt`, 01-08 T3 `k4-host-run1.txt`, 01-09 T3 `telemetry-host-run1.txt`, 01-10 T3 `k6-host-run1.txt`, 01-11 T2 `exit-evidence.md`. The two other checkpoints also carry a failing command: 01-07 T1 (`npm view` integrity) and 01-11 T3 (the G1 choice in `STATE.md`).

**Validate-only record (Check 8g).** Every `<automated>` command in the plans was run through `bash -n` at planning time (2026-12-01) and carries a `[VALIDATED: ...]` line; the one `node -e` payload (01-07 T2) passed `node --check`. jq filters have no sanctioned validate-only form.

---

## Wave 0 Requirements

- [ ] `scripts/spike-check`, `spike/lib.sh`, `spike/tests/*.sh` — the runner and its groups
- [ ] `spike/k5/` with `package.json` and lockfile (`@platformatic/kafka` 2.19.0 pinned, `--ignore-scripts`)
- [ ] `platform/compose.version` (value read on the host), `.env.example`
- [ ] Host capability probe saved to evidence (Compose version, free ports, host tools, network count); the runner's HOST-TOOLS preflight fails a host run when a tool is missing
- [ ] Stub `edge-auth`, echo upstream with a flippable `/readyz`, K-2 target script
- [ ] `expected-acls.txt`, `expected-networks.json`, `expected-secrets.json`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Rate limit sees the real client address from off the host | IDN-03 (K-1 b) | Needs a device off the host with its own LAN address | From `HarrySurface`, run `scripts/spike-check k1 --from HarrySurface` against the host's IPv4 address. The two-bucket part is recorded **not run** (Harry, 2026-12-01). |
| The host can carry the stack | PLAT-02 | Harry judges at G1; there is no automatic ceiling | Review `docker stats` and `free -m` in `exit-evidence.md` at G1 |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
