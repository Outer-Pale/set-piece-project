import { createOutbound, defineService } from "@outer-pale/chassis-core";
import { http, routeMeta } from "@outer-pale/chassis-http";
import { Config } from "./config.ts";
import { openDb, readDbPassword } from "./db.ts";
import { ev } from "./events/organisation.ts";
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
  http: { routes: routeMeta(routes) },
  database: { poolMax: 10 },
  events: ev.declaration,
});

// The service is ready once it listens and its database is reachable and migrated.
const { config, logger, lifecycle, platformIndex } = await service.start();
const { settings } = config;
const secret = config.secret("keycloak_people_secret");
const outbound = createOutbound({
  targets: { keycloak: { url: settings.keycloakUrl } },
  settings: settings.outbound,
  report: (r) => logger.warn({ event: r.event, target: r.target }, `breaker open for ${r.target}`),
});
const db = openDb({ service: "people", settings: settings.db, password: readDbPassword(), lifecycle });
const app = await http({
  routes: createRoutes({ keycloak: createKeycloak({ outbound, secret }), secret }),
  logger,
  auth: { audience: "people", ...settings.auth },
  lifecycle,
});
await app.listen({ port: 8080, host: "0.0.0.0" });
// Organisations with no row yet get one in the background, tried again each minute until all have it.
const record = (): Promise<void> =>
  recordOrganisations(db, platformIndex()?.tenants ?? []).then(
    (made) => logger.info({ event: "people.organisations_recorded", made }, `recorded ${made} new organisations`),
    (error: unknown) => {
      logger.error({ event: "people.organisations_failed", err: error }, "recording organisations stopped; trying again in a minute");
      setTimeout(() => void record(), 60_000).unref();
    },
  );
void record();
