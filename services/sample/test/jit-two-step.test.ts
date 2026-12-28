import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import { mintInternalToken, startTestJwks, startTestPostgres, TEST_ISSUER, type TestJwks, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXAMPLE_TYPE } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { routes } from "../src/routes/index.ts";
import { startAuthzRig, type AuthzRig } from "./authz-rig.ts";

const TENANT = "77777777-7777-4777-8777-777777777777";
const ADMIN = "11111111-1111-4111-8111-111111111111";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

// JiT (plan 3.6): two-step sign-in is for an admin's powers only, and a transfer refused for the lack of it can be sent again.
describe("jit two-step", { timeout: 30_000 }, () => {
  let jwks: TestJwks;
  let pg: TestPostgres;
  let rig: AuthzRig;
  let db: Db<DB>;
  let app: Awaited<ReturnType<typeof http>>;

  const as = async (sub: string, scope: string, extra: Record<string, string> = {}) => ({
    "x-chassis-internal-token": await mintInternalToken({ aud: "sample", tenant: TENANT, sub, scope }, { jwks }),
    ...extra,
  });
  const key = () => `two-step-${randomUUID()}`;
  const example = async (owner: string) => {
    const res = await app.inject({ method: "POST", url: "/v1/examples", headers: await as(owner, "openid", { "idempotency-key": key() }), payload: { name: "minutes" } });
    expect(res.statusCode, res.body).toBe(201);
    const { id } = res.json<{ id: string }>();
    rig.fake.allow(`user:${ADMIN}`, "can_transfer", `${EXAMPLE_TYPE}:${id}`);
    return id;
  };

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["sample"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "sample", settings, password: pg.password, serviceDir });
    rig = await startAuthzRig();
    rig.fake.allow(`user:${ADMIN}`, "can_transfer_examples", `tenant:${TENANT}`);
    db = openDb({ service: "sample", settings, password: pg.password, authz: rig.authz });
    app = await http({
      routes,
      logger: createChassisLogger({ service: "sample", write: () => undefined }),
      auth: { audience: "sample", issuer: TEST_ISSUER, jwksUrl: jwks.url },
      lifecycle: createLifecycle(),
      db: createIdempotencyStore(db),
    });
  }, 180_000);
  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await rig?.stop();
    await jwks?.close();
    await pg?.stop();
  }, 60_000);

  it("jit-two-step-own-work: an admin with a password alone still makes, reads, shares, renames and deletes an example of their own", async () => {
    const id = await example(ADMIN);
    const url = `/v1/examples/${id}`;
    const read = await app.inject({ method: "GET", url, headers: await as(ADMIN, "openid") });
    expect(read.statusCode, read.body).toBe(200);
    const shared = await app.inject({ method: "POST", url: `${url}/viewers`, headers: await as(ADMIN, "openid", { "if-match": '"1"', "idempotency-key": key() }), payload: { user: randomUUID() } });
    expect(shared.statusCode, shared.body).toBe(200);
    const renamed = await app.inject({ method: "PATCH", url, headers: await as(ADMIN, "openid", { "if-match": '"2"' }), payload: { name: "renamed" } });
    expect(renamed.statusCode, renamed.body).toBe(200);
    const gone = await app.inject({ method: "DELETE", url, headers: await as(ADMIN, "openid", { "if-match": '"3"' }) });
    expect(gone.statusCode, gone.body).toBe(200);
  });

  it("jit-two-step-transfer-again: a transfer refused for it starts nothing, and the same call works under the same key after two steps", async () => {
    const [olive, bob] = [randomUUID(), randomUUID()];
    const id = await example(olive);
    const object = `${EXAMPLE_TYPE}:${id}`;
    const idem = key();
    const lists = rig.lists.length;
    const asked = rig.peopleAsked.length;
    const transfer = async (scope: string) =>
      app.inject({ method: "POST", url: `/v1/examples/${id}/transfer`, headers: await as(ADMIN, scope, { "if-match": '"1"', "idempotency-key": idem }), payload: { from: olive, to: bob } });

    for (const scope of ["openid", "", "not-two-step"]) {
      const refused = await transfer(scope);
      expect([refused.statusCode, refused.json<{ code: string }>().code], scope).toEqual([403, "two-step-needed"]);
    }
    expect(rig.revokes.filter((r) => r.object === object)).toEqual([]);
    expect([rig.lists.length, rig.peopleAsked.length]).toEqual([lists, asked]);
    expect(await pg.admin(`select version || ' ' || coalesce(transfer_from::text, 'none') from examples where id = '${id}'`, "sample")).toBe("1 none");

    const moved = await transfer("openid two-step");
    expect(moved.statusCode, moved.body).toBe(200);
    expect(moved.json()).toEqual({ id, version: 2 });
  });
});
