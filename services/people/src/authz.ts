import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { authz, OPENFGA_KEY_SECRET, type Authz, type AuthzSettingsType } from "@outer-pale/chassis-authz";
import { serviceTokens, type ChassisLogger, type Outbound } from "@outer-pale/chassis-core";

/** Where the platform mounts this service's client secret, the one it gets service tokens from edge-auth with. */
const CLIENT_SECRET = "client-secret";

const serviceDir = fileURLToPath(new URL("..", import.meta.url));
// The image carries a copy of the platform's base module at /app/fga (Dockerfile); in the repository it is at the root.
const inImage = join(serviceDir, "fga/base.fga");

/**
 * The organisation is the base module's `tenant`, not a type of this service's own (docs/designs/org-admin.md), so a grant
 * on the row `<tenant id>` is a grant on `tenant:<tenant id>`. platform/index.json gives that type to this service alone.
 */
const shared = {
  service: "people",
  relations: [
    { type: "tenant", relation: "admin", sensitive: true },
    { type: "tenant", relation: "can_manage_people", sensitive: true },
  ],
  model: "src/authz/model.fga",
  serviceDir,
  baseSource: readFileSync(existsSync(inImage) ? inImage : join(serviceDir, "../../fga/base.fga"), "utf8"),
  types: { organisation: "tenant" },
};

/**
 * The registration, made at import: `defineService` takes its `declaration` and `events({...})` its `eventsOptions`, both
 * before the configuration is loaded. It never makes a call: {@link openAuthz} builds the one that does.
 */
export const registration = authz({
  ...shared,
  outbound: { request: () => Promise.reject(new Error("the authz registration makes no calls: use openAuthz()")), close: async () => {} },
  settings: { url: "http://registration.invalid", storeId: "registration", modelId: "registration" },
  key: "registration",
});

/** Reads the OpenFGA key and this service's client secret, as the platform mounts them. */
export function readAuthzSecrets(secretsRoot = "/run/secrets/chassis"): { key: string; clientSecret: string } {
  const read = (name: string) => readFileSync(join(secretsRoot, name), "utf8");
  return { key: read(OPENFGA_KEY_SECRET), clientSecret: read(CLIENT_SECRET) };
}

/**
 * The service's authz, over an outbound client with the `openfga`, `permissions` and `edgeAuth` targets. It makes no call
 * itself, so the service starts with all three down. Pass the result to `openDb({ authz })`, which gives a transaction
 * `trx.grant`.
 */
export function openAuthz(opts: { outbound: Outbound; settings: AuthzSettingsType; key: string; clientSecret: string; logger: ChassisLogger }): Authz {
  const { outbound, settings, key, clientSecret, logger } = opts;
  return authz({ ...shared, outbound, settings, key, tokens: serviceTokens({ outbound, service: "people", secret: clientSecret }), logger });
}
