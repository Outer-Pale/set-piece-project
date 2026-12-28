import { randomUUID } from "node:crypto";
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
import { usePageTokenKey } from "../src/routes/list-grants.ts";
import { routes } from "../src/routes/index.ts";
import { readStored, relationshipId } from "../src/store.ts";

const TENANT = "44444444-4444-4444-8444-444444444444";
const PERSON = "55555555-5555-4555-8555-555555555555";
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
  const person = async () => ({
    "x-chassis-internal-token": await mintInternalToken({ aud: "permissions", tenant: TENANT, sub: PERSON, client_id: "setpiece-web" }, { jwks }),
  });
  const post = async (path: string, headers: Record<string, string>, payload: Record<string, unknown>) =>
    app.inject({ method: "POST", url: path, headers, payload });
  const list = async (headers: Record<string, string>, query: Record<string, string>) =>
    app.inject({ method: "GET", url: "/v1/grants", headers, query });
  const versions = async (obj: string) =>
    pg.admin(`select version || ':' || op from relationship_version where object = '${obj}' order by relation, subject`, "permissions");
  const aggregates = async (obj: string) => pg.admin(`select count(*) from relationships where object = '${obj}'`, "permissions");
  const events = async (obj: string) => (await readOutbox(pg, "permissions")).filter((r) => (r.payload as { object?: string }).object === obj);
  const tuples = (obj: string) =>
    fake
      .requests()
      .filter((r) => r.path.endsWith("/write"))
      .filter((r) => JSON.stringify(r.body).includes(obj));
  const claims = (v: unknown) => (typeof v === "string" ? (JSON.parse(v) as unknown) : v);

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["permissions"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "permissions", settings, password: pg.password, serviceDir });
    fake = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: KEY });
    outbound = createOutbound({ targets: { openfga: { url: fake.url } }, report: () => undefined });
    db = openDb({ service: "permissions", settings, password: pg.password });
    usePlatformIndex({ ownedTypes: { sample: ["sample_example"], "sample-sink": ["sample_sink_item"], people: ["tenant"] } });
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

  it("routes-foreign-type-403: svc:sample-sink granting on sample_example gets 403 and no row", async () => {
    const obj = object();
    const res = await post("/v1/grants", await service("sample-sink"), { object: obj, relation: "owner", user: "user:alice", version: 1 });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: "forbidden" });
    expect(await versions(obj)).toBe("");
    expect(await events(obj)).toHaveLength(0);
    expect(tuples(obj)).toHaveLength(0);
  });

  it("routes-tenant-link: an item is linked to the caller's own organisation, and to no other (403, nothing stored)", async () => {
    const own = object();
    const link = { relation: "tenant", version: 1 };
    expect((await post("/v1/grants", await service("sample"), { ...link, object: own, user: `tenant:${TENANT}` })).statusCode).toBe(204);
    expect(await versions(own)).toBe("1:grant");

    const foreign = object();
    const refused = await post("/v1/grants", await service("sample"), { ...link, object: foreign, user: `tenant:${PERSON}` });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ code: "forbidden" });
    const revoke = await post("/v1/revokes", await service("sample"), { ...link, object: foreign, user: `tenant:${PERSON}`, version: 2, key: "d".repeat(64) });
    expect(revoke.statusCode).toBe(403);
    expect(await versions(foreign)).toBe("");
    expect(await events(foreign)).toHaveLength(0);
    expect(tuples(foreign)).toHaveLength(0);
  });

  // Plan 3.1: people alone writes on the organisation, and only on the caller's own.
  it("routes-tenant-admin: people makes someone an admin of the caller's organisation; another organisation or service gets 403", async () => {
    const admin = async (name: string, tenant: string) =>
      (await post("/v1/grants", await service(name), { object: `tenant:${tenant}`, relation: "admin", user: "user:ada", version: 1 })).statusCode;
    expect(await admin("sample", TENANT)).toBe(403);
    expect(await admin("people", PERSON)).toBe(403);
    expect(await versions(`tenant:${TENANT}`)).toBe("");
    expect(await admin("people", TENANT)).toBe(204);
    expect(await versions(`tenant:${TENANT}`)).toBe("1:grant");
    expect(await versions(`tenant:${PERSON}`)).toBe("");
    expect(tuples("user:ada")).toHaveLength(1);
  });

  it("routes-wildcard-422: a grant to every user (user:*) gets 422 and nothing is stored, published or applied (skeleton review L20)", async () => {
    const obj = object();
    const before = fake.requests().length;
    const res = await post("/v1/grants", await service("sample"), { object: obj, relation: "viewer", user: "user:*", version: 1 });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: "relationship-invalid", retryable: false });
    expect(await versions(obj)).toBe("");
    expect(await events(obj)).toHaveLength(0);
    // Refused before OpenFGA is asked: a later model that allowed a wildcard must not make it one request away.
    expect(fake.requests().length).toBe(before);
  });

  it("routes-invalid-tuple-422: a grant OpenFGA refuses under the model gets 422 and nothing is stored, published or applied", async () => {
    const obj = object();
    fake.failNext(1, "invalid");
    const res = await post("/v1/grants", await service("sample"), { object: obj, relation: "can_read", user: "user:alice", version: 1 });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: "relationship-invalid", retryable: false });
    expect(await versions(obj)).toBe("");
    expect(await aggregates(obj)).toBe("0");
    expect(await events(obj)).toHaveLength(0);
    expect(tuples(obj)).toHaveLength(0);
  });

  it("routes-revoke-not-validated: a revoke makes no check first, since OpenFGA deletes a tuple the model no longer allows", async () => {
    const obj = object();
    const before = fake.requests().length;
    const res = await post("/v1/revokes", await service("sample"), { object: obj, relation: "viewer", user: "user:alice", version: 2, key: "c".repeat(64) });
    expect(res.statusCode).toBe(204);
    expect(fake.requests().slice(before).map((r) => r.path.split("/").pop())).toEqual(["write"]);
  });

  it("routes-person-token-403: a person's token on /v1/grants gets 403", async () => {
    const obj = object();
    const res = await post("/v1/grants", await person(), { object: obj, relation: "owner", user: "user:alice", version: 1 });
    expect(res.statusCode).toBe(403);
    expect(await versions(obj)).toBe("");
    const revoke = await post("/v1/revokes", await person(), { object: obj, relation: "owner", user: "user:alice", version: 2, key: "a".repeat(64) });
    expect(revoke.statusCode).toBe(403);
  });

  it("routes-revoke-repeat-identical: the same revoke twice gives one stored change and one event, both 204", async () => {
    const obj = object();
    expect((await post("/v1/grants", await service("sample"), { object: obj, relation: "viewer", user: "user:bob", version: 1 })).statusCode).toBe(204);
    const body = { object: obj, relation: "viewer", user: "user:bob", version: 2, key: "b".repeat(64) };
    const first = await post("/v1/revokes", await service("sample"), body);
    const second = await post("/v1/revokes", await service("sample"), body);
    expect([first.statusCode, second.statusCode]).toEqual([204, 204]);
    expect(await versions(obj)).toBe("2:revoke");
    const revoked = (await events(obj)).filter((r) => r.type === "permissions.relationship.revoked.v1");
    expect(revoked).toHaveLength(1);
    expect(revoked[0]?.ce_aggregateversion).toBe(2);
    // Both answers applied the stored op: two deletes, which OpenFGA ignores when the tuple is already gone.
    expect(tuples(obj).filter((r) => (r.body as { deletes?: unknown }).deletes !== undefined)).toHaveLength(2);
  });

  it("routes-on-behalf-of-actor: a grant with onBehalfOf P from svc:sample publishes an event with ce_authid P and ce_authclaims via sample", async () => {
    const obj = object();
    const res = await post("/v1/grants", await service("sample"), { object: obj, relation: "owner", user: `user:${PERSON}`, version: 1, onBehalfOf: PERSON });
    expect(res.statusCode).toBe(204);
    const published = await events(obj);
    expect(published).toHaveLength(1);
    expect(published[0]?.ce_authtype).toBe("app_user");
    expect(published[0]?.ce_authid).toBe(PERSON);
    expect(claims(published[0]?.ce_authclaims)).toEqual({ via: "sample" });
  });

  // Plan 2.6: GET /v1/grants lists who holds an item, for the service that owns its type only.
  it("list-grants: the owning service gets every grant in force on the object, a revoked one left out", async () => {
    const obj = object();
    const other = object();
    const sample = await service("sample");
    for (const [relation, user] of [["viewer", "user:carol"], ["viewer", "user:bob"], ["owner", "user:alice"]]) {
      expect((await post("/v1/grants", sample, { object: obj, relation, user, version: 1 })).statusCode).toBe(204);
    }
    expect((await post("/v1/grants", sample, { object: other, relation: "viewer", user: "user:dave", version: 1 })).statusCode).toBe(204);
    expect((await post("/v1/revokes", sample, { object: obj, relation: "viewer", user: "user:carol", version: 2, key: "d".repeat(64) })).statusCode).toBe(204);
    const res = await list(sample, { object: obj });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      items: [
        { relation: "owner", user: "user:alice" },
        { relation: "viewer", user: "user:bob" },
      ],
    });
  });

  it("list-grants-revoke-pending: someone whose revoke OpenFGA has not applied stays listed until the retried revoke goes through", async () => {
    const obj = object();
    const sample = await service("sample");
    expect((await post("/v1/grants", sample, { object: obj, relation: "viewer", user: "user:bob", version: 1 })).statusCode).toBe(204);
    const body = { object: obj, relation: "viewer", user: "user:bob", version: 2, key: "e".repeat(64) };
    const before = fake.requests().length;
    fake.failNext(10, "503");
    expect((await post("/v1/revokes", sample, body)).statusCode).toBe(503);
    fake.failNext(0, "503");
    expect(fake.requests().length).toBeGreaterThan(before);
    expect(await versions(obj)).toBe("2:revoke");
    expect((await list(sample, { object: obj })).json()).toEqual({ items: [{ relation: "viewer", user: "user:bob" }] });
    expect((await post("/v1/revokes", sample, body)).statusCode).toBe(204);
    expect((await list(sample, { object: obj })).json()).toEqual({ items: [] });
  });

  it("list-grants-revoke-settled-by-another: a late grant or an older revoke that applies a stored revoke also takes the person off the list", async () => {
    const sample = await service("sample");
    const late: [string, Record<string, unknown>][] = [
      ["/v1/grants", { version: 2 }],
      ["/v1/revokes", { version: 2, key: "f".repeat(64) }],
    ];
    for (const [path, extra] of late) {
      const obj = object();
      const tuple = { object: obj, relation: "viewer", user: "user:bob" };
      expect((await post("/v1/grants", sample, { ...tuple, version: 1 })).statusCode).toBe(204);
      fake.failNext(10, "503");
      expect((await post("/v1/revokes", sample, { ...tuple, version: 3, key: "e".repeat(64) })).statusCode).toBe(503);
      fake.failNext(0, "503");
      expect((await list(sample, { object: obj })).json<{ items: unknown[] }>().items).toHaveLength(1);
      expect((await post(path, sample, { ...tuple, ...extra })).statusCode).toBe(204);
      expect((await list(sample, { object: obj })).json()).toEqual({ items: [] });
    }
  });

  it("list-grants-revoke-of-nobody: a failed revoke of someone with no access does not list them", async () => {
    const sample = await service("sample");
    const obj = object();
    const tuple = { object: obj, relation: "viewer", user: "user:bob" };
    const failedRevoke = async (version: number) => {
      fake.failNext(10, "503");
      expect((await post("/v1/revokes", sample, { ...tuple, version, key: "e".repeat(64) })).statusCode).toBe(503);
      fake.failNext(0, "503");
      expect((await list(sample, { object: obj })).json()).toEqual({ items: [] });
    };
    await failedRevoke(2);
    // Granted, removed for good, then removed again.
    expect((await post("/v1/grants", sample, { ...tuple, version: 3 })).statusCode).toBe(204);
    expect((await post("/v1/revokes", sample, { ...tuple, version: 4, key: "f".repeat(64) })).statusCode).toBe(204);
    await failedRevoke(5);
  });

  it("list-grants-foreign-type-403: a service that does not own the type gets 403, and so does a person", async () => {
    const obj = object();
    expect((await post("/v1/grants", await service("sample"), { object: obj, relation: "owner", user: "user:alice", version: 1 })).statusCode).toBe(204);
    for (const headers of [await service("sample-sink"), await service("unknown"), await person()]) {
      const res = await list(headers, { object: obj });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: "forbidden" });
      expect(res.body).not.toContain("alice");
    }
  });

  it("list-grants-other-tenant: the owning service asking for another tenant gets an empty list", async () => {
    const obj = object();
    expect((await post("/v1/grants", await service("sample"), { object: obj, relation: "owner", user: "user:alice", version: 1 })).statusCode).toBe(204);
    const elsewhere = await mintInternalToken(
      { aud: "permissions", tenant: "66666666-6666-4666-8666-666666666666", sub: "svc:sample", client_id: "svc:sample" },
      { jwks },
    );
    const res = await list({ "x-chassis-internal-token": elsewhere }, { object: obj });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ items: [] });
  });

  it("list-grants-pages: pages cover every grant once, and only the last has no nextPageToken", async () => {
    const obj = object();
    const sample = await service("sample");
    const users = ["user:a", "user:B", "user:c", "user:d-1", "user:é"];
    for (const user of users) expect((await post("/v1/grants", sample, { object: obj, relation: "viewer", user, version: 1 })).statusCode).toBe(204);
    const seen: string[] = [];
    const sizes: number[] = [];
    let pageToken: string | undefined;
    do {
      const res = await list(sample, { object: obj, pageSize: "2", ...(pageToken === undefined ? {} : { pageToken }) });
      expect(res.statusCode).toBe(200);
      const page = res.json<{ items: { user: string }[]; nextPageToken?: string }>();
      seen.push(...page.items.map((g) => g.user));
      sizes.push(page.items.length);
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined && sizes.length < 10);
    expect(sizes).toEqual([2, 2, 1]);
    expect([...seen].sort()).toEqual([...users].sort());
    // A page that is exactly full is still the last one.
    expect((await list(sample, { object: obj, pageSize: "5" })).json()).not.toHaveProperty("nextPageToken");
  });

  // Plan 3.11: the same records the other way round, what one person holds.
  const held = async (headers: Record<string, string>, query: Record<string, string>) => app.inject({ method: "GET", url: "/v1/grants/held", headers, query });

  it("held: the owning service gets what someone holds in one relation and type, by the pages, and nothing revoked", async () => {
    const sample = await service("sample");
    const user = `user:${randomUUID()}`;
    const objects = [object(), object(), object(), object()].sort();
    for (const o of objects) expect((await post("/v1/grants", sample, { object: o, relation: "owner", user, version: 1 })).statusCode).toBe(204);
    expect((await post("/v1/grants", sample, { object: object(), relation: "viewer", user, version: 1 })).statusCode).toBe(204);
    expect((await post("/v1/grants", sample, { object: object(), relation: "owner", user: "user:alice", version: 1 })).statusCode).toBe(204);
    const [gone, ...left] = objects as [string, ...string[]];
    expect((await post("/v1/revokes", sample, { object: gone, relation: "owner", user, version: 2, key: "a".repeat(64) })).statusCode).toBe(204);
    const query = { user, relation: "owner", type: "sample_example", pageSize: "2" };
    const first = (await held(sample, query)).json<{ items: { object: string }[]; nextPageToken: string }>();
    const second = (await held(sample, { ...query, pageToken: first.nextPageToken })).json<{ items: { object: string }[] }>();
    expect(first.items).toHaveLength(2);
    expect(second).not.toHaveProperty("nextPageToken");
    expect([...first.items, ...second.items].map((i) => i.object).sort()).toEqual(left);
    // A token of this list is no token of the other, nor the other way round.
    expect((await list(sample, { object: left[0]!, pageToken: first.nextPageToken })).statusCode).toBe(400);
  });

  it("held-refused: another service, a person and another tenant learn nothing, and a type that only begins like the owned one is another type", async () => {
    const user = `user:${randomUUID()}`;
    expect((await post("/v1/grants", await service("sample"), { object: object(), relation: "owner", user, version: 1 })).statusCode).toBe(204);
    const query = { user, relation: "owner", type: "sample_example" };
    for (const headers of [await service("sample-sink"), await service("unknown"), await person()]) expect((await held(headers, query)).statusCode).toBe(403);
    expect((await held(await service("sample"), { ...query, type: "sample" })).statusCode).toBe(403);
    const elsewhere = await mintInternalToken({ aud: "permissions", tenant: "66666666-6666-4666-8666-666666666666", sub: "svc:sample", client_id: "svc:sample" }, { jwks });
    expect((await held({ "x-chassis-internal-token": elsewhere }, query)).json()).toEqual({ items: [] });
    for (const bad of [{ ...query, type: "sample_example:1" }, { ...query, user: "alice" }, { user, relation: "owner" }, { ...query, pageSize: "501" }, { ...query, pageToken: "x.y" }]) {
      expect((await held(await service("sample"), bad as Record<string, string>)).statusCode, JSON.stringify(bad)).toBe(400);
    }
  });

  it("list-grants-bad-request: no object, a malformed one, a page size out of range or a made-up page token gets 400", async () => {
    const sample = await service("sample");
    const obj = object();
    for (const query of [{}, { object: "sample_example" }, { object: obj, pageSize: "0" }, { object: obj, pageSize: "501" }, { object: obj, pageToken: "x.y" }]) {
      expect((await list(sample, query as Record<string, string>)).statusCode, JSON.stringify(query)).toBe(400);
    }
  });
});
