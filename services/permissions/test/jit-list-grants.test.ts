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

interface Item {
  relation: string;
  user: string;
}
interface Page {
  items: Item[];
  nextPageToken?: string;
}

// Plan 2.6: GET /v1/grants?object=<type>:<id> lists who holds an item, from this service's own records, by cursor
// (ADR 0023), for the service that owns the item's type and no other.
describe("jit list grants", () => {
  let jwks: TestJwks;
  let pg: TestPostgres;
  let fake: FakeOpenFga;
  let outbound: Outbound;
  let db: Db<DB>;
  let app: Awaited<ReturnType<typeof http>>;

  const service = async (name: string) => ({
    "x-chassis-internal-token": await mintInternalToken({ aud: "permissions", tenant: TENANT, sub: `svc:${name}`, client_id: `svc:${name}` }, { jwks }),
  });
  const list = async (name: string, query: Record<string, string>) =>
    app.inject({ method: "GET", url: "/v1/grants", headers: await service(name), query });
  const page = async (query: Record<string, string>): Promise<Page> => {
    const res = await list("sample", query);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Page>();
  };
  const grant = async (object: string, relation: string, user: string, version: number, name = "sample") => {
    const res = await app.inject({ method: "POST", url: "/v1/grants", headers: await service(name), payload: { object, relation, user, version } });
    expect(res.statusCode, res.body).toBe(204);
  };
  const revoke = async (object: string, relation: string, user: string, version: number) => {
    const payload = { object, relation, user, version, key: "a".repeat(64) };
    const res = await app.inject({ method: "POST", url: "/v1/revokes", headers: await service("sample"), payload });
    expect(res.statusCode, res.body).toBe(204);
  };

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["permissions"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "permissions", settings, password: pg.password, serviceDir });
    fake = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: KEY });
    outbound = createOutbound({ targets: { openfga: { url: fake.url } }, report: () => undefined });
    db = openDb({ service: "permissions", settings, password: pg.password });
    // The second service's name and type both start with the first's, so a prefix match would let one read the other's.
    usePlatformIndex({ ownedTypes: { sample: ["sample_example"], "sample-sink": ["sample_example_item"] } });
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

  it("jit-owner-exact: names that only look like the owner's get 403, even with a page token the owner was given", async () => {
    const mine = "sample_example:owner-exact";
    const theirs = "sample_example_item:owner-exact";
    await grant(mine, "owner", "user:alice", 1);
    await grant(mine, "viewer", "user:bob", 1);
    await grant(theirs, "owner", "user:carol", 1, "sample-sink");
    const { nextPageToken } = await page({ object: mine, pageSize: "1" });
    expect(nextPageToken).toBeTypeOf("string");

    const refused: [string, Record<string, string>][] = [
      ["sample-sink", { object: mine }],
      ["sample-sink", { object: mine, pageToken: nextPageToken! }],
      ["sample", { object: theirs }],
      ["sample", { object: theirs, pageToken: nextPageToken! }],
      ["constructor", { object: mine }],
      ["sample", { object: "Sample_example:owner-exact" }],
    ];
    for (const [caller, query] of refused) {
      const res = await list(caller, query);
      expect(res.statusCode, `${caller} ${JSON.stringify(query)}`).toBe(403);
      expect(res.json()).toMatchObject({ code: "forbidden" });
      expect(res.body).not.toMatch(/alice|bob|carol/);
    }
  });

  it("jit-repeated-object: two objects in one request get 400, whichever comes first", async () => {
    const mine = "sample_example:repeated";
    const theirs = "sample_example_item:repeated";
    await grant(mine, "owner", "user:alice", 1);
    await grant(theirs, "owner", "user:carol", 1, "sample-sink");
    for (const [first, second] of [[mine, theirs], [theirs, mine]] as const) {
      const url = `/v1/grants?object=${encodeURIComponent(first)}&object=${encodeURIComponent(second)}`;
      const res = await app.inject({ method: "GET", url, headers: await service("sample") });
      expect(res.statusCode, res.body).toBe(400);
      expect(res.body).not.toMatch(/alice|carol/);
    }
  });

  it("jit-in-force: re-grants, late grants and ties list what is in force now, without asking OpenFGA", async () => {
    const object = "sample_example:in-force";
    // Granted, revoked, granted again: held.
    await grant(object, "viewer", "user:again", 1);
    await revoke(object, "viewer", "user:again", 2);
    await grant(object, "viewer", "user:again", 3);
    // The revoke arrived first and the older grant after it: not held.
    await revoke(object, "viewer", "user:late", 5);
    await grant(object, "viewer", "user:late", 4);
    // At the same version a grant replaces a revoke (ADR 0022, note of 12 December 2026): held.
    await revoke(object, "viewer", "user:tie", 2);
    await grant(object, "viewer", "user:tie", 2);
    // One person with two relations keeps the other when one is revoked.
    await grant(object, "owner", "user:both", 1);
    await grant(object, "viewer", "user:both", 1);
    await revoke(object, "viewer", "user:both", 2);

    const asked = fake.requests().length;
    const { items } = await page({ object });
    expect(items.map((i) => `${i.relation} ${i.user}`).sort()).toEqual(["owner user:both", "viewer user:again", "viewer user:tie"]);
    expect(fake.requests().length).toBe(asked);
  });

  it("jit-revoke-between-pages: revoking the grant a page ended on neither skips nor repeats the rest", async () => {
    const object = "sample_example:between-pages";
    const users = ["user:a", "user:b", "user:c", "user:d", "user:e", "user:f"];
    for (const user of users) await grant(object, "viewer", user, 1);
    // A revoked grant must not take a place on a page, so the first page is still full.
    await revoke(object, "viewer", "user:b", 2);
    const first = await page({ object, pageSize: "2" });
    expect(first.items.map((i) => i.user)).toEqual(["user:a", "user:c"]);
    await revoke(object, "viewer", "user:c", 2);
    const second = await page({ object, pageSize: "2", pageToken: first.nextPageToken! });
    expect(second.items.map((i) => i.user)).toEqual(["user:d", "user:e"]);
    // The last holder is revoked while a token is out: the list ends with an empty page, not an error.
    await revoke(object, "viewer", "user:f", 2);
    expect(await page({ object, pageSize: "2", pageToken: second.nextPageToken! })).toEqual({ items: [] });
  });

  it("jit-many-holders: with no pageSize a long list comes 100 at a time, and following the tokens gives all of it", async () => {
    const object = "sample_example:many";
    await pg.admin(
      `insert into relationship_version (tenant_id, object, relation, subject, version, op)
       select '${TENANT}', '${object}', case when n % 2 = 0 then 'viewer' else 'editor' end, 'user:' || n, 1, 'grant' from generate_series(1, 501) n`,
      "permissions",
    );
    const seen: string[] = [];
    const sizes: number[] = [];
    let pageToken: string | undefined;
    do {
      const got = await page({ object, ...(pageToken === undefined ? {} : { pageToken }) });
      seen.push(...got.items.map((i) => i.user));
      sizes.push(got.items.length);
      pageToken = got.nextPageToken;
    } while (pageToken !== undefined && sizes.length < 20);
    // 100 is the default in contracts/permissions/openapi.yaml.
    expect(sizes).toEqual([100, 100, 100, 100, 100, 1]);
    expect(new Set(seen).size).toBe(501);
    // The largest page allowed still says that one more follows.
    const largest = await page({ object, pageSize: "500" });
    expect(largest.items).toHaveLength(500);
    expect((await page({ object, pageSize: "500", pageToken: largest.nextPageToken! })).items).toHaveLength(1);
  });

  it("jit-grantable-is-listable: an odd object id and the longest user names the grant body takes can be listed and paged", async () => {
    const object = "sample_example:a+b&c=d%2F/é?:'x";
    // 512 characters, the grant body's limit, three bytes each: the page token has to carry one of these.
    const long = (last: string) => `user:${"漢".repeat(506)}${last}`;
    const users = [long("1"), long("2"), long("3")];
    for (const user of users) await grant(object, "viewer", user, 1);
    const seen: string[] = [];
    let pageToken: string | undefined;
    let pages = 0;
    do {
      const got = await page({ object, pageSize: "1", ...(pageToken === undefined ? {} : { pageToken }) });
      seen.push(...got.items.map((i) => i.user));
      pageToken = got.nextPageToken;
      pages += 1;
    } while (pageToken !== undefined && pages < 10);
    expect(seen.sort()).toEqual(users);
  });
});
