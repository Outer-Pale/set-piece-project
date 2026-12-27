import { createOutbound, defineService } from "@outer-pale/chassis-core";
import { http, routeMeta } from "@outer-pale/chassis-http";
import { Config } from "./config.ts";
import { createKeycloak } from "./keycloak.ts";
import { createRoutes, routes } from "./routes/index.ts";

const service = defineService({
  name: "people",
  config: {
    schema: Config,
    file: new URL("../config/config.yaml", import.meta.url).pathname,
    secrets: ["keycloak_people_secret"],
  },
  http: { routes: routeMeta(routes) },
});

const { config, logger, lifecycle } = await service.start();
const { settings } = config;
const secret = config.secret("keycloak_people_secret");
const outbound = createOutbound({
  targets: { keycloak: { url: settings.keycloakUrl } },
  settings: settings.outbound,
  report: (r) => logger.warn({ event: r.event, target: r.target }, `breaker open for ${r.target}`),
});
const app = await http({
  routes: createRoutes({ keycloak: createKeycloak({ outbound, secret }), secret }),
  logger,
  auth: { audience: "people", ...settings.auth },
  lifecycle,
});
await app.listen({ port: 8080, host: "0.0.0.0" });
