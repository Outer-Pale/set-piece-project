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
export async function buildApp(url: string, jwksUrl: string, lines: string[] = [], fgaUrl = "http://openfga.invalid", db?: Db<DB>, permissionsUrl = "http://permissions.invalid") {
  const targets = { keycloak: { url }, openfga: { url: fgaUrl }, permissions: { url: permissionsUrl }, edgeAuth: { url: permissionsUrl } };
  const outbound = createOutbound({ targets, report: () => undefined });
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

interface Claims {
  sub: string;
  client_id: string;
  tenant: string;
  /** A session that used two-step sign-in, unless this says otherwise. */
  scope?: string;
}

/** With `db`, the routes that make a change work too, but those about admins need `permissionsUrl` as well: something that answers for permissions and edge-auth. */
export async function startPeople(db?: Db<DB>, permissionsUrl?: string) {
  const keycloak = await startFakeKeycloak();
  const jwks = await startTestJwks();
  const lines: string[] = [];
  const openfga = await startFakeOpenFga(FGA);
  const app = await buildApp(keycloak.url, jwks.url, lines, openfga.url, db, permissionsUrl);
  const call = async (method: "GET" | "POST" | "DELETE", url: string, claims: Claims, headers: Record<string, string> = {}, payload?: object) => {
    const token = await mintInternalToken({ aud: "people", scope: "openid two-step", ...claims }, { jwks });
    const res = await app.inject({ method, url, headers: { "x-chassis-internal-token": token, ...headers }, ...(payload && { payload }) });
    return { status: res.statusCode, body: JSON.parse(res.body) as Record<string, unknown> };
  };
  const get = (url: string, claims: Claims, headers?: Record<string, string>) => call("GET", url, claims, headers);
  return {
    keycloak,
    openfga,
    lines,
    asPerson: (url: string, tenant = TENANT_A, headers?: Record<string, string>, sub = CALLER) =>
      get(url, { sub, client_id: "setpiece-test", tenant }, headers),
    /** A change made as the same person, under a new Idempotency-Key unless one is given. */
    change: (method: "POST" | "DELETE", url: string, payload?: object, key: string = randomUUID(), tenant = TENANT_A, sub = CALLER) =>
      call(method, url, { sub, client_id: "setpiece-test", tenant }, { "idempotency-key": key }, payload),
    /** The same person in a session that used a password alone. */
    withPasswordAlone: (method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
      call(method, url, { sub: CALLER, client_id: "setpiece-test", tenant: TENANT_A, scope: "openid" }, method === "GET" ? {} : { "idempotency-key": randomUUID() }, payload),
    asService: (url: string, tenant = TENANT_A) => get(url, { sub: "svc:sample", client_id: "svc:sample", tenant }),
    close: async () => {
      await app.close();
      await jwks.close();
      await openfga.stop();
      await keycloak.close();
    },
  };
}
