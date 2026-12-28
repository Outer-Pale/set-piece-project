// JiT (plan 3.4): invites when Keycloak's answer is lost, when a request is made twice at once, and across organisations.
// A proxy in front of the fake Keycloak loses or replaces chosen answers.
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { migrate, type Db } from "@outer-pale/chassis-db";
import { mintInternalToken, startFakeOpenFga, startTestJwks, startTestPostgres, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { buildApp, CALLER, FGA } from "./fixtures/app.ts";
import { type FakeKeycloak, inviteId, startFakeKeycloak, TENANT_A, TENANT_B } from "./fixtures/keycloak.ts";

const INVITES = "/v1/people/invites";
const SAM = { email: "sam@example.test", firstName: "Sam", lastName: "Shaw" };

/** `lost`: Keycloak does it, but the connection drops before its answer. `down`: the call never reaches it. */
type Fault = "lost" | "down" | { status: number; body: string } | undefined;

let pg: TestPostgres;
let db: Db<DB>;
let keycloak: FakeKeycloak;
let proxy: Server;
let jwks: Awaited<ReturnType<typeof startTestJwks>>;
let openfga: Awaited<ReturnType<typeof startFakeOpenFga>>;
let app: Awaited<ReturnType<typeof buildApp>>;
let lines: string[];
let fault: (method: string, url: string) => Fault;

const read = async (req: IncomingMessage): Promise<string> => {
  let body = "";
  for await (const chunk of req) body += String(chunk);
  return body;
};

beforeAll(async () => {
  pg = await startTestPostgres({ services: ["people"] });
  const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
  await migrate({ service: "people", settings, password: pg.password, serviceDir: fileURLToPath(new URL("..", import.meta.url)) });
  db = openDb({ service: "people", settings, password: pg.password });
}, 180_000);
afterAll(async () => {
  await db?.destroy();
  await pg?.stop();
}, 60_000);

beforeEach(async () => {
  fault = () => undefined;
  lines = [];
  keycloak = await startFakeKeycloak();
  proxy = createServer((req, res) => {
    void (async () => {
      const [method, url] = [req.method ?? "", req.url ?? ""];
      const body = await read(req);
      const now = fault(method, url);
      if (now === "down") return void req.socket.destroy();
      if (typeof now === "object") return void res.writeHead(now.status, { "content-type": "application/json" }).end(now.body);
      const { authorization, "content-type": type } = req.headers;
      const answer = await fetch(`${keycloak.url}${url}`, {
        method,
        headers: { ...(authorization && { authorization }), ...(type && { "content-type": type }) },
        ...(body !== "" && { body }),
      });
      const text = await answer.text();
      if (now === "lost") return void req.socket.destroy();
      res.writeHead(answer.status, { "content-type": "application/json" }).end(answer.status === 204 ? undefined : text);
    })().catch(() => req.socket.destroy());
  });
  await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
  jwks = await startTestJwks();
  openfga = await startFakeOpenFga(FGA);
  for (const tenant of [TENANT_A, TENANT_B]) openfga.allow(`user:${CALLER}`, "can_manage_people", `tenant:${tenant}`);
  app = await buildApp(`http://127.0.0.1:${(proxy.address() as AddressInfo).port}`, jwks.url, lines, openfga.url, db);
});
afterEach(async () => {
  await app.close();
  await jwks.close();
  await openfga.stop();
  proxy.closeAllConnections();
  await new Promise((resolve) => proxy.close(resolve));
  await keycloak.close();
});

/** A request by an admin of `tenant`, under a new Idempotency-Key unless one is given. */
async function call(method: "GET" | "POST" | "DELETE", url: string, { payload, key = randomUUID(), tenant = TENANT_A }: { payload?: object; key?: string; tenant?: string } = {}) {
  const token = await mintInternalToken({ aud: "people", sub: CALLER, client_id: "setpiece-test", tenant, scope: "two-step" }, { jwks });
  const res = await app.inject({
    method,
    url,
    headers: { "x-chassis-internal-token": token, ...(method !== "GET" && { "idempotency-key": key }) },
    ...(payload && { payload }),
  });
  return { status: res.statusCode, body: JSON.parse(res.body) as Record<string, unknown> };
}
const send = (key?: string) => call("POST", INVITES, { payload: SAM, ...(key !== undefined && { key }) });
const resend = (n: number, tenant = TENANT_A) => call("POST", `${INVITES}/${inviteId(n)}/resend`, { payload: {}, tenant });
const ids = async (tenant = TENANT_A) => ((await call("GET", INVITES, { tenant })).body["items"] as { id: string }[]).map((i) => i.id);

it("jit-invite-answer-lost: a send or resend whose answer is lost after the email went counts as sent, and is not repeated", async () => {
  fault = (method, url) => (method === "POST" && /(invite-user|resend)$/.test(url) ? "lost" : undefined);
  expect(await send()).toMatchObject({ status: 201, body: { id: inviteId(1), status: "invited" } });
  expect(keycloak.mail).toEqual([SAM.email]);
  expect(await resend(1)).toMatchObject({ status: 200, body: { id: inviteId(2), status: "invited" } });
  expect(keycloak.mail).toEqual([SAM.email, SAM.email]);
  expect(await ids()).toEqual([inviteId(2)]);
});

it("jit-invite-outcome-unknown: when the answer is lost and Keycloak can't be asked what happened, the answer is 504, because the email may have gone", async () => {
  let down = false;
  fault = (method, url) => {
    if (down) return "down";
    if (method !== "POST" || !url.endsWith("/invite-user")) return undefined;
    down = true;
    return "lost";
  };
  const answer = await send();
  expect(keycloak.mail).toEqual([SAM.email]);
  expect(answer).toMatchObject({ status: 504, body: { code: "deadline-exceeded" } });
  fault = () => undefined;
  expect(await send()).toMatchObject({ status: 409, body: { code: "already-invited" } });
  expect(keycloak.mail).toEqual([SAM.email]);
}, 20_000);

it("jit-invite-same-key-twins: one request made twice at once sends one email, and the twin is never told the address was already invited", async () => {
  keycloak.sending = () => new Promise((resolve) => setTimeout(() => resolve("sent"), 300));
  const key = randomUUID();
  const both = await Promise.all([send(key), send(key)]);
  expect(keycloak.mail).toEqual([SAM.email]);
  const made = both.filter((r) => r.status === 201);
  expect(made.length).toBeGreaterThan(0);
  for (const { body } of made) expect(body).toMatchObject({ id: inviteId(1) });
  // The chassis may also say that the first is still running.
  for (const { status, body } of both.filter((r) => r.status !== 201)) expect([status, body["code"]]).toEqual([409, "idempotency-in-progress"]);
});

it("jit-invite-fault-logs: no fault in Keycloak puts the email address in the logs", async () => {
  const leak = JSON.stringify({ errorMessage: `Something about ${SAM.email}` });
  const lookup = (url: string) => url.includes("/users?") || url.includes("/invitations?");
  const faults: ((method: string, url: string) => Fault)[] = [
    (_, url) => (lookup(url) ? "down" : undefined),
    (_, url) => (lookup(url) ? { status: 500, body: leak } : undefined),
    (_, url) => (lookup(url) ? { status: 200, body: leak } : undefined),
    (_, url) => (lookup(url) ? { status: 200, body: `not JSON: ${SAM.email}` } : undefined),
    (method, url) => (method === "POST" && url.endsWith("/invite-user") ? { status: 403, body: leak } : undefined),
  ];
  for (const one of faults) {
    fault = one;
    expect(await send()).toMatchObject({ status: 503, body: { code: "unavailable" } });
  }
  const log = lines.join("\n");
  expect(log).toContain("keycloak.fault");
  expect(log).not.toMatch(/sam(@|%40)/i);
}, 20_000);

it("jit-invite-other-organisation: an admin of one organisation can't see, resend or cancel another's invite", async () => {
  expect((await send()).status).toBe(201);
  expect(await ids(TENANT_B)).toEqual([]);
  expect(await resend(1, TENANT_B)).toMatchObject({ status: 404, body: { code: "not-found" } });
  expect(await call("DELETE", `${INVITES}/${inviteId(1)}`, { tenant: TENANT_B })).toMatchObject({ status: 404, body: { code: "not-found" } });
  expect(await ids()).toEqual([inviteId(1)]);
  expect(keycloak.mail).toEqual([SAM.email]);
});
