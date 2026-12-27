import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import { mintInternalToken, readOutbox, startTestJwks, startTestPostgres, TEST_ISSUER, type TestJwks, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EXAMPLE_TYPE } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { routes } from "../src/routes/index.ts";
import { startAuthzRig, type AuthzRig } from "./authz-rig.ts";

const TENANT = "77777777-7777-4777-8777-777777777777";
const OWNER = "88888888-8888-4888-8888-888888888888";
const VIEWER = "99999999-9999-4999-8999-999999999999";
const OTHER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

// D-14, D-31 and design-checkpoint 4.5: sharing grants viewer with the change; unsharing sends the revoke to permissions
// before the change, so a failed revoke fails the request and a retry sends the same revoke. OpenFGA is a fake that knows
// only the tuples the stub permissions writes and removes.
describe("share", () => {
  let jwks: TestJwks;
  let pg: TestPostgres;
  let rig: AuthzRig;
  let db: Db<DB>;
  let app: Awaited<ReturnType<typeof http>>;

  const as = async (sub: string, extra: Record<string, string> = {}) => ({
    "x-chassis-internal-token": await mintInternalToken({ aud: "sample", tenant: TENANT, sub }, { jwks }),
    ...extra,
  });
  const key = () => `share-${randomUUID()}`;
  const version = async (id: string) => {
    const res = await app.inject({ method: "GET", url: `/v1/examples/${id}`, headers: await as(OWNER) });
    expect(res.statusCode).toBe(200);
    return (res.json() as { version: number }).version;
  };
  const share = async (as_: string, id: string, etag: string, user: string, idem = key()) =>
    app.inject({
      method: "POST",
      url: `/v1/examples/${id}/viewers`,
      headers: await as(as_, { "if-match": etag, "idempotency-key": idem }),
      payload: { user },
    });
  const unshare = async (id: string, user: string, headers: Record<string, string>) =>
    app.inject({ method: "DELETE", url: `/v1/examples/${id}/viewers/${user}`, headers: await as(OWNER, headers) });

  /** An example the owner created and shared with the viewer: at version 2, with its ETag. */
  const shared = async () => {
    const created = await app.inject({ method: "POST", url: "/v1/examples", headers: await as(OWNER, { "idempotency-key": key() }), payload: { name: "shared" } });
    expect(created.statusCode).toBe(201);
    const { id } = created.json() as { id: string };
    const res = await share(OWNER, id, String(created.headers.etag), VIEWER);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id, version: 2 });
    return { id, etag: String(res.headers.etag) };
  };

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["sample"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "sample", settings, password: pg.password, serviceDir });
    rig = await startAuthzRig();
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

  it("share-viewer-reads: after a share the viewer can read the example", async () => {
    const { id } = await shared();
    // The viewer grant went with the change: at the change's version, as a command and as the direct call.
    expect(rig.grants).toContainEqual(expect.objectContaining({ object: `${EXAMPLE_TYPE}:${id}`, relation: "viewer", user: `user:${VIEWER}`, version: 2 }));
    const commands = (await readOutbox(pg, "sample")).filter((r) => r.kind === "command" && r.aggregateid === id);
    expect(commands.map((c) => (c.payload as { relation: string }).relation).sort()).toEqual(["owner", "tenant", "viewer"]);
    const read = await app.inject({ method: "GET", url: `/v1/examples/${id}`, headers: await as(VIEWER) });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ id, version: 2 });
  });

  it("share-needs-can-share: a viewer cannot share, and the refusal is audited once", async () => {
    const { id, etag } = await shared();
    const res = await share(VIEWER, id, etag, OTHER);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: "forbidden" });
    const refusals = (await readOutbox(pg, "sample")).filter((r) => r.type === "sample.audit.refusal.v1" && r.ce_authid === VIEWER);
    expect(refusals).toHaveLength(1);
    expect(refusals[0]?.payload).toEqual({ action: "can_share", object: `${EXAMPLE_TYPE}:${id}`, reason: "denied" });
    expect(await version(id)).toBe(2);
  });

  // Plan 2.8: only an active colleague can be shared with, and only the people service can say who is one.
  it("share-stranger-refused: an id that is no active colleague's is refused, points at /user and stores nothing", async () => {
    const { id, etag } = await shared();
    const stranger = randomUUID();
    rig.strangers.add(stranger);
    const sent = rig.grants.length;
    const res = await share(OWNER, id, etag, stranger);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "validation-failed", retryable: false, errors: [{ pointer: "/user" }] });
    expect(rig.grants).toHaveLength(sent);
    expect((await readOutbox(pg, "sample")).filter((r) => r.kind === "command" && r.aggregateid === id)).toHaveLength(3);
    expect(await version(id)).toBe(2);
  });

  it.each([
    ["people answers 503, as when Keycloak is down", { status: 503, body: { code: "unavailable", retryable: true } }],
    ["people refuses sample's token", { status: 403, body: { code: "forbidden" } }],
    ["people answers 200 with something else", { status: 200, body: { active: "no" } }],
  ])("share-people-unknown-503: when %s, sharing is a retryable 503, and the same request works afterwards", async (_when, answer) => {
    const { id, etag } = await shared();
    const idem = key();
    rig.peopleAnswer = answer;
    try {
      const res = await share(OWNER, id, etag, OTHER, idem);
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ code: "unavailable", retryable: true });
      expect(await version(id)).toBe(2);
    } finally {
      rig.peopleAnswer = undefined;
    }
    expect((await share(OWNER, id, etag, OTHER, idem)).statusCode).toBe(200);
  });

  it("people-down-rest-works: with people down, opening, listing, who has access and unsharing still work and never ask it", async () => {
    const { id, etag } = await shared();
    const asked = rig.peopleAsked.length;
    rig.peopleAnswer = { status: 503 };
    try {
      for (const url of [`/v1/examples/${id}`, "/v1/examples", `/v1/examples/${id}/holders`]) {
        expect((await app.inject({ method: "GET", url, headers: await as(OWNER) })).statusCode, url).toBe(200);
      }
      expect((await unshare(id, VIEWER, { "if-match": etag, "idempotency-key": key() })).statusCode).toBe(200);
    } finally {
      rig.peopleAnswer = undefined;
    }
    expect(rig.peopleAsked).toHaveLength(asked);
  });

  it("share-refused-first: someone who may not share learns nothing about an id", async () => {
    const { id, etag } = await shared();
    const asked = rig.peopleAsked.length;
    expect((await share(VIEWER, id, etag, randomUUID())).statusCode).toBe(403);
    expect(rig.peopleAsked).toHaveLength(asked);
  });

  it("unshare-forged-if-match-412: a stale If-Match gets 412, no revoke is sent and nothing changes", async () => {
    const { id } = await shared();
    const sent = rig.revokes.length;
    const res = await unshare(id, VIEWER, { "if-match": '"1"', "idempotency-key": key() });
    expect(res.statusCode).toBe(412);
    expect(rig.revokes).toHaveLength(sent);
    expect(await version(id)).toBe(2);
  });

  it("unshare-missing-if-match-428: no If-Match gets 428 and no revoke is sent", async () => {
    const { id } = await shared();
    const sent = rig.revokes.length;
    const res = await unshare(id, VIEWER, { "idempotency-key": key() });
    expect(res.statusCode).toBe(428);
    expect(rig.revokes).toHaveLength(sent);
    expect(await version(id)).toBe(2);
  });

  it("unshare-revoke-fails-request: a failed revoke fails the request and the row is unchanged", async () => {
    const { id, etag } = await shared();
    const sent = rig.revokes.length;
    rig.revokeStatus = 503;
    try {
      const res = await unshare(id, VIEWER, { "if-match": etag, "idempotency-key": key() });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ code: "authz-unavailable", retryable: true });
    } finally {
      rig.revokeStatus = 204;
    }
    expect(rig.revokes.length).toBeGreaterThan(sent);
    expect(await version(id)).toBe(2);
    // The share stands: the viewer still reads.
    const read = await app.inject({ method: "GET", url: `/v1/examples/${id}`, headers: await as(VIEWER) });
    expect(read.statusCode).toBe(200);
  });

  it("unshare-retry-identical: a retry with the same Idempotency-Key sends the same revoke", async () => {
    const { id, etag } = await shared();
    const idem = key();
    const sent = rig.revokes.length;
    rig.revokeStatus = 503;
    try {
      expect((await unshare(id, VIEWER, { "if-match": etag, "idempotency-key": idem })).statusCode).toBe(503);
    } finally {
      rig.revokeStatus = 204;
    }
    const retried = await unshare(id, VIEWER, { "if-match": etag, "idempotency-key": idem });
    expect(retried.statusCode).toBe(200);
    expect(retried.json()).toMatchObject({ id, version: 3 });
    const bodies = rig.revokes.slice(sent);
    expect(bodies.length).toBeGreaterThanOrEqual(2);
    for (const body of bodies) expect(body).toEqual(bodies[0]);
    expect(bodies[0]).toMatchObject({ object: `${EXAMPLE_TYPE}:${id}`, relation: "viewer", user: `user:${VIEWER}`, version: 3 });
  });

  it("unshare-then-read-denied: after an unshare the viewer gets 403", async () => {
    const { id, etag } = await shared();
    const res = await unshare(id, VIEWER, { "if-match": etag, "idempotency-key": key() });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id, version: 3 });
    const read = await app.inject({ method: "GET", url: `/v1/examples/${id}`, headers: await as(VIEWER) });
    expect(read.statusCode).toBe(403);
  });

  // B5 (OP-416): each read carries what the caller may do, so the web app can hide Rename, Delete and Share from a viewer.
  it("access-owner-viewer: reads show the owner change and share, and the viewer neither", async () => {
    const { id } = await shared();
    const read = async (sub: string) => app.inject({ method: "GET", url: `/v1/examples/${id}`, headers: await as(sub) });
    expect((await read(OWNER)).json()).toEqual({ id, name: "shared", version: 2, access: { change: true, share: true } });
    expect((await read(VIEWER)).json()).toEqual({ id, name: "shared", version: 2, access: { change: false, share: false } });
    const list = async (sub: string) => {
      const res = await app.inject({ method: "GET", url: "/v1/examples", headers: await as(sub) });
      expect(res.statusCode).toBe(200);
      return res.json() as { id: string; access: { change: boolean; share: boolean } }[];
    };
    const owners = await list(OWNER);
    for (const item of owners) expect(item.access).toEqual({ change: true, share: true });
    expect(owners.find((i) => i.id === id)).toBeDefined();
    const viewers = await list(VIEWER);
    expect(viewers.length).toBeGreaterThan(0);
    for (const item of viewers) expect(item.access).toEqual({ change: false, share: false });
    expect(viewers.find((i) => i.id === id)).toBeDefined();
  });

  const holders = async (sub: string, id: string, query = "") =>
    app.inject({ method: "GET", url: `/v1/examples/${id}/holders${query}`, headers: await as(sub) });

  // Plan 2.7: only the owner sees who has access (ADR 0022, note of 25 December 2026).
  it("holders-owner: the owner gets the owner and every viewer, and not the organisation link", async () => {
    const { id, etag } = await shared();
    expect((await share(OWNER, id, etag, OTHER)).statusCode).toBe(200);
    const res = await holders(OWNER, id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      items: [
        { user: OWNER, relation: "owner" },
        { user: VIEWER, relation: "viewer" },
        { user: OTHER, relation: "viewer" },
      ],
    });
  });

  it("holders-after-unshare: someone whose share was taken away is no longer listed", async () => {
    const { id, etag } = await shared();
    expect((await unshare(id, VIEWER, { "if-match": etag, "idempotency-key": key() })).statusCode).toBe(200);
    expect((await holders(OWNER, id)).json()).toEqual({ items: [{ user: OWNER, relation: "owner" }] });
  });

  it("holders-refused: a viewer and a stranger get 403, an unknown example 404, and permissions is never asked", async () => {
    const { id } = await shared();
    const asked = rig.lists.length;
    for (const sub of [VIEWER, OTHER]) {
      const res = await holders(sub, id);
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: "forbidden" });
      expect(res.body).not.toContain(OWNER);
    }
    expect((await holders(OWNER, randomUUID())).statusCode).toBe(404);
    expect(rig.lists).toHaveLength(asked);
  });

  it("holders-pages: a cut-short list says so, and its token gets the rest", async () => {
    const { id } = await shared();
    rig.listAnswer = { status: 200, body: { items: [{ relation: "owner", user: `user:${OWNER}` }], nextPageToken: "a+b/c=&d" } };
    try {
      expect((await holders(OWNER, id)).json()).toEqual({ items: [{ user: OWNER, relation: "owner" }], nextPageToken: "a+b/c=&d" });
      await holders(OWNER, id, `?pageToken=${encodeURIComponent("a+b/c=&d")}`);
      expect(rig.lists.at(-1)?.get("pageToken")).toBe("a+b/c=&d");
      expect(rig.lists.at(-1)?.get("pageSize")).toBe("500");
      await holders(OWNER, id, "?pageSize=2");
      expect(rig.lists.at(-1)?.get("pageSize")).toBe("2");
      expect((await holders(OWNER, id, "?pageSize=501")).statusCode).toBe(400);
      expect(rig.lists.at(-1)?.get("object")).toBe(`${EXAMPLE_TYPE}:${id}`);
      rig.listAnswer = { status: 400, body: { code: "invalid-page-token", status: 400 } };
      const bad = await holders(OWNER, id, "?pageToken=forged");
      expect(bad.statusCode).toBe(400);
      expect(bad.json()).toMatchObject({ code: "invalid-page-token" });
    } finally {
      rig.listAnswer = undefined;
    }
  });

  it("holders-fails: when permissions can't answer the list is a retryable 503, never empty", async () => {
    const { id } = await shared();
    try {
      for (const status of [401, 403, 404, 500, 503]) {
        rig.listAnswer = { status, body: { code: "x", status } };
        const res = await holders(OWNER, id);
        expect(res.statusCode, String(status)).toBe(503);
        expect(res.json(), String(status)).toMatchObject({ code: "authz-unavailable", retryable: true });
      }
      const odd = [undefined, null, {}, { items: null }, { items: [{}] }, { items: [{ relation: "Owner", user: `user:${OWNER}` }] }, { items: [], nextPageToken: null }];
      for (const body of odd) {
        rig.listAnswer = { status: 200, body };
        const res = await holders(OWNER, id);
        expect(res.statusCode, JSON.stringify(body)).toBe(503);
        expect(res.json(), JSON.stringify(body)).toMatchObject({ code: "authz-unavailable", retryable: true });
      }
    } finally {
      rig.listAnswer = undefined;
    }
    expect((await holders(OWNER, id)).statusCode).toBe(200);
  });

  // Last in the file: any breaker the failures open reaches no later test. Each URL gets its own failure queue, armed only
  // when `allowed` is called, so the failure lands on the access check and not on the read check before it.
  it("access-fails-closed: when the access check cannot be made the read is a retryable 503, never false", async () => {
    const { id } = await shared();
    // The fake fails its next calls of any kind: answer calls until one succeeds, so no failure is left for the next URL.
    const drain = async () => {
      for (let i = 0; i < 200; i++) {
        const res = await fetch(`${rig.fake.url}/stores/store-test/check`, {
          method: "POST",
          headers: { authorization: "Bearer test-openfga-key", "content-type": "application/json" },
          body: JSON.stringify({ authorization_model_id: "model-test", tuple_key: { user: `user:${OWNER}`, relation: "can_read", object: `${EXAMPLE_TYPE}:${id}` } }),
        });
        if (res.ok) return;
      }
      throw new Error("the fake never stopped failing");
    };
    const original = rig.authz.allowed.bind(rig.authz);
    const spy = vi.spyOn(rig.authz, "allowed").mockImplementation((ctx, relation, objects) => {
      rig.fake.failNext(50, "503");
      return original(ctx, relation, objects);
    });
    try {
      for (const url of [`/v1/examples/${id}`, "/v1/examples"]) {
        spy.mockClear();
        const res = await app.inject({ method: "GET", url, headers: await as(OWNER) });
        expect(spy, url).toHaveBeenCalled();
        expect(res.statusCode, url).toBe(503);
        expect(res.json()).toMatchObject({ code: "authz-unavailable", retryable: true });
        await drain();
      }
    } finally {
      spy.mockRestore();
    }
  });
});
