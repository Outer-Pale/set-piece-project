import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createOutbound, type Outbound } from "@outer-pale/chassis-core";
import { migrate, type Db } from "@outer-pale/chassis-db";
import { readOutbox, startTestPostgres, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openAuthz } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { makeFirstAdmin } from "../src/first-admin.ts";
import { createKeycloak } from "../src/keycloak.ts";
import { recordOrganisations } from "../src/organisations.ts";
import { type FakeKeycloak, id, SECRET, startFakeKeycloak, TENANT_A, TENANT_B, TENANT_EMPTY } from "./fixtures/keycloak.ts";

const serviceDir = fileURLToPath(new URL("..", import.meta.url));

// Plan 3.2: the person the operator names is made the first admin once per organisation, whatever happens later.
describe("makeFirstAdmin", () => {
  let pg: TestPostgres;
  let db: Db<DB>;
  let outbound: Outbound;
  let keycloak: FakeKeycloak;
  let permissions: Server;
  const lines: string[] = [];
  const logger = createChassisLogger({ service: "people", write: (line) => void lines.push(line) });
  const run = (username: string, tenants = [TENANT_A]) => makeFirstAdmin({ db, keycloak: createKeycloak({ outbound, secret: SECRET }), logger }, tenants, username);
  const row = (tenant = TENANT_A) => pg.admin(`select version || ' ' || first_admin_made || ' ' || admins::text from organisations where id = '${tenant}'`, "people");
  /** What was sent since the organisations were made. */
  const sent = async () => (await readOutbox(pg, "people")).filter((r) => r.type !== "people.organisation.created.v1");
  const missing = () => lines.filter((l) => l.includes("people.first_admin_missing")).length;

  beforeAll(async () => {
    // Stands in for edge-auth and permissions: every grant is taken.
    permissions = createServer((req, res) => {
      req.resume();
      if (req.url !== "/v1/service-tokens") return void res.writeHead(204).end();
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ access_token: "stub", expires_in: 60 }));
    });
    await new Promise<void>((resolve) => permissions.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(permissions.address() as AddressInfo).port}`;
    keycloak = await startFakeKeycloak();
    pg = await startTestPostgres({ services: ["people"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "people", settings, password: pg.password, serviceDir });
    outbound = createOutbound({ targets: { keycloak: { url: keycloak.url }, openfga: { url }, permissions: { url }, edgeAuth: { url } }, report: () => undefined });
    const authz = openAuthz({ outbound, settings: { url, storeId: "store", modelId: "model" }, key: "key", clientSecret: "secret", logger });
    db = openDb({ service: "people", settings, password: pg.password, authz });
  }, 180_000);
  afterAll(async () => {
    await db?.destroy();
    await outbound?.close();
    await pg?.stop();
    await keycloak?.close();
    await new Promise((resolve) => permissions.close(resolve));
  }, 60_000);
  beforeEach(async () => {
    lines.length = 0;
    keycloak.override = undefined;
    await pg.admin("truncate organisations, chassis_outbox", "people");
    await recordOrganisations(db, [TENANT_A, TENANT_B, TENANT_EMPTY]);
  });

  it("grants admin to the named person, with one event, and never again, not even to another name", async () => {
    await run(" Alice ");
    expect(await row()).toBe(`2 true {${id(1)}}`);
    const once = await sent();
    expect(once.map((r) => ({ type: r.type, tenant: r.ce_tenantid, by: r.ce_authid, payload: r.payload }))).toEqual(
      expect.arrayContaining([
        { type: "people.organisation.changed.v1", tenant: TENANT_A, by: "svc:people", payload: { id: TENANT_A, version: 2 } },
        {
          type: "permissions.grant.v1",
          tenant: TENANT_A,
          by: "svc:people",
          payload: { object: `tenant:${TENANT_A}`, relation: "admin", user: `user:${id(1)}`, version: 2, actor: { type: "service_account", id: "svc:people" } },
        },
      ]),
    );
    expect(once).toHaveLength(2);

    await run("alice");
    await run("carol");
    expect(await row()).toBe(`2 true {${id(1)}}`);
    expect(await sent()).toHaveLength(2);
  });

  it("does nothing while nobody active has the name, says so, and works once somebody has", async () => {
    // Unknown, turned off, in another organisation, someone's email, and someone's first name.
    for (const name of ["nobody", "left", "zed", "alice@example.test", "example"]) await run(name);
    expect(missing()).toBe(5);
    expect(await row()).toBe("1 false {}");
    expect(await sent()).toEqual([]);

    const members = keycloak.members.get(TENANT_A) ?? [];
    keycloak.members.set(TENANT_A, [...members, { id: id(5), username: "nobody", enabled: true }]);
    await run("nobody");
    keycloak.members.set(TENANT_A, members);
    expect(await row()).toBe(`2 true {${id(5)}}`);
  });

  it("with no name set, asks Keycloak nothing", async () => {
    keycloak.calls.length = 0;
    await run("");
    expect(keycloak.calls).toEqual([]);
    expect(await row()).toBe("1 false {}");
  });

  it("an organisation without the person does not stop another, and an empty one is no fault", async () => {
    await run("zed", [TENANT_EMPTY, TENANT_A, TENANT_B]);
    expect([await row(TENANT_EMPTY), await row(TENANT_A), await row(TENANT_B)]).toEqual(["1 false {}", "1 false {}", `2 true {${id(9)}}`]);
  });

  it("fails when Keycloak gives no sound answer, so the caller tries again", async () => {
    keycloak.override = (res) => void res.writeHead(500).end();
    await expect(run("alice")).rejects.toThrow(/organization: HTTP 500/);
    expect(await row()).toBe("1 false {}");
  });

  it("two containers at once make one grant", async () => {
    const results = await Promise.allSettled([run("alice"), run("alice")]);
    expect(results.some((r) => r.status === "fulfilled")).toBe(true);
    expect(await row()).toBe(`2 true {${id(1)}}`);
    expect(await sent()).toHaveLength(2);
    await run("alice");
    expect(await sent()).toHaveLength(2);
  });
});
