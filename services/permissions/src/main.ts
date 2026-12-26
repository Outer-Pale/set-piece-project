import { readFileSync } from "node:fs";
import { OPENFGA_KEY_SECRET } from "@outer-pale/chassis-authz";
import { createOutbound, defineService } from "@outer-pale/chassis-core";
import { createIdempotencyStore } from "@outer-pale/chassis-db";
import { startEvents } from "@outer-pale/chassis-events";
import { http, routeMeta } from "@outer-pale/chassis-http";
import { Config } from "./config.ts";
import { openDb, readDbPassword } from "./db.ts";
import { useApply } from "./apply.ts";
import { ev } from "./events/relationship.ts";
import { usePlatformIndex } from "./ownership.ts";
import { routes } from "./routes/index.ts";
import { usePageTokenKey } from "./routes/list-grants.ts";
import { readStored } from "./store.ts";
import { subscriptionsFor } from "./subscriptions.ts";

const service = defineService({
  name: "permissions",
  config: { schema: Config, file: new URL("../config/config.yaml", import.meta.url).pathname },
  http: { routes: routeMeta(routes) },
  database: { poolMax: 10 },
  events: ev.declaration,
});

// The service is ready once it listens and its database is reachable and migrated; /livez and /readyz exist from the start.
// OpenFGA is not part of readiness: with it down the service still starts.
const started = await service.start();
const { config, logger, lifecycle } = started;
const { settings } = config;
const dbPassword = readDbPassword();
const db = openDb({ service: "permissions", settings: settings.db, password: dbPassword, lifecycle });
usePageTokenKey(dbPassword);
// Ownership is checked against the generated platform index (D-20); without it every write would be refused, so stop.
const index = started.platformIndex();
if (index === undefined) throw new Error("permissions needs the platform index (platform/index.json) to check ownership");
usePlatformIndex(index);
// The stored op is applied to OpenFGA after commit through the openfga target, behind its breaker (D-09, D-21).
const outbound = createOutbound({
  targets: { openfga: { url: settings.authz.url } },
  settings: settings.outbound,
  report: (r) => logger.warn({ event: r.event, target: r.target }, `breaker open for ${r.target}`),
});
const key = readFileSync(`/run/secrets/chassis/${OPENFGA_KEY_SECRET}`, "utf8");
useApply({ readStored: (ctx, k) => readStored(db, ctx, k), openfga: { outbound, settings: settings.authz, key } });
const app = await http({
  routes,
  logger,
  auth: { audience: "permissions", ...settings.auth },
  lifecycle,
  db: createIdempotencyStore(db),
});
// Subscriptions start in the background and Kafka shows in /readyz without ever failing it. permissions consumes its own
// cmd.permissions (the outbox path of the grant, D-22) with the same store, apply and ownership check as the routes.
// The consumer's drops, parks and retries reach the service's log only through these; without them they are silent
// (chassis-events defaults to a no-op logger). The consumer calls (message, fields); pino takes (fields, message).
const loopLogger = {
  warn: (message: string, fields?: Record<string, unknown>) => logger.warn(fields ?? {}, message),
  error: (message: string, fields?: Record<string, unknown>) => logger.error(fields ?? {}, message),
};
startEvents({ service: "permissions", db, lifecycle, subscriptions: subscriptionsFor(index), logger: loopLogger, reportLogger: logger });
await app.listen({ port: 8080, host: "0.0.0.0" });
