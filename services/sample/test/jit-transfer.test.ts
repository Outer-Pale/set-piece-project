import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import { mintInternalToken, startTestJwks, startTestPostgres, TEST_ISSUER, type TestJwks, type TestPostgres } from "@outer-pale/chassis-testing";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EXAMPLE_TYPE } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { routes } from "../src/routes/index.ts";
import { startAuthzRig, type AuthzRig } from "./authz-rig.ts";

const TENANT = "77777777-7777-4777-8777-777777777777";
const ELSEWHERE = "66666666-6666-4666-8666-666666666666";
const ADMIN = "11111111-1111-4111-8111-111111111111";
const OTHER_ADMIN = "22222222-2222-4222-8222-222222222222";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));
/** The advisory lock that holds a transfer between its revoke and its change. */
const HOLD = 311;

interface Item {
  id: string;
  type: string;
  name: string;
  version: number;
}
interface Page {
  items: Item[];
  nextPageToken?: string;
}

// Plan 3.11: listing and transferring what someone owns while other things happen: a transfer that fails between two pages,
// a rename in the middle of a transfer, a key used twice, and another organisation's admin.
describe("jit transfer", { timeout: 60_000 }, () => {
  let jwks: TestJwks;
  let pg: TestPostgres;
  let rig: AuthzRig;
  let db: Db<DB>;
  let app: Awaited<ReturnType<typeof http>>;
  let olive: string;
  let bob: string;

  const as = async (sub: string, extra: Record<string, string> = {}, tenant = TENANT) => ({
    "x-chassis-internal-token": await mintInternalToken({ aud: "sample", tenant, sub, scope: "two-step" }, { jwks }),
    ...extra,
  });
  const key = () => `transfer-${randomUUID()}`;
  const objectOf = (id: string) => `${EXAMPLE_TYPE}:${id}`;
  const example = async (owner: string, name = "minutes") => {
    const res = await app.inject({ method: "POST", url: "/v1/examples", headers: await as(owner, { "idempotency-key": key() }), payload: { name } });
    expect(res.statusCode, res.body).toBe(201);
    const { id } = res.json<{ id: string }>();
    rig.fake.allow(`user:${ADMIN}`, "can_transfer", objectOf(id));
    return id;
  };
  /** `count` examples of `owner`'s, in the order permissions lists them. */
  const examplesOf = async (owner: string, count: number) => {
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) ids.push(await example(owner, `n${i}`));
    return ids.sort();
  };
  const page = async (person: string, query: Record<string, string> = {}, who = ADMIN, tenant = TENANT): Promise<Page> => {
    const res = await app.inject({ method: "GET", url: `/v1/owners/${person}/examples`, headers: await as(who, {}, tenant), query });
    expect(res.statusCode, res.body).toBe(200);
    return res.json<Page>();
  };
  const transfer = async (id: string, from: string, to: string, { version = 1, who = ADMIN, idem = key(), tenant = TENANT } = {}) =>
    app.inject({
      method: "POST",
      url: `/v1/examples/${id}/transfer`,
      headers: await as(who, { "if-match": `"${version}"`, "idempotency-key": idem }, tenant),
      payload: { from, to },
    });
  const statusOfRead = async (id: string, who: string) => (await app.inject({ method: "GET", url: `/v1/examples/${id}`, headers: await as(who) })).statusCode;

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["sample"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "sample", settings, password: pg.password, serviceDir });
    rig = await startAuthzRig();
    rig.fake.allow(`user:${ADMIN}`, "can_transfer_examples", `tenant:${TENANT}`);
    rig.fake.allow(`user:${OTHER_ADMIN}`, "can_transfer_examples", `tenant:${ELSEWHERE}`);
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

  it("jit-owned-failed-between-pages: an item whose transfer fails after the first page was read is still on a later page", async () => {
    const ids = await examplesOf(olive, 4);
    const first = await page(olive, { pageSize: "2" });
    expect(first.items.map((i) => i.id)).toEqual(ids.slice(0, 2));
    expect(first.nextPageToken).toBeTypeOf("string");

    // permissions refuses the revoke, so olive still owns the item, and nothing the admin has read so far named it.
    rig.revokeStatus = 503;
    try {
      expect((await transfer(ids[3]!, olive, bob)).statusCode).toBe(503);
    } finally {
      rig.revokeStatus = 204;
    }
    expect(await statusOfRead(ids[3]!, olive)).toBe(200);

    const seen = first.items.map((i) => i.id);
    let pageToken = first.nextPageToken;
    for (let i = 0; pageToken !== undefined && i < 10; i += 1) {
      const next = await page(olive, { pageSize: "2", pageToken });
      seen.push(...next.items.map((item) => item.id));
      pageToken = next.nextPageToken;
    }
    expect(pageToken).toBeUndefined();
    expect([...new Set(seen)].sort()).toEqual(ids);
  });

  it("jit-owned-deleted-page: a page of nothing but deleted items still says that more follow", async () => {
    const ids = await examplesOf(olive, 4);
    for (const id of ids.slice(0, 2)) {
      const gone = await app.inject({ method: "DELETE", url: `/v1/examples/${id}`, headers: await as(olive, { "if-match": '"1"' }) });
      expect(gone.statusCode, gone.body).toBe(200);
    }
    const first = await page(olive, { pageSize: "2" });
    expect(first.nextPageToken).toBeTypeOf("string");
    const second = await page(olive, { pageSize: "2", pageToken: first.nextPageToken! });
    expect([...first.items, ...second.items].map((i) => i.id)).toEqual(ids.slice(2));
    expect(second).not.toHaveProperty("nextPageToken");
  });

  it("jit-transfer-other-organisation: an admin of another organisation can't list, or finish a stopped transfer of, an item here", async () => {
    const [whole, stopped] = (await examplesOf(olive, 2)) as [string, string];
    await pg.admin(`update examples set transfer_from = '${olive}' where id = '${stopped}'`, "sample");
    // Even if OpenFGA said yes, the rows are another organisation's.
    for (const id of [whole, stopped]) rig.fake.allow(`user:${OTHER_ADMIN}`, "can_transfer", objectOf(id));

    expect((await page(olive, {}, OTHER_ADMIN, ELSEWHERE)).items).toEqual([]);
    for (const id of [whole, stopped]) {
      const res = await transfer(id, olive, bob, { who: OTHER_ADMIN, tenant: ELSEWHERE });
      expect(res.statusCode, res.body).toBe(404);
      expect(rig.revokes.filter((r) => r.object === objectOf(id))).toEqual([]);
      expect(rig.grants.filter((g) => g.object === objectOf(id) && g.user === `user:${bob}`)).toEqual([]);
    }
    expect((await page(olive)).items.map((i) => i.id).sort()).toEqual([whole, stopped].sort());
  });

  it("jit-transfer-rename-between: a rename that lands between the revoke and the change leaves the item on the old owner's list, to transfer again", async () => {
    const id = await example(olive);
    // Holds only the transfer's last update of this example: by then transfer_from is stored and the revoke has been sent.
    await pg.admin(
      `create function hold_the_change() returns trigger language plpgsql as $$ begin
         if exists (select 1 from examples where id = '${id}' and transfer_from is not null) then perform pg_advisory_xact_lock(${HOLD}); end if;
         return null; end $$`,
      "sample",
    );
    await pg.admin("create trigger hold_change before update on examples for each statement execute function hold_the_change()", "sample");
    try {
      let running: ReturnType<typeof transfer> | undefined;
      await db.tx({ caller: { tenant: TENANT } }, async (trx) => {
        await sql`select pg_advisory_xact_lock(${sql.lit(HOLD)})`.execute(trx);
        running = transfer(id, olive, bob);
        await expect.poll(() => pg.admin(`select count(*) from pg_locks where locktype = 'advisory' and objid = ${HOLD} and not granted`, "sample"), { timeout: 8_000, interval: 100 }).toBe("1");
        expect(rig.revokes.filter((r) => r.object === objectOf(id))).toHaveLength(1);
        // Olive's rename was allowed before the revoke, and is stored now.
        const renamed = await trx.updateTable("examples").set({ name: "renamed", version: 2 }).where("id", "=", id).where("version", "=", "1").executeTakeFirst();
        expect(Number(renamed.numUpdatedRows)).toBe(1);
      });
      const res = await running!;
      expect(res.statusCode, res.body).toBe(412);
    } finally {
      await pg.admin("drop trigger hold_change on examples", "sample");
      await pg.admin("drop function hold_the_change()", "sample");
    }

    expect((await page(olive)).items).toEqual([{ id, type: "example", name: "renamed", version: 2 }]);
    expect(await statusOfRead(id, bob)).toBe(403);
    const again = await transfer(id, olive, bob, { version: 2 });
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json()).toEqual({ id, version: 3 });
    expect((await page(olive)).items).toEqual([]);
    expect((await page(bob)).items).toEqual([{ id, type: "example", name: "renamed", version: 3 }]);
  });

  it("jit-transfer-key-reused: a refused try leaves its key free, and a key that moved one item never answers for another item or owner", async () => {
    const [one, two] = (await examplesOf(olive, 2)) as [string, string];
    const idem = key();
    expect((await transfer(one, olive, bob, { version: 7, idem })).statusCode).toBe(412);
    expect((await transfer(one, olive, ADMIN, { idem })).statusCode).toBe(400);
    const moved = await transfer(one, olive, bob, { idem });
    expect(moved.statusCode, moved.body).toBe(200);

    for (const res of [await transfer(two, olive, bob, { idem }), await transfer(one, olive, randomUUID(), { idem })]) {
      expect(res.statusCode, res.body).toBe(422);
      expect(res.json()).toMatchObject({ code: "idempotency-key-reused" });
    }
    expect((await page(olive)).items.map((i) => i.id)).toEqual([two]);
    expect(await statusOfRead(two, olive)).toBe(200);
    expect((await page(bob)).items.map((i) => i.id)).toEqual([one]);
  });

  it("jit-transfer-same-key-at-once: the same call sent again while the first runs moves the item once, and then answers as moved", async () => {
    const id = await example(olive);
    const idem = key();
    const answers = await Promise.all([transfer(id, olive, bob, { idem }), transfer(id, olive, bob, { idem })]);
    // The twin may be told to try again, never that the item is gone, somebody else's, or that the service broke.
    for (const res of answers) expect([200, 409, 412, 503], res.body).toContain(res.statusCode);
    for (const res of answers.filter((r) => r.statusCode === 409)) expect(res.json()).toMatchObject({ code: "idempotency-in-progress", retryable: true });
    for (const res of answers.filter((r) => r.statusCode === 503)) expect(res.json()).toMatchObject({ code: "authz-unavailable", retryable: true });
    expect(answers.some((r) => r.statusCode === 200)).toBe(true);

    const repeat = await transfer(id, olive, bob, { idem });
    expect(repeat.statusCode, repeat.body).toBe(200);
    expect(repeat.json()).toEqual({ id, version: 2 });
    expect(rig.grants.filter((g) => g.object === objectOf(id) && g.user === `user:${bob}`)).toHaveLength(1);
    expect((await page(olive)).items).toEqual([]);
    expect((await page(bob)).items.map((i) => i.id)).toEqual([id]);
  });
});
