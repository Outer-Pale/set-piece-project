import { randomUUID } from "node:crypto";
import { createChassisLogger, createLifecycle, createOutbound } from "@outer-pale/chassis-core";
import { createIdempotencyStore, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import { mintInternalToken, startFakeOpenFga, startTestJwks, TEST_ISSUER } from "@outer-pale/chassis-testing";
import type { DB } from "../../src/db-types.ts";
import { openAuthz } from "../../src/authz.ts";
import { createKeycloak } from "../../src/keycloak.ts";
import { createRoutes } from "../../src/routes/index.ts";
import { SECRET, startFakeKeycloak, TENANT_A } from "./keycloak.ts";

/** The OpenFGA every test app asks. */
export const FGA = { storeId: "store", modelId: "model", presharedKey: "openfga-key" };

/** The service in front of a Keycloak at `url` and an OpenFGA at `fgaUrl`, checking tokens against `jwksUrl`. */
export async function buildApp(url: string, jwksUrl: string, lines: string[] = [], fgaUrl = "http://openfga.invalid", db?: Db<DB>) {
  const outbound = createOutbound({ targets: { keycloak: { url }, openfga: { url: fgaUrl } }, report: () => undefined });
  const logger = createChassisLogger({ service: "people", write: (line) => void lines.push(line) });
  const { storeId, modelId, presharedKey: key } = FGA;
  const authz = openAuthz({ outbound, settings: { url: fgaUrl, storeId, modelId }, key, clientSecret: "secret", logger });
  if (db) authz.useDb(db);
  const app = await http({
    routes: createRoutes({ keycloak: createKeycloak({ outbound, secret: SECRET }), secret: SECRET, authz }),
    logger,
    auth: { audience: "people", issuer: TEST_ISSUER, jwksUrl },
    lifecycle: createLifecycle(),
    ...(db && { db: createIdempotencyStore(db) }),
  });
  app.addHook("onClose", () => outbound.close());
  return app;
}

/** The person `asPerson` calls as. */
export const CALLER = "11111111-1111-4111-8111-111111111111";

/** With `db`, the routes that make a change work too. */
export async function startPeople(db?: Db<DB>) {
  const keycloak = await startFakeKeycloak();
  const jwks = await startTestJwks();
  const lines: string[] = [];
  const openfga = await startFakeOpenFga(FGA);
  const app = await buildApp(keycloak.url, jwks.url, lines, openfga.url, db);
  const call = async (method: "GET" | "POST" | "DELETE", url: string, claims: { sub: string; client_id: string; tenant: string }, headers: Record<string, string> = {}, payload?: object) => {
    const token = await mintInternalToken({ aud: "people", ...claims }, { jwks });
    const res = await app.inject({ method, url, headers: { "x-chassis-internal-token": token, ...headers }, ...(payload && { payload }) });
    return { status: res.statusCode, body: JSON.parse(res.body) as Record<string, unknown> };
  };
  const get = (url: string, claims: { sub: string; client_id: string; tenant: string }, headers?: Record<string, string>) => call("GET", url, claims, headers);
  return {
    keycloak,
    openfga,
    lines,
    asPerson: (url: string, tenant = TENANT_A, headers?: Record<string, string>) =>
      get(url, { sub: CALLER, client_id: "setpiece-test", tenant }, headers),
    /** A change made as the same person, under a new Idempotency-Key unless one is given. */
    change: (method: "POST" | "DELETE", url: string, payload?: object, key: string = randomUUID(), tenant = TENANT_A) =>
      call(method, url, { sub: CALLER, client_id: "setpiece-test", tenant }, { "idempotency-key": key }, payload),
    asService: (url: string, tenant = TENANT_A) => get(url, { sub: "svc:sample", client_id: "svc:sample", tenant }),
    close: async () => {
      await app.close();
      await jwks.close();
      await openfga.stop();
      await keycloak.close();
    },
  };
}
