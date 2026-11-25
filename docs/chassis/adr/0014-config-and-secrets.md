# ADR 0014 · Configuration and secrets

> **Superseded by** master ADRs 0003 and 0013, in part. Recorded 25 Nov 2026, in E01 build step 0.
>
> - **No longer stands:** ConfigMaps and the Kubernetes wording, and K-1's limit on which settings the environment can override.
> - **Replaced by:** master ADR 0003: Compose mounts the config file and the secret files. Master ADR 0013: any non-secret setting can be overridden from an environment variable.
> - **Still stands:** a YAML config file, and secrets only as files.
> - **Read with:** the E01 design checkpoint, `epics/E01-design-the-service-chassis/notes/design-checkpoint.md`, section 1.2. Where this record and the checkpoint differ, the checkpoint wins.

## Status

- **Status:** Proposed, 18 Nov 2026. Accepted in drafting on 17 Nov 2026, then reopened on 18 Nov, when Harry ruled that the whole chassis design is work in progress and nothing stands yet. Revised to Harry's direction: **non-secret config comes from ConfigMaps.**
- **Flagged for rework:** 19 Nov 2026. Master ADR 0003 (`docs/adr/`) chose Docker Compose over Kubernetes. It relies on ConfigMaps and mounted secret files. Compose mounts config files and secrets the same way, so little changes. Not yet reworked: the text below still describes Kubernetes. Also, master ADR 0013 lets any non-secret setting be overridden from an environment variable, which K-1 limits to a few runtime settings. Secrets stay as files.
- **Amended:** 18 Nov 2026, wording only, to match rulings already made: X-3 no longer says a readiness failure restarts a pod; package names are `@outer-pale/chassis-*` (they were `@augur-chassis/*`), per ADR 0019 19.1; "proposed" wording replaced, because the record is Accepted. No decision changed.
- **Batch:** 4 (operations and assurance)
- **Chassis package:** `@outer-pale/chassis-core`
- **Reversal cost:**
  - Low to medium for the config API, which is one call per service.
  - Medium for the secret store, because operators provision it.

## Context

The reference code's `loadConfig` was hand-rolled and had several flaws:

- No types.
- Required settings were checked only in production.
- `_FILE` secrets were copied back into `process.env`.
- Most secrets reached services as `.env` variables.

It also had good parts to keep:

- a declarative settings list
- `_FILE` support
- all errors reported at once
- a redacted description

### What the sources say

