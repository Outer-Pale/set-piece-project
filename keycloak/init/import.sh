#!/usr/bin/env bash
# keycloak-init's entrypoint (plan 02-21, REQ-5.3, Pitfall 3): apply exactly one realm file with
# keycloak-config-cli, keycloak/realm.test.json when SEED_TEST_USERS=true, else keycloak/realm.json.
# Never both. The organization post-check runs next, in keycloak-init-check: this image has no jq or Node.
set -euo pipefail

if [ "${SEED_TEST_USERS:-false}" = true ]; then file=realm.test.json; else file=realm.json; fi
echo "keycloak-init: importing keycloak/$file"

KEYCLOAK_PASSWORD=$(cat /run/secrets/keycloak_admin_password)
export KEYCLOAK_PASSWORD IMPORT_FILES_LOCATIONS="/config/keycloak/$file" IMPORT_VARSUBSTITUTION_ENABLED=true
# Same command as the image entrypoint; JAVA_OPTS is split on purpose.
# shellcheck disable=SC2086
exec java -Dpolyglot.engine.userResourceCache=/tmp/graalvm ${JAVA_OPTS:-} -jar /app/keycloak-config-cli.jar
