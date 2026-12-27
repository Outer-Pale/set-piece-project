import { randomUUID } from "node:crypto";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import { mintInternalToken, startFakeOpenFga, startTestJwks, startTestPostgres, TEST_ISSUER, type FakeOpenFga, type TestJwks, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EXAMPLE_TYPE, openAuthz } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { routes } from "../src/routes/index.ts";

const A = "44444444-4444-4444-8444-444444444444";
const B = "77777777-7777-4777-8777-777777777777";
const OWNER = "88888888-8888-4888-8888-888888888888";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

interface Call {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}
/** An answer with its body as raw text, or "hang" to never answer. */
type Answer = { readonly status: number; readonly text?: string } | "hang";

async function listen(handle: (call: Call) => Answer) {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const answer = handle({ method: req.method ?? "", path: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
      if (answer === "hang") return;
      res.writeHead(answer.status, answer.text === undefined ? {} : { "content-type": "application/json" });
      res.end(answer.text);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: async () => {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeAllConnections();
      await closed;
    },
  };
}

// Plan 2.7: GET /v1/examples/{id}/holders when its neighbours misbehave. The stubs here give raw bodies, can hang, and
// record the headers they were sent, which authz-rig.ts does not.
describe("holders beside failing neighbours", { timeout: 30_000 }, () => {
  let jwks: TestJwks;
  let pg: TestPostgres;
  let fake: FakeOpenFga;
  let edgeAuth: Awaited<ReturnType<typeof listen>>;
  let permissions: Awaited<ReturnType<typeof listen>>;
  let db: Db<DB>;
  let app: Awaited<ReturnType<typeof http>>;

  const good = (): Answer => ({ status: 200, text: JSON.stringify({ items: [{ relation: "owner", user: `user:${OWNER}` }] }) });
  let listAnswer: Answer;
  let tokenAnswer: Answer | undefined;
  let lists: Call[] = [];

  const as = (tenant: string) => mintInternalToken({ aud: "sample", tenant, sub: OWNER }, { jwks });
  const create = async (tenant: string) => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/examples",
      headers: { "x-chassis-internal-token": await as(tenant), "idempotency-key": `holders-${randomUUID()}` },
      payload: { name: "held" },
    });
    expect(res.statusCode).toBe(201);
    return { id: (res.json() as { id: string }).id, etag: String(res.headers.etag) };
  };
  const holders = async (id: string, tenant = A, extra: Record<string, string> = {}) =>
    app.inject({ method: "GET", url: `/v1/examples/${id}/holders`, headers: { "x-chassis-internal-token": await as(tenant), ...extra } });

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["sample"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "sample", settings, password: pg.password, serviceDir });
    fake = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: "test-openfga-key" });
    // Each token names what it was asked for. It lives 1 s, less than the client's refresh margin, so none is reused.
    edgeAuth = await listen((call) => {
      if (tokenAnswer !== undefined) return tokenAnswer;
      const { audience, tenant } = JSON.parse(call.body) as { audience: string; tenant: string };
      return { status: 200, text: JSON.stringify({ access_token: `service-token.${audience}.${tenant}`, expires_in: 1 }) };
    });
    permissions = await listen((call) => {
      if (call.method === "GET") {
        lists.push(call);
        return listAnswer;
      }
      const grant = JSON.parse(call.body) as { user: string; relation: string; object: string };
      const computed = grant.relation === "owner" ? ["owner", "can_read", "can_change", "can_share"] : [grant.relation];
      for (const relation of computed) fake.allow(grant.user, relation, grant.object);
      return { status: 204 };
    });
    const logger = createChassisLogger({ service: "sample", write: () => undefined });
    const authz = openAuthz({
      settings: { url: fake.url, storeId: "store-test", modelId: "model-test" },
      permissionsUrl: permissions.url,
      peopleUrl: "http://127.0.0.1:1",
      edgeAuthUrl: edgeAuth.url,
      key: "test-openfga-key",
      clientSecret: "test-client-secret",
      logger,
    });
    db = openDb({ service: "sample", settings, password: pg.password, authz });
    app = await http({
      routes,
      logger,
      auth: { audience: "sample", issuer: TEST_ISSUER, jwksUrl: jwks.url },
      lifecycle: createLifecycle(),
      db: createIdempotencyStore(db),
    });
  }, 180_000);
  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await permissions?.stop();
    await edgeAuth?.stop();
    await fake?.stop();
    await jwks?.close();
    await pg?.stop();
  }, 60_000);
  beforeEach(() => {
    listAnswer = good();
    tokenAnswer = undefined;
    lists = [];
  });

  it("holders-row-gone: the owner's own id in another tenant, and a deleted example, give 404 and permissions is not asked", async () => {
    const { id, etag } = await create(A);
    // OpenFGA would say yes to this user in either tenant: only the stored row tells them apart.
    expect((await holders(id)).statusCode).toBe(200);
    lists = [];
    expect((await holders(id, B)).statusCode).toBe(404);
    const deleted = await app.inject({ method: "DELETE", url: `/v1/examples/${id}`, headers: { "x-chassis-internal-token": await as(A), "if-match": etag } });
    expect(deleted.statusCode).toBe(200);
    expect((await holders(id)).statusCode).toBe(404);
    expect(lists).toEqual([]);
  });

  it("holders-service-token: permissions is asked with a service token for the caller's tenant, never the person's token", async () => {
    for (const tenant of [A, B]) {
      const { id } = await create(tenant);
      lists = [];
      const person = await as(tenant);
      const res = await app.inject({ method: "GET", url: `/v1/examples/${id}/holders`, headers: { "x-chassis-internal-token": person } });
      expect(res.statusCode).toBe(200);
      expect(lists).toHaveLength(1);
      expect(lists[0]?.headers["x-chassis-internal-token"]).toBe(`service-token.permissions.${tenant}`);
      expect(JSON.stringify(lists[0]?.headers)).not.toContain(person);
      expect(new URL(lists[0]?.path ?? "", "http://permissions").searchParams.get("object")).toBe(`${EXAMPLE_TYPE}:${id}`);
    }
  });

  it("holders-unreadable-200: a 200 whose body is not a list of grants is a retryable 503", async () => {
    const { id } = await create(A);
    const seen: unknown[] = [];
    const bodies = ["", "<html>proxy</html>", '{"items":[{"relation":"own', "null", "{}", '{"items":null}'];
    for (const text of bodies) {
      listAnswer = { status: 200, text };
      const res = await holders(id);
      const { code, retryable } = res.json() as { code?: string; retryable?: boolean };
      seen.push({ text, status: res.statusCode, code, retryable });
    }
    expect(seen).toEqual(bodies.map((text) => ({ text, status: 503, code: "authz-unavailable", retryable: true })));
  });

  it("holders-no-service-token: when edge-auth refuses or fails the service token the list is a retryable 503", async () => {
    const { id } = await create(A);
    lists = [];
    for (const status of [401, 500, 503]) {
      tokenAnswer = { status, text: JSON.stringify({ code: "x", status }) };
      const res = await holders(id);
      expect(res.statusCode, String(status)).toBe(503);
      expect(res.json(), String(status)).toMatchObject({ code: "authz-unavailable", retryable: true });
    }
    expect(lists).toEqual([]);
  });

  it("holders-400-without-token: a 400 from permissions is not blamed on a caller who sent no page token", async () => {
    const { id } = await create(A);
    listAnswer = { status: 400, text: JSON.stringify({ code: "bad-request", status: 400 }) };
    const res = await holders(id);
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: "authz-unavailable", retryable: true });
  });

  it("holders-link-only-page: a page that held only the organisation link still says there is more", async () => {
    const { id } = await create(A);
    listAnswer = { status: 200, text: JSON.stringify({ items: [{ relation: "tenant", user: `tenant:${A}` }], nextPageToken: "more" }) };
    const res = await holders(id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ items: [], nextPageToken: "more" });
  });

  it("holders-budget: a hanging neighbour is cut off by the request's time budget, and a spent budget is 504", async () => {
    const { id } = await create(A);
    const budget = { "x-chassis-budget-ms": "1000" };
    const started = Date.now();
    tokenAnswer = "hang";
    const spent = await holders(id, A, budget);
    expect(spent.statusCode).toBe(504);
    expect(spent.json()).toMatchObject({ code: "deadline-exceeded" });
    // The client gives up just inside the budget, so this one may be the 503 of a failed call or the 504 of a spent budget.
    tokenAnswer = undefined;
    listAnswer = "hang";
    const slow = await holders(id, A, budget);
    expect([503, 504]).toContain(slow.statusCode);
    expect(["authz-unavailable", "deadline-exceeded"]).toContain((slow.json() as { code: string }).code);
    expect(Date.now() - started).toBeLessThan(8_000);
    listAnswer = good();
    expect((await holders(id)).statusCode).toBe(200);
  });

  // Last in the file: the fake's queued failures and any breaker they open reach no other test.
  it("holders-openfga-down: when can_share cannot be checked the list is a retryable 503 and permissions is not asked", async () => {
    const { id } = await create(A);
    lists = [];
    fake.failNext(50, "503");
    const res = await holders(id);
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: "authz-unavailable", retryable: true });
    expect(res.body).not.toContain(OWNER);
    expect(lists).toEqual([]);
  });
});
