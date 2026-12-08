---
phase: 01-host-and-gateway-proven
plan: 04
status: complete
completed: 2026-12-07
where_checked: Claude cloud session with dockerd (scripts/cloud-dockerd); the stack workflow repeats it on a runner
---

# 01-04 · Postgres, pg-init, OpenFGA, scripts/up and scripts/down

**Check:** `scripts/up` from nothing in 18 s, a second run keeps every container id; `scripts/spike-check pg`: C-1 to C-4 PASS. A shim Compose 2.1.0 makes `scripts/up` exit 2 before anything starts.

**Changes from the plan:**
- `pg/pg_hba.conf` ends `include_dir hba.d` without quotes. Quoted, Postgres looks for a folder literally named `'hba.d'` and refuses to start. The `pg` group checks the unquoted line.
- A-5 is a minimum Compose version (`platform/compose.version` = 2.24.0), not one exact version (re-plan).
- OpenFGA reads its config as secret target `config.yaml` under `/run/secrets` with `working_dir: /run/secrets`.
- `scripts/down` added (ROADMAP criterion 1).
- `pg.sh` runs psql as the `postgres` OS user (`docker exec -u postgres`), which the `local ... peer` line needs.
