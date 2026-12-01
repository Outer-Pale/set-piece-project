import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle, createOutbound, type Outbound } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import {
  mintInternalToken,
  readOutbox,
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
import { routes } from "../src/routes/index.ts";
import { readStored, relationshipId } from "../src/store.ts";

const TENANT = "44444444-4444-4444-8444-444444444444";
const KEY = "test-openfga-key";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

// D-18, D-20, D-21, D-23: POST /v1/grants and /v1/revokes take service tokens only, refuse a type the caller does not own,
// store the version in one transaction with one event, and apply the stored op to OpenFGA (a fake here) after commit.
describe("routes", () => {
  let jwks: TestJwks;
  let pg: TestPostgres;
  let fake: FakeOpenFga;
  let outbound: Outbound;
  let db: Db<DB>;
  let app: Awaited<ReturnType<typeof http>>;
  let n = 0;

  /** A fresh sample_example object per test, so the tests do not share relationships. */
  const object = () => `sample_example:0b0b0b0b-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const service = async (name: string) => ({
    "x-chassis-internal-token": await mintInternalToken({ aud: "permissions", tenant: TENANT, sub: `svc:${name}`, client_id: `svc:${name}` }, { jwks }),
  });
  const post = async (path: string, headers: Record<string, string>, payload: Record<string, unknown>) =>
    app.inject({ method: "POST", url: path, headers, payload });
  const versions = async (obj: string) =>
    pg.admin(`select version || ':' || op from relationship_version where object = '${obj}' order by relation, subject`, "permissions");
  const aggregates = async (obj: string) => pg.admin(`select count(*) from relationships where object = '${obj}'`, "permissions");
  const events = async (obj: string) => (await readOutbox(pg, "permissions")).filter((r) => (r.payload as { object?: string }).object === obj);
  const tuples = (obj: string) =>
    fake
      .requests()
      .filter((r) => r.path.endsWith("/write"))
      .filter((r) => JSON.stringify(r.body).includes(obj));

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["permissions"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "permissions", settings, password: pg.password, serviceDir });
    fake = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: KEY });
    outbound = createOutbound({ targets: { openfga: { url: fake.url } }, report: () => undefined });
    db = openDb({ service: "permissions", settings, password: pg.password });
    usePlatformIndex({ ownedTypes: { sample: ["sample_example"], "sample-sink": ["sample_sink_item"] } });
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

  it("routes: sample's grant is stored, published and applied", async () => {
    const obj = object();
    const res = await post("/v1/grants", await service("sample"), { object: obj, relation: "owner", user: "user:alice", version: 1 });
    expect(res.statusCode).toBe(204);
    expect(await versions(obj)).toBe("1:grant");
    expect(await aggregates(obj)).toBe("1");
    const published = await events(obj);
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({
      type: "permissions.relationship.granted.v1",
      aggregateid: relationshipId({ object: obj, relation: "owner", subject: "user:alice" }),
      ce_aggregateversion: 1,
      payload: { object: obj, relation: "owner", subject: "user:alice", version: 1 },
    });
    const applied = tuples(obj);
    expect(applied).toHaveLength(1);
    expect(applied[0]?.body).toMatchObject({ writes: { tuple_keys: [{ user: "user:alice", relation: "owner", object: obj }] } });
  });
});
