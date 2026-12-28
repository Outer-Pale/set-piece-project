import { fileURLToPath } from "node:url";

// AUTHZ_TARGET picks where the authz tests run (plan 05-30; CONTEXT D-04, D-12). `ci` (the default) is the CI authz job:
// edge-auth, permissions and sample as processes against the stand-in in platform/chain/ci, with a TCP switch and HTTP
// recorders in sample's paths. `host` is the real stack on harry-msi-server, run by scripts/authz-check: every request goes
// through Kong with a real Keycloak token for a test user, database reads go through `COMPOSE exec postgres psql` as the
// superuser, and "refuse every connection to permissions" becomes "stop permissions for the test, then start it again".
// Nothing here reads a file at import time, so `vitest list` and the config work on a machine with no secrets.

export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
export const TARGET: "ci" | "host" = process.env.AUTHZ_TARGET === "host" ? "host" : "ci";
export const ON_HOST = TARGET === "host";

const env = (name: string, fallback: string): string => process.env[name] ?? fallback;

/** Tags the examples a run creates (`authz-<run>-<uuid>`), so scripts/authz-check's EXIT trap can delete them by it. */
export const RUN = env("AUTHZ_RUN_ID", "local");

/** The Compose wrapper: the stand-in's in CI, the real stack's on the host (as platform/chain/src/target.ts). */
export const COMPOSE = ON_HOST ? env("COMPOSE", `${ROOT}scripts/compose`) : `${ROOT}platform/chain/ci/compose`;

/**
 * Tests that do not run on the host, by name, with the reason. scripts/authz-check reads these lines for `--list`, so keep
 * one entry per line in the form `"<name>": "<reason>",`. The vitest config turns them into a name filter on the host, so
 * they are reported as skipped and their files start nothing.
 */
export const HOST_SKIPS: Record<string, string> = {
  "openfga-stopped-503": "Phase 6 drill (D-12)",
  "breaker-opens-and-reports-once": "Phase 6 drill (D-12)",
  "openfga-back-recovers": "Phase 6 drill (D-12)",
  "cross-tenant-denied": "one tenant per deployment (ADR 0021); proven in the CI authz job",
  "first-admin-made-once": "starts people again and again with a Keycloak of its own; proven in the CI authz job",
  "reconcile-finds-a-deleted-owner-tuple": "deletes a tuple behind permissions' back; proven in the CI authz job",
};

/** Matches a test whose own title starts with a skipped name (`<name>:`), and nothing else. */
export const HOST_SKIP_PATTERN = new RegExp(`^(?!.*(?:^|\\s)(?:${Object.keys(HOST_SKIPS).join("|")}):)`);

/** Where the host stack is reached; the defaults are those of scripts/edge-check, scripts/chain-check and scripts/data-check. */
export const HOST = {
  baseUrl: () => new URL(env("EDGE_BASE_URL", "https://localhost")),
  cacert: () => env("EDGE_CACERT", `${ROOT}secrets/kong_tls.crt`),
  passwordFile: () => env("EDGE_TEST_PASSWORD_FILE", `${ROOT}secrets/keycloak_test_user_password`),
  /** The dev tenant's test users (keycloak/realm.test.json): the first is each test's first person, the second its second. */
  users: () => env("AUTHZ_HOST_USERS", "test-dev test-dev-2").split(/\s+/).filter(Boolean),
  /** edge-auth's signing key on the host (Compose secret `edge_auth_signing_key`), for the foreign-type token only. */
  signingKeyFile: () => env("EDGE_AUTH_SIGNING_KEY_FILE", `${ROOT}secrets/edge_auth_signing_key`),
  /** permissions on the services network, reached from inside the sample container (it is not behind Kong). */
  permissionsUrl: () => env("AUTHZ_PERMISSIONS_URL", "http://permissions:8080"),
  pgSuperuser: () => env("PG_SUPERUSER", "postgres"),
  pgSuperuserSecret: () => env("PG_SUPERUSER_SECRET", "/run/secrets/postgres_password"),
};
