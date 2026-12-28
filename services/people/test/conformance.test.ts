import { fileURLToPath } from "node:url";
import { migrate, type Db } from "@outer-pale/chassis-db";
import type { EventsTrx } from "@outer-pale/chassis-events";
import { conformance, startFakeOpenFga, type ConformanceConnection, type EventProbeContext } from "@outer-pale/chassis-testing";
import type { DB } from "../src/db-types.ts";
import { openDb, organisations } from "../src/db.ts";
import { organisationCreated } from "../src/events/organisation.ts";
import { routes } from "../src/routes/index.ts";
import { buildApp, FGA } from "./fixtures/app.ts";
import { id, startFakeKeycloak } from "./fixtures/keycloak.ts";

const serviceDir = fileURLToPath(new URL("..", import.meta.url));
const chassisMigrationsDir = fileURLToPath(new URL("../node_modules/@outer-pale/chassis-db/migrations", import.meta.url));
const settings = (c: ConformanceConnection) => ({ host: c.host, port: c.port, poolMax: 2, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 });
let db: Db<DB>;
/** A transaction as the caller the suite names, with a new organisation row in it. */
const probe = (ctx: EventProbeContext, then: (trx: EventsTrx<DB>, created: Awaited<ReturnType<EventsTrx<DB>["create"]>>, id: string) => Promise<void>) =>
  db.tx({ caller: ctx.caller }, async (plain) => {
    const trx = plain as EventsTrx<DB>;
    const id = ctx.caller.tenant;
    await then(trx, await trx.create(organisations, { id }), id);
  });

const sample = { sub: "svc:sample", client_id: "svc:sample" };

conformance(
  {
    name: "people",
    routes,
    build: async (jwks, conn) => {
      if (conn === undefined) throw new Error("the conformance suite gave no database connection");
      db = openDb({ service: "people", settings: settings(conn), password: conn.password });
      const keycloak = await startFakeKeycloak();
      // The suite's own test tenant is an organisation too, so a valid token gets an answer.
      keycloak.members.get = () => [{ id: id(1), username: "alice", enabled: true }];
      keycloak.members.has = () => true;
      const openfga = await startFakeOpenFga(FGA);
      const app = await buildApp(keycloak.url, jwks.url, [], openfga.url, db);
      app.addHook("onClose", async () => {
        await keycloak.close();
        await openfga.stop();
        await db.destroy();
      });
      return app as never;
    },
  },
  {
    routes: [
      { method: "GET", url: "/v1/people" },
      { method: "GET", url: "/v1/people/me" },
      { method: "GET", url: `/v1/people/${id(1)}/active`, claims: sample },
    ],
    database: {
      migrationsDir: `${serviceDir}migrations`,
      chassisMigrationsDir,
      migrate: (owner) => migrate({ service: "people", settings: settings(owner), password: owner.password, serviceDir }),
    },
    events: {
      probes: {
        create: (ctx) => probe(ctx, (trx, created, id) => trx.publish(created, organisationCreated.type, { id, version: created.version })),
        writeUndeclared: (ctx) => probe(ctx, (trx, created, id) => trx.publish(created, "people.organisation.undeclared.v1", { id })),
        changeWithoutEvent: (ctx) => probe(ctx, async () => undefined),
      },
    },
  },
);
