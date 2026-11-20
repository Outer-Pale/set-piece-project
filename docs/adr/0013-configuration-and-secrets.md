# ADR 0013 · Configuration from a file, overrides from the environment, secrets from files

## Status

- **Status:** Accepted, 20 Nov 2026
- **Level:** Architecture
- **Serves:** S-11, S-12 · **Within:** C-2, C-3
- **Reversal cost:** Low to medium. Only the chassis's config loader reads any of this.
- **Chassis records affected:** 0014 (rule K-1 allowed environment overrides for a few runtime settings only; any non-secret setting may now be overridden).

## Context

A service must run unchanged in every environment, with what differs kept outside the code ([externalized configuration](https://microservices.io/patterns/externalized-configuration.html)). Three kinds of value need a home: ordinary settings, the few that differ per environment or per run, and secrets.

### Options considered for secrets

| Option | Benefits | Drawbacks |
|---|---|---|
| Environment variables | The simplest thing to set | Visible in `docker inspect`, crash reports and every child process. One debug line that prints the environment exposes all of them |
| **Files mounted by Docker Compose** | Mounted read-only under `/run/secrets/` ([Compose secrets](https://docs.docker.com/reference/compose-file/services/)). Not in the environment. A file can be rewritten in place, and a service takes up a new secret when it restarts | One more thing to declare per service |
| A secret store, such as OpenBao | Rotation, audit and leases | A further container to run and unseal on one host |

## Decision

- **Settings come from a YAML file,** mounted from outside the service's image.
- **Environment variables may override a non-secret setting.** They are checked against the same schema as the file.
- **Secrets come from files mounted into the container.** A platform service never receives a secret in an environment variable.

### Rules

| ID | Rule |
|---|---|
| R-13.1 | One schema per service describes every setting. The file, the overrides and the secrets are validated together at start-up, and an invalid value stops the service with every error listed |
| R-13.2 | An override of a setting marked secret is refused |
| R-13.3 | A platform service reads secrets only from files under `/run/secrets/`, and never copies them into the environment |
| R-13.4 | Only the chassis reads the environment or the config file. Service code asks the chassis for a typed setting |
| R-13.5 | `config describe` prints, for each setting, whether its value came from the file, an override or the default, with secrets hidden |
| R-13.6 | A third-party product is given its secrets through a file wherever it supports one, including its own config file mounted as a secret. One that can take a secret only from its environment is an exception, listed with its reason in a file beside the Compose files, not in the Compose file itself |
| R-13.7 | Secret files are not committed. The repository holds only examples with obviously fake values |
| R-13.8 | A secret never appears in the release set or behind a product's API. A connector's configuration names a file, not a value (ADR 0029, R-29.7). A product's config file that must hold a secret is filled in on the host and mounted as a secret (ADR 0028, R-28.4) |
| R-13.9 | A secret is replaced by one command, which writes the new value and restarts every container that reads it (ADR 0028, R-28.15). A public key is not a secret, but it is read the same way, once at start-up: adding or withdrawing one restarts every container that reads it (ADR 0029, R-29.4) |

## Consequences

- **Positive:**
  - One file per service shows its whole configuration and can be compared between environments.
  - Secrets stay out of the places they most often leak from.
  - A bad value stops the service before it takes traffic.
- **Negative:**
  - Two sources for a setting, so "what value is in use" needs R-13.5 to answer.
  - An override set months ago silently wins over the file.
  - R-13.6 leaves one exception. In the capacity spike, Keycloak and OpenFGA each read their secrets from their own config file mounted as a secret, and Kafka Connect read its database password through a file config provider. GrowthBook takes its two secrets from the environment only (`evidence/capacity-spike/results.md`).
  - No rotation without a restart, and no record of who read a secret. A secret store would give both.
- **Implementation note.** `@fastify/env` reads environment variables against a schema. It is not used: the chassis has one loader, and the plugin would be a second place where configuration is checked.

### Fitness functions

| ID | Checks | How and where | On failure |
|---|---|---|---|
| FF-13.1 | R-13.3, R-13.6, R-13.8: no service in the Compose files has an environment variable named like a secret, or a value that is an address with a password in it, unless it is in the exceptions file; no connector file beside the Compose files holds a literal password | `scripts/compose-policy.mjs`, on every pull request. Runnable now | Block |
| FF-13.2 | R-13.4: no `process.env` and no file read of the config path outside the chassis | Lint rule shipped by the chassis | Block |
| FF-13.3 | R-13.1, R-13.2, R-13.5: start-up with two invalid settings lists both and exits non-zero; an override of a secret is refused; `config describe` names the source of each value and shows no secret | Conformance test, per service | Block |
| FF-13.4 | R-13.3: no declared secret value appears in `/proc/<pid>/environ` or in the service's log output | Conformance test, per service | Block |
| FF-13.5 | R-13.7, R-13.9: no secret in the repository; replacing a secret leaves the stack healthy (FF-28.9) | gitleaks, on every pull request; the release test | Block |

### Revisit when

- Overrides are used so widely that the file no longer describes the running service.
- Secrets need rotation or an access trail. Add a secret store then.
