---
phase: 01-host-and-gateway-proven
plan: 10
status: complete
completed: 2026-12-07
where_checked: Claude cloud session with dockerd (scripts/cloud-dockerd); the stack workflow repeats it on a runner
---

# 01-10 · K-6 isolation, network membership, and B-4 to B-6

**Check:** `scripts/spike-check net k6 secrets`: all PASS. J-1 membership matches `spike/expected-networks.json`; nothing on `services` or `ops`, nor Keycloak, nor fresh stand-ins reaches Connect's 8083 or Kafka's 9093 by name or address, with positive controls from `data` and from Kafka's own namespace; the Collectors mount only their config and add no capability; every container's `CapBnd` has NET_RAW clear (all are 0 except Postgres, `cb`); every image and running container is pinned by digest; each container mounts exactly its expected secret files (base and overlay maps); Keycloak, OpenFGA and Kong are healthy on file secrets; a uid 65532 container reads its secret; no secret value is in any container's Env, Cmd, Entrypoint or Healthcheck (18 containers, 20 secret files).
