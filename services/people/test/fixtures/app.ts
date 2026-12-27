import { createChassisLogger, createLifecycle, createOutbound } from "@outer-pale/chassis-core";
import { http } from "@outer-pale/chassis-http";
import { mintInternalToken, startTestJwks, TEST_ISSUER } from "@outer-pale/chassis-testing";
import { createKeycloak } from "../../src/keycloak.ts";
import { createRoutes } from "../../src/routes/index.ts";
import { SECRET, startFakeKeycloak, TENANT_A } from "./keycloak.ts";

/** The service in front of a Keycloak at `url`, checking tokens against `jwksUrl`. */
export async function buildApp(url: string, jwksUrl: string, lines: string[] = []) {
  const outbound = createOutbound({ targets: { keycloak: { url } }, report: () => undefined });
  const app = await http({
    routes: createRoutes({ keycloak: createKeycloak({ outbound, secret: SECRET }), secret: SECRET }),
    logger: createChassisLogger({ service: "people", write: (line) => void lines.push(line) }),
    auth: { audience: "people", issuer: TEST_ISSUER, jwksUrl },
    lifecycle: createLifecycle(),
  });
  app.addHook("onClose", () => outbound.close());
  return app;
}

export async function startPeople() {
  const keycloak = await startFakeKeycloak();
  const jwks = await startTestJwks();
  const lines: string[] = [];
  const app = await buildApp(keycloak.url, jwks.url, lines);
  const get = async (url: string, claims: { sub: string; client_id: string; tenant: string }, headers: Record<string, string> = {}) => {
    const token = await mintInternalToken({ aud: "people", ...claims }, { jwks });
    const res = await app.inject({ method: "GET", url, headers: { "x-chassis-internal-token": token, ...headers } });
    return { status: res.statusCode, body: JSON.parse(res.body) as Record<string, unknown> };
  };
  return {
    keycloak,
    lines,
    asPerson: (url: string, tenant = TENANT_A, headers?: Record<string, string>) =>
      get(url, { sub: "11111111-1111-4111-8111-111111111111", client_id: "setpiece-test", tenant }, headers),
    asService: (url: string, tenant = TENANT_A) => get(url, { sub: "svc:sample", client_id: "svc:sample", tenant }),
    close: async () => {
      await app.close();
      await jwks.close();
      await keycloak.close();
    },
  };
}
