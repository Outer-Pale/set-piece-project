# Phase 1 · What Harry does on the host

Everything else in Phase 1 runs in a cloud session or the `stack` workflow. These are the only steps that need `harry-msi-server` (ROADMAP Phase 1, criterion 6) or a device off the host.

## 1. Host capacity (PLAT-02, required for G1)

On `harry-msi-server`, in a checkout of branch `claude/out-194-phase-1` (PR #27). If an earlier run left `secrets/kong_tls.*`, delete those files first: Kong's certificate now names `localhost` and `127.0.0.1`, and `scripts/secrets-init` only writes a secret that is missing.

```sh
free -m > .planning/phases/01-host-and-gateway-proven/host-stats.txt
scripts/up
scripts/spike-check stats | tee -a .planning/phases/01-host-and-gateway-proven/host-stats.txt
scripts/down
```

`scripts/up` writes `./secrets` on first run and needs only Docker with Compose 2.24.0 or later. `scripts/down` removes every container, network and volume it made. Commit `host-stats.txt`, or paste it into the thread. There is no memory ceiling: you judge it at G1.

## 2. K-1b from a device off the host (optional, a G1 gap if skipped)

The stack checks K-1b with two clients on the `edge` network. A real off-host source through the published port is the stronger proof. From HarrySurface (Git Bash or WSL with curl), in a checkout of the same branch, with the stack up on the host:

```sh
scripts/spike-check k1 --from HarrySurface --host <host IPv4> --self <HarrySurface LAN IPv4> \
  | tee .planning/phases/01-host-and-gateway-proven/k1b-HarrySurface.txt
```

The two-bucket part shows NOT-RUN from one device; that is expected.

## 3. Gate G1

Decide go, or R-0 option B, from `exit-evidence.md` (cloud run), the `stack` workflow's `exit-evidence` artifact, and `host-stats.txt`.
