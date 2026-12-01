// The entry of the `test` Docker target: sample's own routes plus the fixture routes. The real image starts src/main.ts.
import { defineService } from "@outer-pale/chassis-core";
import { createIdempotencyStore } from "@outer-pale/chassis-db";
import { startEvents } from "@outer-pale/chassis-events";
import { http, routeMeta } from "@outer-pale/chassis-http";
import { Config } from "../../src/config.ts";
import { forEvents, openDb, readDbPassword } from "../../src/db.ts";
import { ev } from "../../src/events/example.ts";
import { routes as realRoutes } from "../../src/routes/index.ts";
import { subscriptions } from "../../src/subscriptions.ts";
import { configureFaults } from "../../src/testing/faults.ts";
import { fixtureRoutes } from "./routes.ts";

const routes = [...realRoutes, ...fixtureRoutes];

const service = defineService({
  name: "sample",
  config: { schema: Config, file: new URL("../../config/config.yaml", import.meta.url).pathname },
  http: { routes: routeMeta(routes) },
  database: { poolMax: 10 },
  events: ev.declaration,
});

const { config, logger, lifecycle } = await service.start();
configureFaults(config.settings.testing);
const db = openDb({ service: "sample", settings: config.settings.db, password: readDbPassword(), lifecycle });
const app = await http({
  routes,
  logger,
  auth: { audience: "sample", ...config.settings.auth },
  lifecycle,
  db: createIdempotencyStore(db),
});
startEvents({ service: "sample", db: forEvents(db), lifecycle, subscriptions });
await app.listen({ port: 8080, host: "0.0.0.0" });
