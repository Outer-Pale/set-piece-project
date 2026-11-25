# ADR 0013 · Configuration from a YAML file, overrides from the environment, secrets from files

## Status

- **Status:** Accepted, 20 Nov 2026. Locked in by Harry. He first proposed environment variables for secrets as well, and chose secret files after I set out the risks.
- **Reversal cost:** Low to medium. Only the chassis's config loader reads any of this, so a change touches one place. Each service's config file would move with it.

## Context

A service must run unchanged in every environment, with what differs kept outside the code ([externalized configuration](https://microservices.io/patterns/externalized-configuration.html)). Three kinds of value need a home: ordinary settings, the few that differ per environment or per run, and secrets.

## Decision

- **Settings come from a YAML file,** read from a local path outside the service's code.
- **Environment variables may override a setting.** They are for non-secret values only, and are checked against the same schema as the file.
- **Secrets come from files,** mounted into the container. They are never passed in environment variables.

### Options considered for secrets

| Option | Benefits | Drawbacks |
|---|---|---|
| Environment variables | The simplest thing to set | They appear in `docker inspect`, in crash reports and in every child process. One debug line that prints the environment exposes all of them. A change needs a restart |
| **Files mounted by Docker Compose** | Compose mounts each secret under `/run/secrets/`. Not visible in the environment. A file can be replaced while the service runs | One more thing to declare in the Compose file |

## Consequences

- **Positive:**
  - One file per service shows its whole configuration, and it can be reviewed and compared between environments.
  - A setting can be changed for one run without editing the file.
  - Secrets stay out of the places they most often leak from.
  - Everything is checked together at start-up, so a bad value stops the service before it takes traffic.
- **Negative:**
  - Two sources for a setting, the file and the environment, so "what value is actually in use" needs a command to answer. The chassis has one (`config describe`).
  - Overrides are easy to forget about. A value set in the environment months ago silently wins over the file.
- **Against the chassis records:** a small deviation, in one place.
  - **The YAML file matches.** Chassis ADR 0014 (rule K-1) already reads `config.yaml` from a mounted path and checks it against a schema.
  - **Secrets as files match.** Chassis ADR 0014 (rules X-1 and X-2) reads secrets only from files and never copies them into the environment. On Docker Compose, the files are mounted by Compose's own secrets feature, in the place the chassis already looks.
  - **Overrides are the deviation.** K-1 allows environment variables only for a few standard runtime settings. This record lets any non-secret setting be overridden.
  - Chassis ADR 0014 is already flagged, because it speaks of Kubernetes ConfigMaps and Secrets. Its rules carry over to Compose almost unchanged.
- **Fastify:** there is an official plugin, `@fastify/env`, that reads environment variables and checks them against a schema. It is not needed. The chassis has one config loader that reads the file, applies overrides and validates everything together; the plugin would be a second place where configuration is checked.

### Rules that follow

- An override is refused for any setting marked as a secret.
- An override is validated exactly as the file is. An invalid one stops start-up.
- `config describe` shows, for each setting, whether its value came from the file, an override or the default, with secrets hidden.

### Revisit when

- Overrides are used so widely that the file no longer describes the running service.
