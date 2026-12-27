import { defineService } from "@outer-pale/chassis-core";
import { createIdempotencyStore } from "@outer-pale/chassis-db";
import { startEvents } from "@outer-pale/chassis-events";
import { http, routeMeta } from "@outer-pale/chassis-http";
import { openAuthz, readAuthzSecrets, registration } from "./authz.ts";
import { Config } from "./config.ts";
import { openDb, readDbPassword } from "./db.ts";
import { ev } from "./events/example.ts";
import { linkTenants } from "./link-tenants.ts";
import { routes } from "./routes/index.ts";
import { subscriptions } from "./subscriptions.ts";
import { configureFaults } from "./testing/faults.ts";

const service = defineService({
  name: "sample",
  config: { schema: Config, file: new URL("../config/config.yaml", import.meta.url).pathname },
  // OpenFGA is not here: it is reached through the authz.url setting, and is never a start-up dependency (R-6).
  uses: ["edge-auth", "people", "permissions"],
  http: { routes: routeMeta(routes) },
  database: { poolMax: 10 },
  events: ev.declaration,
  // The chassis takes the services this one gets tokens for from here, and authz() names only permissions.
  authz: { ...registration.declaration, calls: [...registration.declaration.calls, "people"] },
});

// The service is ready once it listens and its database is reachable and migrated; /livez and /readyz exist from the start.
// OpenFGA is not part of readiness: with it down the service still starts, and checks fail closed with 503.
const started = await service.start();
const { config, logger, lifecycle } = started;
const { settings } = config;
configureFaults(settings.testing);
const authz = openAuthz({
  settings: settings.authz,
  outbound: settings.outbound,
  permissionsUrl: settings.uses.permissions.url,
  peopleUrl: settings.uses.people.url,
  edgeAuthUrl: settings.uses["edge-auth"].url,
  ...readAuthzSecrets(),
  logger,
});
const db = openDb({ service: "sample", settings: settings.db, password: readDbPassword(), lifecycle, authz });
const app = await http({
  routes,
  logger,
  auth: { audience: "sample", ...settings.auth },
  lifecycle,
  db: createIdempotencyStore(db),
});
// Subscriptions start in the background and Kafka shows in /readyz without ever failing it; with none, nothing connects.
// The consumer's drops, parks and retries reach the service's log only through these; without them they are silent
// (chassis-events defaults to a no-op logger). The consumer calls (message, fields); pino takes (fields, message).
const loopLogger = {
  warn: (message: string, fields?: Record<string, unknown>) => logger.warn(fields ?? {}, message),
  error: (message: string, fields?: Record<string, unknown>) => logger.error(fields ?? {}, message),
};
startEvents({ service: "sample", db, lifecycle, subscriptions, logger: loopLogger, reportLogger: logger });
await app.listen({ port: 8080, host: "0.0.0.0" });
// Examples an older release made get their organisation link in the background, tried again each minute until all have it.
const link = (): Promise<void> =>
  linkTenants(db, started.platformIndex()?.tenants ?? []).then(
    (linked) => logger.info({ event: "sample.tenant_links", linked }, `linked ${linked} examples to their organisation`),
    (error: unknown) => {
      logger.error({ event: "sample.tenant_links_failed", err: error }, "linking examples to their organisation stopped; trying again in a minute");
      setTimeout(() => void link(), 60_000).unref();
    },
  );
void link();
