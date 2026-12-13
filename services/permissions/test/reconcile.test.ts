import { fileURLToPath } from "node:url";
import { createOutbound, type Outbound } from "@outer-pale/chassis-core";
import { migrate, type Db } from "@outer-pale/chassis-db";
import { startFakeOpenFga, startTestPostgres, type FakeOpenFga, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { reconcile } from "../src/reconcile.ts";
import { storeRelationship } from "../src/store.ts";

// Skeleton review M13, M15: the version store and OpenFGA can disagree after the waived AUTHZ-05 race or A-2, and
// nothing noticed. reconcile counts every row whose stored op OpenFGA does not reflect.
const serviceDir = fileURLToPath(new URL("..", import.meta.url));
const KEY = "test-openfga-key";
const T1 = "77777777-7777-4777-8777-777777777771";
const T2 = "77777777-7777-4777-8777-777777777772";
const ctx = (tenant: string) => ({ caller: { tenant, sub: "svc:sample", client_id: "svc:sample" } });
const obj = (n: number) => `sample_example:0d0d0d0d-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("reconcile", () => {
  let pg: TestPostgres;
  let db: Db<DB>;
  let fake: FakeOpenFga;
  let outbound: Outbound;

  beforeAll(async () => {
    pg = await startTestPostgres({ services: ["permissions"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "permissions", settings, password: pg.password, serviceDir });
    db = openDb({ service: "permissions", settings, password: pg.password });
    fake = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: KEY });
    outbound = createOutbound({ targets: { openfga: { url: fake.url } }, report: () => undefined });
  }, 180_000);
  afterAll(async () => {
    await outbound?.close();
    await fake?.stop();
    await db?.destroy();
    await pg?.stop();
  }, 60_000);

  it("reconcile-counts-both-directions: a missing grant and a revoke left in OpenFGA are reported, per tenant", async () => {
    const openfga = { outbound, settings: { url: fake.url, storeId: "store-test", modelId: "model-test" }, key: KEY };
    // Agrees: stored grant, tuple present. Stored revoke, tuple absent.
    await storeRelationship(db, ctx(T1), { object: obj(1), relation: "owner", subject: "user:a", version: 1, op: "grant" });
    fake.allow("user:a", "owner", obj(1));
    await storeRelationship(db, ctx(T1), { object: obj(2), relation: "viewer", subject: "user:b", version: 2, op: "revoke" });
    // Disagrees: a stored grant OpenFGA lacks (T1), and a stored revoke OpenFGA still holds (T2, the waived race).
    await storeRelationship(db, ctx(T1), { object: obj(3), relation: "owner", subject: "user:c", version: 1, op: "grant" });
    await storeRelationship(db, ctx(T2), { object: obj(4), relation: "viewer", subject: "user:d", version: 3, op: "revoke" });
    fake.allow("user:d", "viewer", obj(4));

    const result = await reconcile(db, openfga, [T1, T2]);
    expect(result.checked).toBe(4);
    expect(result.mismatches).toEqual([
      { tenant: T1, object: obj(3), relation: "owner", subject: "user:c", stored: "grant", inOpenFga: false },
      { tenant: T2, object: obj(4), relation: "viewer", subject: "user:d", stored: "revoke", inOpenFga: true },
    ]);
    // A tenant not asked for is not read.
    expect((await reconcile(db, openfga, [T2])).checked).toBe(1);
  });

  it("reconcile-openfga-down: OpenFGA unreachable throws instead of reporting everything as agreeing", async () => {
    const openfga = { outbound, settings: { url: fake.url, storeId: "store-test", modelId: "model-test" }, key: KEY };
    fake.failNext(1, "503");
    await expect(reconcile(db, openfga, [T1])).rejects.toMatchObject({ problem: { status: 503 } });
  });
});
