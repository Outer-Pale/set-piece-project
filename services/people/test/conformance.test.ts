import { conformance } from "@outer-pale/chassis-testing";
import { routes } from "../src/routes/index.ts";
import { buildApp } from "./fixtures/app.ts";
import { id, startFakeKeycloak } from "./fixtures/keycloak.ts";

const sample = { sub: "svc:sample", client_id: "svc:sample" };

conformance(
  {
    name: "people",
    routes,
    build: async (jwks) => {
      const keycloak = await startFakeKeycloak();
      // The suite's own test tenant is an organisation too, so a valid token gets an answer.
      keycloak.members.get = () => [{ id: id(1), username: "alice", enabled: true }];
      keycloak.members.has = () => true;
      const app = await buildApp(keycloak.url, jwks.url);
      app.addHook("onClose", () => keycloak.close());
      return app as never;
    },
  },
  {
    routes: [
      { method: "GET", url: "/v1/people" },
      { method: "GET", url: `/v1/people/${id(1)}/active`, claims: sample },
    ],
  },
);
