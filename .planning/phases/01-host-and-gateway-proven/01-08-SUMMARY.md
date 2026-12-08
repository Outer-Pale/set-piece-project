---
phase: 01-host-and-gateway-proven
plan: 08
status: complete
completed: 2026-12-07
where_checked: Claude cloud session with dockerd (scripts/cloud-dockerd); the stack workflow repeats it on a runner
---

# 01-08 · K-4: Keycloak token claims

**Check:** `scripts/spike-check k4`: 7 PASS. Token header `typ` at+jwt, `aud` edge, `client_id` edge, `organization["spike-org"].tenant_id[0]` = `0b6f3f9e-5d1c-4c11-9a0e-000000000001`; Keycloak on `idp` only.

**Changes from the plan and findings:**
- Keycloak only accepts a config file whose name ends in `.conf`, and `--config-file` goes before `start`. The secret `keycloak_conf` is mounted as `/run/secrets/keycloak.conf`.
- The realm import creates the organisation, its `tenant_id` attribute and the membership: no kcadm fallback. The organisations list leaves attributes out (`null`); `GET organizations/<id>` shows them.
- The membership mapper sits on the `organization` client scope, not the client, and needs `jsonType.label` JSON and `multivalued` true to give `{"spike-org": {"tenant_id": [...]}}`. Without them the claim was `["spike-org"]` or `{"spike-org": {}}`; with a second mapper on the client the two merged into a mixed list. Phase 2 imports its realm with keycloak-config-cli and reports the object shape there without these keys, so this applies to `--import-realm` only.
