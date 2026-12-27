import { randomUUID } from "node:crypto";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import { mintInternalToken, startFakeOpenFga, startTestJwks, startTestPostgres, TEST_ISSUER, type FakeOpenFga, type TestJwks, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openAuthz } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { routes } from "../src/routes/index.ts";

const A = "44444444-4444-4444-8444-444444444444";
const B = "77777777-7777-4777-8777-777777777777";
const OWNER = "88888888-8888-4888-8888-888888888888";
const IN_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const IN_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

interface Call {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}
/** An answer with its body as raw text, given after `delayMs`, or "hang" to never answer. */
type Answer = { readonly status: number; readonly text?: string; readonly delayMs?: number } | "hang";
interface Grant {
  readonly user: string;
  readonly relation: string;
  readonly object: string;
}

async function listen(handle: (call: Call) => Answer) {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const answer = handle({ method: req.method ?? "", path: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
      if (answer === "hang") return;
      setTimeout(() => {
        res.writeHead(answer.status, answer.text === undefined ? {} : { "content-type": "application/json" });
        res.end(answer.text);
      }, answer.delayMs ?? 0);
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

// Plan 2.8: sharing asks people whether the person is an active colleague. The stub people here knows each tenant's members
// and answers for the tenant of the service token it is sent, as the real one does. The stubs can also hang or answer late.
describe("sharing beside a people service that misbehaves", { timeout: 60_000 }, () => {
  let jwks: TestJwks;
  let pg: TestPostgres;
  let fake: FakeOpenFga;
  let edgeAuth: Awaited<ReturnType<typeof listen>>;
  let permissions: Awaited<ReturnType<typeof listen>>;
  let people: Awaited<ReturnType<typeof listen>>;
  let db: Db<DB>;
  let app: Awaited<ReturnType<typeof http>>;

  let members: Record<string, Set<string>>;
  let peopleAnswer: Answer | undefined;
  let tokenAnswer: ((body: string) => Answer) | undefined;
  let asked: Call[] = [];
  let grants: Grant[] = [];

  const serviceToken = (body: string, delayMs = 0): Answer => {
    const { audience, tenant } = JSON.parse(body) as { audience: string; tenant: string };
    // It lives 1 s, less than the client's refresh margin, so none is reused.
    return { status: 200, text: JSON.stringify({ access_token: `service-token.${audience}.${tenant}`, expires_in: 1 }), delayMs };
  };
  const as = (tenant: string) => mintInternalToken({ aud: "sample", tenant, sub: OWNER }, { jwks });
  const key = () => `colleague-${randomUUID()}`;
  const create = async (tenant = A) => {
    const res = await app.inject({
      method: "POST",
      url: "/v1/examples",
      headers: { "x-chassis-internal-token": await as(tenant), "idempotency-key": key() },
      payload: { name: "to share" },
    });
    expect(res.statusCode).toBe(201);
    return { id: (res.json() as { id: string }).id, etag: String(res.headers.etag) };
  };
  const share = async (id: string, user: string, headers: Record<string, string>, tenant = A) =>
    app.inject({
      method: "POST",
      url: `/v1/examples/${id}/viewers`,
      headers: { "x-chassis-internal-token": await as(tenant), "idempotency-key": key(), ...headers },
      payload: { user },
    });
  const get = async (url: string, tenant = A) => app.inject({ method: "GET", url, headers: { "x-chassis-internal-token": await as(tenant) } });
  const version = async (id: string, tenant = A) => {
    const res = await get(`/v1/examples/${id}`, tenant);
    expect(res.statusCode).toBe(200);
    return (res.json() as { version: number }).version;
  };
  const viewers = (id: string) => grants.filter((g) => g.relation === "viewer" && g.object.endsWith(`:${id}`)).map((g) => g.user);

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["sample"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "sample", settings, password: pg.password, serviceDir });
    fake = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: "test-openfga-key" });
    edgeAuth = await listen((call) => (tokenAnswer ?? serviceToken)(call.body));
    permissions = await listen((call) => {
      if (call.method === "GET") {
        const object = new URL(call.path, "http://permissions").searchParams.get("object");
        return { status: 200, text: JSON.stringify({ items: grants.filter((g) => g.object === object).map(({ relation, user }) => ({ relation, user })) }) };
      }
      const grant = JSON.parse(call.body) as Grant;
      const computed = grant.relation === "owner" ? ["owner", "can_read", "can_change", "can_share"] : grant.relation === "viewer" ? ["viewer", "can_read"] : [grant.relation];
      if (call.path === "/v1/revokes") {
        for (const relation of computed) fake.revoke(grant.user, relation, grant.object);
        return { status: 204 };
      }
      grants.push(grant);
      for (const relation of computed) fake.allow(grant.user, relation, grant.object);
      return { status: 204 };
    });
    people = await listen((call) => {
      asked.push(call);
      if (peopleAnswer !== undefined) return peopleAnswer;
      const tenant = /^service-token\.people\.(.+)$/.exec(String(call.headers["x-chassis-internal-token"]))?.[1];
      if (tenant === undefined) return { status: 401, text: JSON.stringify({ code: "unauthenticated", status: 401 }) };
      const id = /^\/v1\/people\/([^/?]+)\/active$/.exec(call.path)?.[1];
      if (call.method !== "GET" || id === undefined) return { status: 404, text: JSON.stringify({ code: "not-found", status: 404 }) };
      return { status: 200, text: JSON.stringify({ active: members[tenant]?.has(id) === true }) };
    });
    const logger = createChassisLogger({ service: "sample", write: () => undefined });
    const authz = openAuthz({
      settings: { url: fake.url, storeId: "store-test", modelId: "model-test" },
      permissionsUrl: permissions.url,
      peopleUrl: people.url,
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
    await people?.stop();
    await permissions?.stop();
    await edgeAuth?.stop();
    await fake?.stop();
    await jwks?.close();
    await pg?.stop();
  }, 60_000);
  beforeEach(() => {
    members = { [A]: new Set([IN_A]), [B]: new Set([IN_B]) };
    peopleAnswer = undefined;
    tokenAnswer = undefined;
    asked = [];
    grants = [];
  });

  it("colleague-own-tenant: people is asked as sample in the caller's tenant, so another organisation's member is refused", async () => {
    for (const [tenant, colleague, outsider] of [
      [A, IN_A, IN_B],
      [B, IN_B, IN_A],
    ] as const) {
      const { id, etag } = await create(tenant);
      asked = [];
      const refused = await share(id, outsider, { "if-match": etag }, tenant);
      expect(refused.statusCode).toBe(400);
      expect(refused.json()).toMatchObject({ code: "validation-failed", errors: [{ pointer: "/user" }] });
      expect(viewers(id)).toEqual([]);
      expect((await share(id, colleague, { "if-match": etag }, tenant)).statusCode).toBe(200);
      expect(viewers(id)).toEqual([`user:${colleague}`]);
      expect(asked.map((c) => c.headers["x-chassis-internal-token"])).toEqual([`service-token.people.${tenant}`, `service-token.people.${tenant}`]);
    }
  });

  it("colleague-replay: a share that worked is replayed to a retry with its key, though people is down or the person has left", async () => {
    const { id, etag } = await create();
    const sent = { "if-match": etag, "idempotency-key": key() };
    const first = await share(id, IN_A, sent);
    expect(first.statusCode).toBe(200);
    const before = grants.length;
    const replayed = async (when: string) => {
      const again = await share(id, IN_A, sent);
      expect(again.statusCode, when).toBe(200);
      expect(again.json(), when).toEqual(first.json());
      expect(again.headers.etag, when).toBe(first.headers.etag);
    };
    peopleAnswer = { status: 503, text: JSON.stringify({ code: "unavailable", status: 503, retryable: true }) };
    await replayed("people down");
    peopleAnswer = undefined;
    members[A]?.delete(IN_A);
    await replayed("person left");
    expect(grants).toHaveLength(before);
    expect(await version(id)).toBe(2);
  });

  it("colleague-not-an-answer: no answer but a readable 200 is read as yes or no; the rest are a retryable 503", async () => {
    const { id, etag } = await create();
    const answers: Exclude<Answer, "hang">[] = [
      { status: 404, text: JSON.stringify({ code: "not-found", status: 404 }) },
      { status: 400, text: JSON.stringify({ code: "validation-failed", status: 400 }) },
      { status: 401, text: JSON.stringify({ code: "unauthenticated", status: 401 }) },
      { status: 500, text: JSON.stringify({ code: "internal", status: 500 }) },
      // What people says when Keycloak hangs until the budget is spent.
      { status: 504, text: JSON.stringify({ code: "deadline-exceeded", status: 504, retryable: false }) },
      { status: 200, text: "" },
      { status: 200, text: "<html>proxy</html>" },
      { status: 200, text: "null" },
      { status: 200, text: "{}" },
      { status: 200, text: '{"active":null}' },
      { status: 200, text: '{"active":"true"}' },
    ];
    const seen: unknown[] = [];
    for (const answer of answers) {
      peopleAnswer = answer;
      const res = await share(id, IN_A, { "if-match": etag });
      const { code, retryable } = res.json() as { code?: string; retryable?: boolean };
      seen.push({ answer, status: res.statusCode, code, retryable });
    }
    expect(seen).toEqual(answers.map((answer) => ({ answer, status: 503, code: "unavailable", retryable: true })));
    expect(viewers(id)).toEqual([]);
    expect(await version(id)).toBe(1);
  });

  it("colleague-no-service-token: when edge-auth gives no service token, sharing is a retryable 503 and works with the same key later", async () => {
    const { id, etag } = await create();
    const sent = { "if-match": etag, "idempotency-key": key() };
    asked = [];
    for (const status of [401, 500, 503]) {
      tokenAnswer = () => ({ status, text: JSON.stringify({ code: "x", status }) });
      const res = await share(id, IN_A, sent);
      expect(res.statusCode, String(status)).toBe(503);
      expect(res.json(), String(status)).toMatchObject({ code: "unavailable", retryable: true });
    }
    expect(asked).toEqual([]);
    expect(await version(id)).toBe(1);
    tokenAnswer = undefined;
    expect((await share(id, IN_A, sent)).statusCode).toBe(200);
  });

  it("colleague-budget: a check that outlives the request's time budget ends it, and nothing is shared afterwards", async () => {
    const { id, etag } = await create();
    const sent = { "if-match": etag, "idempotency-key": key(), "x-chassis-budget-ms": "1000" };
    const slow: [string, () => void][] = [
      ["people hangs", () => (peopleAnswer = "hang")],
      ["people says yes too late", () => (peopleAnswer = { status: 200, text: '{"active":true}', delayMs: 1_500 })],
      ["edge-auth gives the token too late", () => (tokenAnswer = (body) => serviceToken(body, 1_500))],
    ];
    for (const [when, begin] of slow) {
      peopleAnswer = undefined;
      tokenAnswer = undefined;
      begin();
      const started = Date.now();
      const res = await share(id, IN_A, sent);
      // The client gives up just inside the budget, so this may be the 503 of a failed call or the 504 of a spent budget.
      expect([503, 504], when).toContain(res.statusCode);
      expect(["unavailable", "deadline-exceeded"], when).toContain((res.json() as { code: string }).code);
      expect(Date.now() - started, when).toBeLessThan(5_000);
      // Long enough for the late answer to arrive and be acted on, if anything still would.
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      expect(viewers(id), when).toEqual([]);
    }
    peopleAnswer = undefined;
    tokenAnswer = undefined;
    expect(await version(id)).toBe(1);
    expect((await share(id, IN_A, { "if-match": etag, "idempotency-key": sent["idempotency-key"] })).statusCode).toBe(200);
  });

  it("colleague-preconditions: a stale or missing If-Match and an unknown example answer as before, and nothing is stored", async () => {
    const { id, etag } = await create();
    expect((await share(id, IN_A, { "if-match": etag })).statusCode).toBe(200);
    members[A]?.add(IN_B);
    const stale = await share(id, IN_B, { "if-match": etag });
    expect(stale.statusCode).toBe(412);
    expect((await share(id, IN_B, {})).statusCode).toBe(428);
    expect((await share(randomUUID(), IN_B, { "if-match": etag })).statusCode).toBe(404);
    // Both things are wrong here, and either may be told first.
    expect([400, 412]).toContain((await share(id, randomUUID(), { "if-match": etag })).statusCode);
    expect(viewers(id)).toEqual([`user:${IN_A}`]);
    expect(await version(id)).toBe(2);
  });

  // Last in the file: it is meant to open the breaker of the people target, which must reach no other test.
  it("colleague-long-outage: after many failed checks sharing still says try again, the rest works, and sharing recovers", async () => {
    const { id, etag } = await create();
    const shared = await share(id, IN_A, { "if-match": etag });
    expect(shared.statusCode).toBe(200);
    members[A]?.add(IN_B);
    const now = String(shared.headers.etag);
    peopleAnswer = { status: 503, text: JSON.stringify({ code: "unavailable", status: 503, retryable: true }) };
    // More than the 20 calls in 10 s at which a breaker opens (finding S-1).
    for (let n = 0; n < 40; n++) {
      const res = await share(id, IN_B, { "if-match": now });
      expect(res.statusCode, String(n)).toBe(503);
      expect(res.json(), String(n)).toMatchObject({ code: "unavailable", retryable: true });
    }
    for (const url of [`/v1/examples/${id}`, "/v1/examples", `/v1/examples/${id}/holders`]) expect((await get(url)).statusCode, url).toBe(200);
    const unshared = await app.inject({
      method: "DELETE",
      url: `/v1/examples/${id}/viewers/${IN_A}`,
      headers: { "x-chassis-internal-token": await as(A), "if-match": now, "idempotency-key": key() },
    });
    expect(unshared.statusCode).toBe(200);
    peopleAnswer = undefined;
    // An open breaker lets a call through again after 5 s.
    await expect
      .poll(async () => (await share(id, IN_B, { "if-match": String(unshared.headers.etag) })).statusCode, { timeout: 20_000, interval: 500 })
      .toBe(200);
    expect(viewers(id)).toEqual([`user:${IN_A}`, `user:${IN_B}`]);
  });
});
