#!/usr/bin/env bash
# keycloak-init's entrypoint (plan 02-21, REQ-5.3, Pitfall 3): apply exactly one realm file with
# keycloak-config-cli, keycloak/realm.test.json when SEED_TEST_USERS=true, else keycloak/realm.json.
# Never both. The organization post-check runs next, in keycloak-init-check: this image has no jq or Node.
set -euo pipefail

if [ "${SEED_TEST_USERS:-false}" = true ]; then file=realm.test.json; else file=realm.json; fi
echo "keycloak-init: importing keycloak/$file"

KEYCLOAK_PASSWORD=$(cat /run/secrets/keycloak_admin_password)
export KEYCLOAK_PASSWORD IMPORT_FILES_LOCATIONS="/config/keycloak/$file" IMPORT_VARSUBSTITUTION_ENABLED=true
# realm.json lists no members, and by default the import takes that as "remove everyone": a changed file or origin
# would empty the organization of a deploy (OP-466). An organization dropped from tenants.yaml now also stays.
export IMPORT_MANAGED_ORGANIZATION=no-delete
# The same for Keycloak's required actions, such as "choose a new password": the realm file names only the two it changes, and
# one dropped from it stays.
export IMPORT_MANAGED_REQUIRED_ACTION=no-delete

# Email. Port 465 is TLS from the first byte; any other port starts in the clear and upgrades with STARTTLS.
if [ -n "${SMTP_HOST:-}" ]; then
  [ -n "${SMTP_FROM:-}" ] || { echo "keycloak-init: SMTP_HOST is set, so SMTP_FROM must name the sender's address" >&2; exit 1; }
  if [ "${SMTP_PORT:-465}" = 465 ]; then export SMTP_SSL=true; else export SMTP_STARTTLS=true; fi
  if [ -n "${SMTP_USER:-}" ]; then export SMTP_AUTH=true; fi
  export RESET_PASSWORD_ALLOWED=true # the sign-in page offers "Forgotten password" only when a link can be sent
fi
[ -n "${SMTP_FROM:-}" ] || unset SMTP_FROM # the realm file's default

# Same command as the image entrypoint; JAVA_OPTS is split on purpose.
# shellcheck disable=SC2086
exec java -Dpolyglot.engine.userResourceCache=/tmp/graalvm ${JAVA_OPTS:-} -jar /app/keycloak-config-cli.jar
