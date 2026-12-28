import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import type { GrantTrxExtras } from "@outer-pale/chassis-authz";
import { createChassisLogger, createOutbound, type Outbound } from "@outer-pale/chassis-core";
import { migrate, SYSTEM_CONTEXT, type Db } from "@outer-pale/chassis-db";
import type { EventsTrx } from "@outer-pale/chassis-events";
import { readOutbox, startTestPostgres, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { openAuthz } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb, organisations } from "../src/db.ts";
import { organisationCreated } from "../src/events/organisation.ts";

const TENANT = "44444444-4444-4444-8444-444444444444";
const PERSON = "user:11111111-1111-4111-8111-111111111111";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

let pg: TestPostgres;
let outbound: Outbound;
let db: Db<DB>;
let server: Server;
const calls: { path: string; body: Record<string, unknown> }[] = [];

beforeAll(async () => {
  // Stands in for edge-auth and permissions, and keeps what each is asked.
  server = createServer((req, res) => {
    let text = "";
    req.on("data", (chunk) => (text += String(chunk)));
    req.on("end", () => {
      calls.push({ path: req.url ?? "", body: text === "" ? {} : (JSON.parse(text) as Record<string, unknown>) });
      if (req.url !== "/v1/service-tokens") return res.writeHead(204).end();
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ access_token: "stub", expires_in: 60 }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  pg = await startTestPostgres({ services: ["people"] });
  const settings = { host: pg.host, port: pg.port, poolMax: 2, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
  await migrate({ service: "people", settings, password: pg.password, serviceDir });
  outbound = createOutbound({ targets: { openfga: { url }, permissions: { url }, edgeAuth: { url } }, report: () => undefined });
  const authz = openAuthz({
    outbound,
    settings: { url, storeId: "store", modelId: "model" },
    key: "key",
    clientSecret: "secret",
    logger: createChassisLogger({ service: "people", write: () => undefined }),
  });
  db = openDb({ service: "people", settings, password: pg.password, authz });
}, 180_000);
afterAll(async () => {
  await db?.destroy();
  await outbound?.close();
  await pg?.stop();
  await new Promise((resolve) => server.close(resolve));
}, 60_000);

// Plan 3.1: a grant on the organisation's row is a grant on the organisation itself, sent both ways.
it("a grant on an organisation's row is sent for tenant:<id>, as a command and directly", async () => {
  await db.tx(Object.assign({ caller: { tenant: TENANT } }, { [SYSTEM_CONTEXT]: { service: "people" } }), async (plain) => {
    const trx = plain as EventsTrx<DB> & GrantTrxExtras;
    const created = await trx.create(organisations, { id: TENANT });
    await trx.publish(created, organisationCreated.type, { id: TENANT, version: created.version });
    await trx.grant(created, { relation: "admin", user: PERSON });
  });
  const grant = { object: `tenant:${TENANT}`, relation: "admin", user: PERSON, version: 1 };
  expect((await readOutbox(pg, "people")).filter((r) => r.kind === "command")).toMatchObject([
    { topic: "cmd.permissions", type: "permissions.grant.v1", ce_tenantid: TENANT, ce_authid: "svc:people", payload: grant },
  ]);
  await expect.poll(() => calls.filter((c) => c.path === "/v1/grants").map((c) => c.body)).toEqual([{ ...grant, actor: { type: "service_account", id: "svc:people" } }]);
});
