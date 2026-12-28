import { createOutbound, defineService } from "@outer-pale/chassis-core";
import { createIdempotencyStore } from "@outer-pale/chassis-db";
import { http, routeMeta } from "@outer-pale/chassis-http";
import { openAuthz, readAuthzSecrets, registration } from "./authz.ts";
import { Config } from "./config.ts";
import { openDb, readDbPassword } from "./db.ts";
import { ev } from "./events/organisation.ts";
import { makeFirstAdmin } from "./first-admin.ts";
import { createKeycloak } from "./keycloak.ts";
import { recordOrganisations } from "./organisations.ts";
import { createRoutes, routes } from "./routes/index.ts";

const service = defineService({
  name: "people",
  config: {
    schema: Config,
    file: new URL("../config/config.yaml", import.meta.url).pathname,
    secrets: ["keycloak_people_secret"],
  },
  // OpenFGA and Keycloak are not here: neither is a start-up dependency.
  uses: ["edge-auth", "permissions"],
  http: { routes: routeMeta(routes) },
  database: { poolMax: 10 },
  events: ev.declaration,
  authz: registration.declaration,
});

// The service is ready once it listens and its database is reachable and migrated.
const { config, logger, lifecycle, platformIndex } = await service.start();
const { settings } = config;
const secret = config.secret("keycloak_people_secret");
const outbound = createOutbound({
  targets: {
    keycloak: { url: settings.keycloakUrl },
    openfga: { url: settings.authz.url },
    permissions: { url: settings.uses.permissions.url },
    edgeAuth: { url: settings.uses["edge-auth"].url },
  },
  settings: settings.outbound,
  report: (r) => logger.warn({ event: r.event, target: r.target }, `breaker open for ${r.target}`),
});
const authz = openAuthz({ outbound, settings: settings.authz, ...readAuthzSecrets(), logger });
const db = openDb({ service: "people", settings: settings.db, password: readDbPassword(), lifecycle, authz });
const keycloak = createKeycloak({ outbound, secret });
const app = await http({
  routes: createRoutes({ keycloak, secret, authz }),
  logger,
  auth: { audience: "people", ...settings.auth },
  lifecycle,
  db: createIdempotencyStore(db),
});
await app.listen({ port: 8080, host: "0.0.0.0" });
// In the background, tried again each minute until both are done: organisations with no row yet get one, then the person
// the operator names becomes the first admin of each organisation that has not had one.
const prepare = async (): Promise<void> => {
  const tenants = platformIndex()?.tenants ?? [];
  const made = await recordOrganisations(db, tenants);
  logger.info({ event: "people.organisations_recorded", made }, `recorded ${made} new organisations`);
  await makeFirstAdmin({ db, keycloak, logger }, tenants, settings.firstAdmin);
};
const start = (): Promise<void> =>
  prepare().catch((error: unknown) => {
    logger.error({ event: "people.start_failed", err: error }, "recording organisations or their first admin stopped; trying again in a minute");
    setTimeout(() => void start(), 60_000).unref();
  });
void start();
