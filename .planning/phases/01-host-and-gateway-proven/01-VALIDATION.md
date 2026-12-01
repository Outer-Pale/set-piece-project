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

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `scripts/spike-check`, `spike/lib.sh`, `spike/tests/*.sh` — the runner and its groups
- [ ] `spike/k5/` with `package.json` and lockfile (`@platformatic/kafka` 2.19.0 pinned, `--ignore-scripts`)
- [ ] `platform/compose.version` (value read on the host), `.env.example`
- [ ] Host capability probe saved to evidence (Compose version, address pools, free ports, host tools)
- [ ] Stub `edge-auth`, echo upstream with a flippable `/readyz`, K-2 target script
- [ ] `expected-acls.txt`, `expected-networks.json`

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
