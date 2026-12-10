import { fileURLToPath } from "node:url";
import { migrate, type Db } from "@outer-pale/chassis-db";
import { readOutbox, startTestPostgres, type TestPostgres } from "@outer-pale/chassis-testing";
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { storeRelationship, versionUpsert } from "../src/store.ts";

const serviceDir = fileURLToPath(new URL("..", import.meta.url));
const CTX = { caller: { tenant: "66666666-6666-4666-8666-666666666666", sub: "svc:sample", client_id: "svc:sample" } };

// D-21, design-checkpoint 4.5b step 2: the version store keeps the newest version of each relationship, and an older or
// equal one changes nothing and publishes nothing.
describe("store (compiled query)", () => {
  it("store-upsert-guard-sql: the upsert only overwrites an older version", () => {
    const compiler = new Kysely<DB>({
      dialect: {
        createAdapter: () => new PostgresAdapter(),
        createDriver: () => new DummyDriver(),
        createIntrospector: (k) => new PostgresIntrospector(k),
        createQueryCompiler: () => new PostgresQueryCompiler(),
      },
    });
    const { sql } = versionUpsert(compiler, { object: "sample_example:1", relation: "owner", subject: "user:a", version: 2, op: "grant" }).compile();
    const plain = sql.replaceAll('"', "");
    expect(plain).toContain("on conflict (tenant_id, object, relation, subject) do update set version = excluded.version, op = excluded.op");
    expect(plain).toContain("where relationship_version.version < excluded.version");
    expect(plain).toContain("current_setting('chassis.tenant_id')");
    expect(plain).toMatch(/returning version$/);
  });
});

describe("store", () => {
  let pg: TestPostgres;
  let db: Db<DB>;
  let n = 0;
  const object = () => `sample_example:0c0c0c0c-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const stored = async (obj: string) => pg.admin(`select version || ':' || op from relationship_version where object = '${obj}'`, "permissions");
  const aggregateVersion = async (obj: string) => pg.admin(`select version from relationships where object = '${obj}'`, "permissions");
  const events = async (obj: string) => (await readOutbox(pg, "permissions")).filter((r) => (r.payload as { object?: string }).object === obj);

  beforeAll(async () => {
    pg = await startTestPostgres({ services: ["permissions"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "permissions", settings, password: pg.password, serviceDir });
    db = openDb({ service: "permissions", settings, password: pg.password });
  }, 180_000);
  afterAll(async () => {
    await db?.destroy();
    await pg?.stop();
  }, 60_000);

  it("store-older-version-noop: a grant at version 2 after a revoke stored at 3 changes nothing and publishes nothing", async () => {
    const obj = object();
    const key = { object: obj, relation: "viewer", subject: "user:carol" };
    expect(await storeRelationship(db, CTX, { ...key, version: 1, op: "grant" })).toEqual({ changed: true });
    expect(await storeRelationship(db, CTX, { ...key, version: 3, op: "revoke" })).toEqual({ changed: true });
    const before = await events(obj);
    const aggregate = await aggregateVersion(obj);
    expect(await storeRelationship(db, CTX, { ...key, version: 2, op: "grant" })).toEqual({ changed: false });
    // An equal version is not newer either.
    expect(await storeRelationship(db, CTX, { ...key, version: 3, op: "grant" })).toEqual({ changed: false });
    expect(await stored(obj)).toBe("3:revoke");
    expect(await aggregateVersion(obj)).toBe(aggregate);
    expect(await events(obj)).toHaveLength(before.length);
  });

  it("store-newer-version-applies: a revoke at 4 after a grant at 3 stores op revoke and publishes revoked", async () => {
    const obj = object();
    const key = { object: obj, relation: "owner", subject: "user:dave" };
    await storeRelationship(db, CTX, { ...key, version: 3, op: "grant" });
    expect(await storeRelationship(db, CTX, { ...key, version: 4, op: "revoke" })).toEqual({ changed: true });
    expect(await stored(obj)).toBe("4:revoke");
    expect(await aggregateVersion(obj)).toBe("2");
    const published = await events(obj);
    expect(published.map((r) => [r.type, r.ce_aggregateversion, (r.payload as { version: number }).version])).toEqual([
      ["permissions.relationship.granted.v1", 1, 3],
      ["permissions.relationship.revoked.v1", 2, 4],
    ]);
  });
});
