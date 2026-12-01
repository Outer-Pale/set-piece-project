// The entry of the `test` Docker target: sample's own routes plus the fixture routes. The real image starts src/main.ts.
import { defineService } from "@outer-pale/chassis-core";
import { http, routeMeta } from "@outer-pale/chassis-http";
import { Config } from "../../src/config.ts";
import { routes as realRoutes } from "../../src/routes/index.ts";
import { fixtureRoutes } from "./routes.ts";

const routes = [...realRoutes, ...fixtureRoutes];

const service = defineService({
  name: "sample",
  config: { schema: Config, file: new URL("../../config/config.yaml", import.meta.url).pathname },
  http: { routes: routeMeta(routes) },
});

const { config, logger } = await service.start();
const app = await http({
  routes,
  logger,
  auth: { audience: "sample", ...config.settings.auth },
});
await app.listen({ port: 8080, host: "0.0.0.0" });
