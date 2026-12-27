import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle, createOutbound, type Outbound } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import { conformance, startFakeOpenFga, TEST_ISSUER, type ConformanceConnection, type FakeOpenFga } from "@outer-pale/chassis-testing";
import { useApply } from "../src/apply.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { usePlatformIndex } from "../src/ownership.ts";
import { usePageTokenKey } from "../src/routes/list-grants.ts";
import { routes } from "../src/routes/index.ts";
import { readStored } from "../src/store.ts";

const serviceDir = fileURLToPath(new URL("..", import.meta.url));
const chassisMigrationsDir = fileURLToPath(new URL("../node_modules/@outer-pale/chassis-db/migrations", import.meta.url));
const settings = (c: ConformanceConnection) => ({ host: c.host, port: c.port, poolMax: 2, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 });
const KEY = "test-openfga-key";

// Skeleton review M5 (ADR 0026: one suite, run by every service against itself). permissions' routes take service tokens
// only (D-18), so each route's tokens carry sample's service caller, and sample owns the type they name. It has no
// read route with an ETag, so the aggregate checks do not apply; its two tenant-owned tables get the tenancy checks.
const sample = { sub: "svc:sample", client_id: "svc:sample" };
const body = { object: "sample_example:0c0c0c0c-0000-4000-8000-000000000001", relation: "owner", user: "user:conformance" };

conformance(
  {
    name: "permissions",
    routes,
    build: async (jwks, conn) => {
      if (conn === undefined) throw new Error("the conformance suite gave no database connection");
      const fake: FakeOpenFga = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: KEY });
      const outbound: Outbound = createOutbound({ targets: { openfga: { url: fake.url } }, report: () => undefined });
      const db: Db<DB> = openDb({ service: "permissions", settings: settings(conn), password: conn.password });
      usePlatformIndex({ ownedTypes: { sample: ["sample_example"] } });
      usePageTokenKey(conn.password);
      useApply({
        readStored: (ctx, key) => readStored(db, ctx, key),
        openfga: { outbound, settings: { url: fake.url, storeId: "store-test", modelId: "model-test" }, key: KEY },
      });
      const app = await http({
        routes,
        logger: createChassisLogger({ service: "permissions", write: () => undefined }),
        auth: { audience: "permissions", issuer: TEST_ISSUER, jwksUrl: jwks.url },
        lifecycle: createLifecycle(),
        db: createIdempotencyStore(db),
      });
      return {
        inject: (options) => app.inject(options as never) as never,
        close: async () => {
          await app.close();
          await db.destroy();
          await outbound.close();
          await fake.stop();
        },
      };
    },
  },
  {
    routes: [
      { method: "GET", url: `/v1/grants?object=${body.object}`, claims: sample },
      { method: "POST", url: "/v1/grants", payload: { ...body, version: 1 }, claims: sample },
      { method: "POST", url: "/v1/revokes", payload: { ...body, version: 2, key: "c".repeat(64) }, claims: sample },
    ],
    database: {
      migrationsDir: `${serviceDir}migrations`,
      chassisMigrationsDir,
      // The suite calls this once, as the service's owner role, on its own Postgres.
      migrate: (owner) => migrate({ service: "permissions", settings: settings(owner), password: owner.password, serviceDir }),
    },
  },
);
