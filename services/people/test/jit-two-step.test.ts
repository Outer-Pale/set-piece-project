// JiT (plan 3.6): the refusal seen from a person's older session, from someone else's organisation and while OpenFGA is down.
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createOutbound, type Outbound } from "@outer-pale/chassis-core";
import { migrate, type Db } from "@outer-pale/chassis-db";
import { mintInternalToken, readOutbox, startFakeOpenFga, startTestJwks, startTestPostgres, type FakeOpenFga, type TestJwks, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { openAuthz } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { recordOrganisations } from "../src/organisations.ts";
import { buildApp, FGA } from "./fixtures/app.ts";
import { id, startFakeKeycloak, TENANT_A, TENANT_B, type FakeKeycloak } from "./fixtures/keycloak.ts";

const MEMBERS = "/v1/people/members";
const [ALICE, DAVE] = [id(1), id(4)];
const [PASSWORD_ALONE, TWO_STEPS] = ["openid organization", "openid organization two-step"];
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

let pg: TestPostgres;
let db: Db<DB>;
let outbound: Outbound;
let jwks: TestJwks;
let permissions: Server;
let permissionsUrl: string;
let openfga: FakeOpenFga;
let keycloak: FakeKeycloak;
let app: Awaited<ReturnType<typeof buildApp>>;

interface Call {
  as: string;
  scope: string;
  tenant?: string;
  key?: string;
  on?: typeof app;
}
async function call(method: "GET" | "POST", url: string, { as, scope, tenant = TENANT_A, key = randomUUID(), on = app }: Call) {
  const token = await mintInternalToken({ aud: "people", sub: as, client_id: "setpiece-test", tenant, scope }, { jwks });
  const res = await on.inject({
    method,
    url,
    headers: { "x-chassis-internal-token": token, ...(method === "POST" && { "idempotency-key": key }) },
    ...(method === "POST" && { payload: {} }),
  });
  return { status: res.statusCode, body: JSON.parse(res.body) as Record<string, unknown> };
}
const row = () => pg.admin(`select admins::text || ' ' || admins_leaving::text from organisations where id = '${TENANT_A}'`, "people");
const audits = async () =>
  (await readOutbox(pg, "people")).filter((r) => r.type === "people.audit.person.v1").map((r) => [r.ce_authid, (r.payload as { action: string }).action]);

beforeAll(async () => {
  // Stands in for edge-auth and permissions, and passes each change on to the fake OpenFGA.
  permissions = createServer((req, res) => {
    let text = "";
    req.on("data", (chunk) => (text += String(chunk)));
    req.on("end", () => {
      if (req.url === "/v1/service-tokens") {
        return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ access_token: "stub", expires_in: 60 }));
      }
      const { user, object } = JSON.parse(text) as { user: string; object: string };
      openfga[req.url === "/v1/grants" ? "allow" : "revoke"](user, "can_manage_people", object);
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((resolve) => permissions.listen(0, "127.0.0.1", resolve));
  permissionsUrl = `http://127.0.0.1:${(permissions.address() as AddressInfo).port}`;
  jwks = await startTestJwks();
  pg = await startTestPostgres({ services: ["people"] });
  const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
  await migrate({ service: "people", settings, password: pg.password, serviceDir });
  outbound = createOutbound({ targets: { openfga: { url: permissionsUrl }, permissions: { url: permissionsUrl }, edgeAuth: { url: permissionsUrl } }, report: () => undefined });
  const logger = createChassisLogger({ service: "people", write: () => undefined });
  const authz = openAuthz({ outbound, settings: { url: permissionsUrl, storeId: "store", modelId: "model" }, key: "key", clientSecret: "secret", logger });
  db = openDb({ service: "people", settings, password: pg.password, authz });
}, 180_000);
afterAll(async () => {
  await db?.destroy();
  await outbound?.close();
  await pg?.stop();
  await jwks?.close();
  await new Promise((resolve) => permissions.close(resolve));
}, 60_000);
beforeEach(async () => {
  await pg.admin("truncate organisations, chassis_outbox, chassis_idempotency", "people");
  await recordOrganisations(db, [TENANT_A, TENANT_B]);
  await pg.admin(`update organisations set admins = '{${ALICE}}' where id = '${TENANT_A}'`, "people");
  openfga = await startFakeOpenFga(FGA);
  openfga.allow(`user:${ALICE}`, "can_manage_people", `tenant:${TENANT_A}`);
  keycloak = await startFakeKeycloak();
  keycloak.members.get(TENANT_A)!.push({ id: DAVE, username: "dave", enabled: true, email: "dave@example.test" });
  app = await buildApp(keycloak.url, jwks.url, [], openfga.url, db, permissionsUrl);
});
afterEach(async () => {
  await app?.close();
  await openfga?.stop();
  await keycloak?.close();
});

it("jit-two-step-promoted: a session from before the promotion changes nothing, and the same request works under the same key after two steps", { timeout: 30_000 }, async () => {
  const old = { as: DAVE, scope: PASSWORD_ALONE };
  expect(await call("GET", MEMBERS, old)).toMatchObject({ status: 403, body: { code: "forbidden" } });
  expect((await call("POST", `${MEMBERS}/${DAVE}/make-admin`, { as: ALICE, scope: TWO_STEPS })).status).toBe(200);
  expect(await call("GET", "/v1/people/me", old)).toEqual({ status: 200, body: { admin: true } });

  const before = await row();
  const key = randomUUID();
  const calls = keycloak.calls.length;
  // Twice: a refused try must not leave the key taken.
  for (let i = 0; i < 2; i += 1) {
    expect(await call("POST", `${MEMBERS}/${ALICE}/deactivate`, { ...old, key })).toMatchObject({ status: 403, body: { code: "two-step-needed" } });
  }
  expect([await row(), await audits(), keycloak.calls.length, keycloak.signedOut]).toEqual([before, [[ALICE, "make-admin"]], calls, []]);

  expect(await call("POST", `${MEMBERS}/${ALICE}/deactivate`, { as: DAVE, scope: TWO_STEPS, key })).toEqual({ status: 200, body: { id: ALICE } });
  expect([await row(), await audits()]).toEqual([`{${DAVE}} {}`, [[ALICE, "make-admin"], [DAVE, "deactivate"]]]);
});

it("jit-two-step-word: only the whole word in the scope counts, wherever it stands", { timeout: 30_000 }, async () => {
  for (const scope of ["", "two-steps", "not-two-step", "two-step-needed", "openid two step", "openid,two-step", "acr:two-step"]) {
    expect(await call("GET", MEMBERS, { as: ALICE, scope }), scope).toMatchObject({ status: 403, body: { code: "two-step-needed" } });
  }
  expect(keycloak.calls).toEqual([]);
  for (const scope of ["two-step", "two-step openid", "openid two-step organization"]) {
    expect((await call("GET", MEMBERS, { as: ALICE, scope })).status, scope).toBe(200);
  }
});

it("jit-two-step-not-known-admin: a password-only session hears two-step-needed only once it is known to be this organisation's admin", { timeout: 30_000 }, async () => {
  const asked = [["GET", MEMBERS], ["GET", `${MEMBERS}/${DAVE}`], ["POST", `${MEMBERS}/${DAVE}/reset-password`]] as const;
  // An admin of A calling for B. Two steps make nobody an admin either.
  for (const [method, url] of asked) {
    for (const scope of [PASSWORD_ALONE, TWO_STEPS]) {
      expect(await call(method, url, { as: ALICE, scope, tenant: TENANT_B }), `${method} ${url} ${scope}`).toMatchObject({ status: 403, body: { code: "forbidden" } });
    }
  }
  const gone = await startFakeOpenFga(FGA);
  await gone.stop();
  const down = await buildApp(keycloak.url, jwks.url, [], gone.url, db, permissionsUrl);
  try {
    for (const [method, url] of asked) {
      const answer = await call(method, url, { as: ALICE, scope: PASSWORD_ALONE, on: down });
      expect(answer, `${method} ${url}`).toMatchObject({ status: 503, body: { retryable: true } });
    }
  } finally {
    await down.close();
  }
  expect(keycloak.mail).toEqual([]);
});