- **OWASP:** environment variables "are generally accessible to all processes and may be included in logs or system dumps. Using environment variables is therefore not recommended unless the other methods are not possible." Mounts should be "mounted in by the orchestrator and never built-in". Use dynamic, short-lived secrets where possible, and automate rotation ([OWASP Secrets Management](https://github.com/OWASP/CheatSheetSeries/blob/master/cheatsheets/Secrets_Management_Cheat_Sheet.md)). When Kubernetes Secrets are used, "make sure that the storage backend of the orchestrator is encrypted".
- **Kubernetes:** mounted Secret files update "using an eventually-consistent approach". A `subPath` mount "does not receive automated Secret updates" ([Secrets](https://kubernetes.io/docs/concepts/configuration/secret/)).
- **k3s:** encrypts Secrets at rest with `--secrets-encryption` and rotates keys with `k3s secrets-encrypt rotate-keys`. It "cannot be enabled on an existing server without restarting it" ([k3s](https://docs.k3s.io/security/secrets-encryption)).

### Decision drivers

1. Config is typed and validated at startup, the same way in every environment, and fails fast
2. Secrets never pass through environment variables, logs or images
3. Secrets can rotate without a redeploy
4. Operators can use their own secret store without any change to the chassis
5. One config schema per service, which the installer and tooling can read

## Decision

### 14.1 Config loading

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. A TypeBox schema with `Value.Parse`, inside `defineService({ config })`, fed from a mounted ConfigMap** | The same schema language as everything else (ADR 5). The schema is exported as JSON Schema, so the chart and CI can validate a ConfigMap before deploy. No extra dependency | AUGUR writes the loader, which is small: it reads one YAML file (parsed with the `yaml` package) for config, and files for secrets |
| B. `env-schema` 8 (Fastify, Ajv) | Official to Fastify, JSON Schema based ([env-schema](https://github.com/fastify/env-schema)) | Env only, with no secret-file concept. It brings its own Ajv instance |
| C. `envalid` 9 or `@t3-oss/env-core` | Popular | Separate schema languages, env only |

**Decided: A.**

| Rule | Detail |
|---|---|
| K-1 | **Non-secret config comes from a Kubernetes ConfigMap**, rendered by the service's chart from its values and mounted as a file at `/etc/augur/config/config.yaml` (never through `subPath`, so updates arrive). The schema coerces it to typed values (numbers, URLs, durations, enums). Environment variables carry only standard runtime settings the chart sets (`OTEL_*`, `NODE_OPTIONS`), never service config |
| K-2 | **Every validation failure is reported together, and startup stops**, in every environment. There is no production-only mode |
| K-3 | The config object is frozen and passed as `ctx.config`. Lint rule: no `process.env` outside the chassis (ADR 18) |
| K-4 | `augur-chassis config describe` prints the effective config with secrets redacted. `augur-chassis config schema` exports the JSON Schema. CI validates the chart's rendered ConfigMap against it |
| K-6 | **Changes:** a setting marked `reloadable: true` is re-read when the mounted file changes, and the chassis emits a `config.reloaded` log event. Any other change rolls the pods, because the chart puts a checksum of the ConfigMap in the pod template annotations. A reload that fails validation is ignored and alerts; the old config stays in force |
| K-5 | Defaults live in the schema, never in code |

### 14.2 Secrets in the service

| Rule | Detail |
|---|---|
| X-1 | Secrets are declared in the config schema with `secret: true` and read **only from files** under `/run/secrets/augur/<name>`. They are mounted by Kubernetes from a Secret volume, never through `subPath`, so updates arrive |
| X-2 | Secret values are held in memory only. They are never copied into `process.env`, never logged (pino `redact` covers every declared secret path; ADR 15), and never included in a `describe` |
| X-3 | **Rotation:** the chassis watches the secret files. On a change it reloads and calls the owning plugin's `rotate` hook: the database pool reconnects, NATS re-authenticates, and the JWKS signing key moves to the next key. Where a plugin can't rotate live, the pod restarts: the process exits non-zero and Kubernetes restarts the container (a readiness failure would only take it out of rotation; ADR 16) |
| X-4 | Database credentials come from CloudNativePG's `DatabaseRole`-generated Secrets (ADR 10). NATS credentials and Keycloak client secrets come from Secrets created by the platform chart |
| X-5 | Build-time secrets (registry tokens) use BuildKit `--secret`, never `ARG` or `ENV` (OWASP) |

### 14.3 Where secrets are stored

| Option | Benefits | Drawbacks |
|---|---|---|
| **A. Kubernetes Secrets with encryption at rest, as the baseline** | Native. k3s supports `--secrets-encryption` with rotation. KMS v2 has been stable since 1.29 for clusters with a KMS ([KMS](https://kubernetes.io/docs/tasks/administer-cluster/kms-provider/)) | The key sits on the server unless KMS is used. Secrets are visible to anyone who can read them in the namespace |
| **B. External Secrets Operator, as an optional bridge to an operator's store** | Syncs from Vault, OpenBao, cloud stores or 1Password into Kubernetes Secrets. Apache-2.0, v2.15 ([ESO](https://www.cncf.io/projects/external-secrets/)) | CNCF Sandbox only. One more operator |
| C. OpenBao as the platform's own store | MPL-2.0, under OpenSSF ([OpenBao](https://github.com/openbao/openbao)). Dynamic database credentials | A stateful service to run, unseal and back up. Heavy for one operator |
| D. SOPS or Sealed Secrets for secrets in Git | Lets GitOps hold encrypted secrets ([SOPS](https://github.com/getsops/sops); [Sealed Secrets](https://github.com/bitnami-labs/sealed-secrets)) | Handles distribution only, not run-time rotation |

**Decided: A, with B allowed.**

- The platform requires `--secrets-encryption` (or KMS) and checks for it in its install preflight.
- Operators who run their own store connect it through ESO.
- The chassis sees only mounted files in either case.
- OpenBao, with its dynamic database credentials, is the revisit path when short-lived database credentials become a requirement.
- Platform secrets in Git, such as the bootstrap realm secrets, use **SOPS** with Flux's built-in decryption.

## Consequences

- **Positive:**
  - Typed config that fails fast everywhere.
  - Secrets only ever arrive as files.
  - Live rotation.
  - Operators can bring their own store.
  - Config can be validated before deploy.
- **Negative:**
  - AUGUR writes the loader and the rotation hooks.
  - Encryption at rest depends on how the operator starts k3s, so the preflight must catch it.
  - Kubernetes Secrets aren't short-lived credentials, which the OWASP ideal asks for.

### Confirm in the walking skeleton

- A missing required setting stops startup with every error listed.
- Rotating a DB password through `DatabaseRole` reconnects the pool with no failed requests.
- A secret never appears in logs, `describe` output or `/proc/<pid>/environ`.
- The preflight refuses a cluster without secrets encryption.

### Revisit when

- Short-lived database credentials are required. Adopt OpenBao dynamic secrets.
- ESO graduates or is replaced in the ecosystem.
