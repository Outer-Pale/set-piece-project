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
});
