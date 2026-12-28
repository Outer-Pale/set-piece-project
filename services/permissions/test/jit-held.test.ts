import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle, createOutbound, type Outbound } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import {
  mintInternalToken,
  startFakeOpenFga,
  startTestJwks,
  startTestPostgres,
  TEST_ISSUER,
  type FakeOpenFga,
  type TestJwks,
  type TestPostgres,
} from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { useApply } from "../src/apply.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { usePlatformIndex } from "../src/ownership.ts";
import { usePageTokenKey } from "../src/routes/list-grants.ts";
import { routes } from "../src/routes/index.ts";
import { readStored } from "../src/store.ts";

const TENANT = "44444444-4444-4444-8444-444444444444";
const KEY = "test-openfga-key";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

interface Page {
  items: { object: string }[];
  nextPageToken?: string;
}

// Plan 3.11: GET /v1/grants/held lists what a person owns while that is being taken away from them.
describe("jit held", () => {
  let jwks: TestJwks;
  let pg: TestPostgres;
  let fake: FakeOpenFga;
  let outbound: Outbound;
  let db: Db<DB>;
  let app: Awaited<ReturnType<typeof http>>;

  const sample = async () => ({
    "x-chassis-internal-token": await mintInternalToken({ aud: "permissions", tenant: TENANT, sub: "svc:sample", client_id: "svc:sample" }, { jwks }),
  });
  const held = async (user: string, query: Record<string, string> = {}): Promise<Page> => {
    const res = await app.inject({ method: "GET", url: "/v1/grants/held", headers: await sample(), query: { user, relation: "owner", type: "sample_example", ...query } });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Page>();
  };
  const grant = async (object: string, user: string, version: number) => {
    const res = await app.inject({ method: "POST", url: "/v1/grants", headers: await sample(), payload: { object, relation: "owner", user, version } });
    expect(res.statusCode, res.body).toBe(204);
  };
  const revoke = async (object: string, user: string, version: number) =>
    app.inject({ method: "POST", url: "/v1/revokes", headers: await sample(), payload: { object, relation: "owner", user, version, key: "a".repeat(64) } });
  /** `count` objects `user` owns, in the order they are listed. */
  const owned = async (user: string, count: number) => {
    const objects = Array.from({ length: count }, () => `sample_example:${randomUUID()}`).sort();
    for (const object of objects) await grant(object, user, 1);
    return objects;
  };

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["permissions"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "permissions", settings, password: pg.password, serviceDir });
    fake = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: KEY });
    outbound = createOutbound({ targets: { openfga: { url: fake.url } }, report: () => undefined });
    db = openDb({ service: "permissions", settings, password: pg.password });
    usePlatformIndex({ ownedTypes: { sample: ["sample_example"] } });
    usePageTokenKey(pg.password);
    useApply({
      readStored: (ctx, key) => readStored(db, ctx, key),
      openfga: { outbound, settings: { url: fake.url, storeId: "store-test", modelId: "model-test" }, key: KEY },
    });
    app = await http({
      routes,
      logger: createChassisLogger({ service: "permissions", write: () => undefined }),
      auth: { audience: "permissions", issuer: TEST_ISSUER, jwksUrl: jwks.url },
      lifecycle: createLifecycle(),
      db: createIdempotencyStore(db),
    });
  }, 180_000);
  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await outbound?.close();
    await fake?.stop();
    await jwks?.close();
    await pg?.stop();
  }, 60_000);

  it("jit-held-revoke-pending: an item whose revoke OpenFGA has not applied stays on the owner's list until it has", async () => {
    const user = `user:${randomUUID()}`;
    const [object] = (await owned(user, 1)) as [string];
    fake.failNext(10, "503");
    try {
      expect((await revoke(object, user, 2)).statusCode).toBe(503);
    } finally {
      fake.failNext(0, "503");
    }
    expect(await held(user)).toEqual({ items: [{ object }] });
    expect((await revoke(object, user, 2)).statusCode).toBe(204);
    expect(await held(user)).toEqual({ items: [] });
  });

  it("jit-held-moved-between-pages: moving the first page's items away before the next page is read skips none of the rest", async () => {
    const user = `user:${randomUUID()}`;
    const colleague = `user:${randomUUID()}`;
    const objects = await owned(user, 5);
    const first = await held(user, { pageSize: "2" });
    expect(first.items.map((i) => i.object)).toEqual(objects.slice(0, 2));
    for (const { object } of first.items) {
      expect((await revoke(object, user, 2)).statusCode).toBe(204);
      await grant(object, colleague, 2);
    }
    const second = await held(user, { pageSize: "2", pageToken: first.nextPageToken! });
    const third = await held(user, { pageSize: "2", pageToken: second.nextPageToken! });
    expect([...second.items, ...third.items].map((i) => i.object)).toEqual(objects.slice(2));
    expect(third).not.toHaveProperty("nextPageToken");
    expect((await held(colleague)).items.map((i) => i.object)).toEqual(objects.slice(0, 2));
  });
});
