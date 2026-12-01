import { defineService } from "@outer-pale/chassis-core";
import { createIdempotencyStore } from "@outer-pale/chassis-db";
import { startEvents } from "@outer-pale/chassis-events";
import { http, routeMeta } from "@outer-pale/chassis-http";
import { Config } from "./config.ts";
import { openDb, readDbPassword } from "./db.ts";
import { ev } from "./events/relationship.ts";
import { routes } from "./routes/index.ts";
import { subscriptions } from "./subscriptions.ts";

const service = defineService({
  name: "permissions",
  config: { schema: Config, file: new URL("../config/config.yaml", import.meta.url).pathname },
  http: { routes: routeMeta(routes) },
  database: { poolMax: 10 },
  events: ev.declaration,
});

// The service is ready once it listens and its database is reachable and migrated; /livez and /readyz exist from the start.
// OpenFGA is not part of readiness: with it down the service still starts.
const { config, logger, lifecycle } = await service.start();
const { settings } = config;
const db = openDb({ service: "permissions", settings: settings.db, password: readDbPassword(), lifecycle });
const app = await http({
  routes,
  logger,
  auth: { audience: "permissions", ...settings.auth },
  lifecycle,
  db: createIdempotencyStore(db),
});
// Subscriptions start in the background and Kafka shows in /readyz without ever failing it; with none, nothing connects.
startEvents({ service: "permissions", db, lifecycle, subscriptions });
await app.listen({ port: 8080, host: "0.0.0.0" });
