import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import { mintInternalToken, readOutbox, startTestJwks, startTestPostgres, TEST_ISSUER, type TestJwks, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EXAMPLE_TYPE } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { routes } from "../src/routes/index.ts";
import { startAuthzRig, type AuthzRig } from "./authz-rig.ts";

const TENANT = "77777777-7777-4777-8777-777777777777";
const ELSEWHERE = "66666666-6666-4666-8666-666666666666";
const ADMIN = "11111111-1111-4111-8111-111111111111";
const VIEWER = "99999999-9999-4999-8999-999999999999";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

// Plan 3.11: an organisation admin lists what someone owns and gives it to a colleague, without ever being able to open it.
// OpenFGA is a fake that knows only the tuples the stub permissions writes and removes, and the admin's, set here.
describe("transfer", () => {
  let jwks: TestJwks;
  let pg: TestPostgres;
  let rig: AuthzRig;
  let db: Db<DB>;
  let app: Awaited<ReturnType<typeof http>>;
  let olive: string;
  let bob: string;

  /** In a session that used two-step sign-in, unless `scope` says otherwise. */
  const as = async (sub: string, extra: Record<string, string> = {}, tenant = TENANT, scope = "openid two-step") => ({
    "x-chassis-internal-token": await mintInternalToken({ aud: "sample", tenant, sub, scope }, { jwks }),
    ...extra,
  });
  const key = () => `transfer-${randomUUID()}`;
  /** An example of `owner`'s, linked to the organisation unless told otherwise. */
  const example = async (owner: string, name = "minutes", linked = true) => {
    const res = await app.inject({ method: "POST", url: "/v1/examples", headers: await as(owner, { "idempotency-key": key() }), payload: { name } });
    expect(res.statusCode).toBe(201);
    const { id } = res.json<{ id: string }>();
    if (linked) rig.fake.allow(`user:${ADMIN}`, "can_transfer", `${EXAMPLE_TYPE}:${id}`);
    return id;
  };
  const list = async (person: string, query: Record<string, string> = {}, who = ADMIN, tenant = TENANT) =>
    app.inject({ method: "GET", url: `/v1/owners/${person}/examples`, headers: await as(who, {}, tenant), query });
  const owned = async (person: string) => {
    const res = await list(person);
    expect(res.statusCode, res.body).toBe(200);
    return res.json<{ items: { id: string; type: string; name: string; version: number }[]; nextPageToken?: string }>();
  };
  const transfer = async (id: string, from: string, to: string, { version = 1, who = ADMIN, idem = key() } = {}) =>
    app.inject({
      method: "POST",
      url: `/v1/examples/${id}/transfer`,
      headers: await as(who, { "if-match": `"${version}"`, "idempotency-key": idem }),
      payload: { from, to },
    });
  const rename = async (id: string, who: string, version: number) =>
    app.inject({ method: "PATCH", url: `/v1/examples/${id}`, headers: await as(who, { "if-match": `"${version}"` }), payload: { name: "renamed" } });
  const read = async (id: string, who: string) => app.inject({ method: "GET", url: `/v1/examples/${id}`, headers: await as(who) });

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
  beforeEach(() => {
    olive = randomUUID();
    bob = randomUUID();
  });

  it("transfer-two-step: an admin whose session used a password alone may neither list nor transfer, and is told why; nobody else is", async () => {
    const id = await example(olive);
    const ask = async (who: string) => [
      await app.inject({ method: "GET", url: `/v1/owners/${olive}/examples`, headers: await as(who, {}, TENANT, "openid") }),
      await app.inject({ method: "POST", url: `/v1/examples/${id}/transfer`, headers: await as(who, { "if-match": '"1"', "idempotency-key": key() }, TENANT, "openid"), payload: { from: olive, to: bob } }),
    ];
    for (const [who, code] of [[ADMIN, "two-step-needed"], [olive, "forbidden"]] as const) {
      for (const res of await ask(who)) expect([res.statusCode, res.json<{ code: string }>().code]).toEqual([403, code]);
    }
    expect((await owned(olive)).items).toEqual([{ id, type: "example", name: "minutes", version: 1 }]);
  });

  it("transfer-moves: the new owner can change and share, the old one can do nothing, a viewer keeps reading, and the admin still can't open it", async () => {
    const id = await example(olive);
    const shared = await app.inject({ method: "POST", url: `/v1/examples/${id}/viewers`, headers: await as(olive, { "if-match": '"1"', "idempotency-key": key() }), payload: { user: VIEWER } });
    expect(shared.statusCode).toBe(200);
    expect((await owned(olive)).items).toEqual([{ id, type: "example", name: "minutes", version: 2 }]);

    const res = await transfer(id, olive, bob, { version: 2 });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ id, version: 3 });
    expect(res.headers.etag).toBe('"3"');

    expect((await read(id, bob)).json()).toMatchObject({ name: "minutes", access: { change: true, share: true } });
    expect((await rename(id, bob, 3)).statusCode).toBe(200);
    expect((await read(id, olive)).statusCode).toBe(403);
    expect((await rename(id, olive, 4)).statusCode).toBe(403);
    expect((await read(id, VIEWER)).statusCode).toBe(200);
    expect((await read(id, ADMIN)).statusCode).toBe(403);
    expect((await owned(olive)).items).toEqual([]);
    expect((await owned(bob)).items.map((i) => i.id)).toEqual([id]);
  });

  it("transfer-recorded: the revoke and the grant name the admin, and the change is one event", async () => {
    const id = await example(olive);
    expect((await transfer(id, olive, bob)).statusCode).toBe(200);
    const object = `${EXAMPLE_TYPE}:${id}`;
    const actor = { type: "app_user", id: ADMIN };
    expect(rig.revokes.filter((r) => r.object === object)).toEqual([expect.objectContaining({ relation: "owner", user: `user:${olive}`, version: 2, actor, onBehalfOf: ADMIN })]);
    expect(rig.grants).toContainEqual(expect.objectContaining({ object, relation: "owner", user: `user:${bob}`, version: 2, actor, onBehalfOf: ADMIN }));
    const rows = (await readOutbox(pg, "sample")).filter((r) => r.aggregateid === id && r.ce_authid === ADMIN);
    expect(rows.map((r) => r.type).sort()).toEqual(["permissions.grant.v1", "sample.example.changed.v1"]);
  });

  it("transfer-admins-only: a member, the owner and an admin of another organisation are refused, audited, and learn nothing", async () => {
    const id = await example(olive);
    const lists = rig.lists.length;
    for (const who of [VIEWER, olive]) {
      expect((await list(olive, {}, who)).statusCode).toBe(403);
      expect((await transfer(id, olive, bob, { who })).statusCode).toBe(403);
      expect((await transfer(randomUUID(), olive, bob, { who })).statusCode).toBe(403);
    }
    expect((await list(olive, {}, ADMIN, ELSEWHERE)).statusCode).toBe(403);
    expect(rig.lists).toHaveLength(lists);
    const refusals = (await readOutbox(pg, "sample")).filter((r) => r.type === "sample.audit.refusal.v1" && r.ce_authid === olive);
    expect(refusals.map((r) => r.payload)).toEqual([{ action: "can_transfer_examples", object: `tenant:${TENANT}`, reason: "denied" }]);
  });

  it("transfer-to-yourself: an admin can't take an example, someone else's or an unfinished one", async () => {
    const id = await example(olive);
    const res = await transfer(id, olive, ADMIN);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "new-owner-is-you", retryable: false });
    expect(rig.revokes.filter((r) => r.object === `${EXAMPLE_TYPE}:${id}`)).toEqual([]);
    expect((await read(id, ADMIN)).statusCode).toBe(403);
  });

  it("transfer-own: an admin can give away what they own", async () => {
    const id = await example(ADMIN);
    expect((await transfer(id, ADMIN, bob)).statusCode).toBe(200);
    expect((await read(id, ADMIN)).statusCode).toBe(403);
    expect((await read(id, bob)).statusCode).toBe(200);
  });

  it("transfer-new-owner-not-active: someone with no active account is refused and nothing moves; no answer from people is a retryable 503", async () => {
    const id = await example(olive);
    rig.strangers.add(bob);
    const res = await transfer(id, olive, bob);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "new-owner-not-active", retryable: false });
    rig.peopleAnswer = { status: 503, body: { code: "unavailable", retryable: true } };
    try {
      const down = await transfer(id, olive, randomUUID());
      expect(down.statusCode).toBe(503);
      expect(down.json()).toMatchObject({ code: "unavailable", retryable: true });
    } finally {
      rig.peopleAnswer = undefined;
    }
    expect((await rename(id, olive, 1)).statusCode).toBe(200);
  });

  it("transfer-repeat: asked again with a new key and the old version, it answers as moved and sends nothing", async () => {
    const id = await example(olive);
    const idem = key();
    const first = await transfer(id, olive, bob, { idem });
    const sent = [rig.grants.length, rig.revokes.length];
    for (const res of [await transfer(id, olive, bob, { idem }), await transfer(id, olive, bob)]) {
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toEqual(first.json());
    }
    expect([rig.grants.length, rig.revokes.length]).toEqual(sent);
  });

  it("transfer-gone: a deleted example is a 404, and one somebody else has by now a 409 of its own", async () => {
    const id = await example(olive);
    expect((await transfer(id, olive, bob)).statusCode).toBe(200);
    const res = await transfer(id, olive, randomUUID(), { version: 2 });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "not-the-owner", retryable: false });
    expect((await app.inject({ method: "DELETE", url: `/v1/examples/${id}`, headers: await as(bob, { "if-match": '"2"' }) })).statusCode).toBe(200);
    expect((await transfer(id, bob, olive, { version: 2 })).statusCode).toBe(404);
    // permissions still holds the grant on a deleted example; the list leaves it out.
    expect(await owned(bob)).toEqual({ items: [] });
  });

  it("transfer-not-linked: an example with no link to the organisation is listed, and says so in its own code", async () => {
    const id = await example(olive, "old", false);
    expect((await owned(olive)).items.map((i) => i.id)).toEqual([id]);
    const res = await transfer(id, olive, bob);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "not-linked", retryable: true });
  });

  it("transfer-stale: an old version gets 412 and a missing one 428, before anything is taken away", async () => {
    const id = await example(olive);
    expect((await rename(id, olive, 1)).statusCode).toBe(200);
    expect((await transfer(id, olive, bob)).statusCode).toBe(412);
    const none = await app.inject({ method: "POST", url: `/v1/examples/${id}/transfer`, headers: await as(ADMIN, { "idempotency-key": key() }), payload: { from: olive, to: bob } });
    expect(none.statusCode).toBe(428);
    expect((await rename(id, olive, 2)).statusCode).toBe(200);
  });

  it("transfer-revoke-fails: when permissions can't take the ownership away nothing moves, and the next try works", async () => {
    const id = await example(olive);
    rig.revokeStatus = 503;
    try {
      const res = await transfer(id, olive, bob);
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ retryable: true });
    } finally {
      rig.revokeStatus = 204;
    }
    expect((await rename(id, olive, 1)).statusCode).toBe(200);
    expect((await owned(olive)).items).toEqual([{ id, type: "example", name: "renamed", version: 2 }]);
    expect((await transfer(id, olive, bob, { version: 2 })).statusCode).toBe(200);
    expect((await owned(olive)).items).toEqual([]);
  });

  it.each([["the same new owner", false], ["somebody else", true]])("transfer-stopped-half-way: an example left with no owner stays on the old owner's list, and can go to %s", async (_who, another) => {
    const id = await example(olive);
    // The ownership is taken away, then the change can't be stored.
    await pg.admin(`create function stop_the_change() returns trigger language plpgsql as $$ begin if new.version > old.version then raise exception 'stopped'; end if; return new; end $$`, "sample");
    await pg.admin("create trigger stop_change before update on examples for each row execute function stop_the_change()", "sample");
    try {
      expect((await transfer(id, olive, bob)).statusCode).toBe(500);
    } finally {
      await pg.admin("drop trigger stop_change on examples", "sample");
      await pg.admin("drop function stop_the_change()", "sample");
    }
    expect((await read(id, olive)).statusCode).toBe(403);
    expect((await read(id, bob)).statusCode).toBe(403);
    expect((await owned(olive)).items).toEqual([{ id, type: "example", name: "minutes", version: 1 }]);
    expect((await transfer(id, olive, ADMIN)).statusCode).toBe(400);
    // Asked as if it were somebody else's, it is not theirs: waiting would not make it so.
    expect((await transfer(id, bob, randomUUID())).json()).toMatchObject({ code: "not-the-owner", retryable: false });

    const to = another ? randomUUID() : bob;
    expect((await transfer(id, olive, to)).statusCode).toBe(200);
    expect((await rename(id, to, 2)).statusCode).toBe(200);
    expect((await owned(olive)).items).toEqual([]);
  });

  it("transfer-two-at-once: two admins' transfers of one example leave one owner", async () => {
    const id = await example(olive);
    const cat = randomUUID();
    const answers = await Promise.all([transfer(id, olive, bob), transfer(id, olive, cat)]);
    expect(answers.filter((r) => r.statusCode === 200)).toHaveLength(1);
    const owners = [(await owned(bob)).items.length, (await owned(cat)).items.length, (await owned(olive)).items.length];
    expect(owners.reduce((a, b) => a + b)).toBe(1);
    expect(owners[2]).toBe(0);
  });

  it("owned-pages: the pages hold everything, and an unfinished transfer again on the last one", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) ids.push(await example(olive, `n${i}`));
    await example(bob);
    await pg.admin(`update examples set transfer_from = '${olive}' where id = '${ids[0]}'`, "sample");
    const seen: string[] = [];
    let pageToken: string | undefined;
    let pages = 0;
    do {
      const res = await list(olive, { pageSize: "2", ...(pageToken === undefined ? {} : { pageToken }) });
      expect(res.statusCode, res.body).toBe(200);
      const page = res.json<{ items: { id: string }[]; nextPageToken?: string }>();
      seen.push(...page.items.map((i) => i.id));
      pageToken = page.nextPageToken;
      pages += 1;
    } while (pageToken !== undefined && pages < 10);
    expect(pages).toBe(3);
    expect([...new Set(seen)].sort()).toEqual([...ids].sort());
    // Marked after its page was read, it would still be here.
    expect(seen.slice(4)).toContain(ids[0]);
  });

  it("owned-fails: when permissions can't answer, the list is a retryable 503 and never empty", async () => {
    await example(olive);
    for (const answer of [{ status: 503, body: { code: "unavailable" } }, { status: 200, body: { items: [{ id: "x" }] } }]) {
      rig.listAnswer = answer;
      try {
        const res = await list(olive);
        expect(res.statusCode).toBe(503);
        expect(res.json()).toMatchObject({ code: "authz-unavailable", retryable: true });
      } finally {
        rig.listAnswer = undefined;
      }
    }
  });
});
