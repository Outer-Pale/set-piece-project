import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import { mintInternalToken, readOutbox, startTestJwks, startTestPostgres, TEST_ISSUER, type TestJwks, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { EXAMPLE_TYPE, openAuthz } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { linkTenants } from "../src/link-tenants.ts";
import { routes } from "../src/routes/index.ts";
import { startAuthzRig, type AuthzRig } from "./authz-rig.ts";

const A = "44444444-4444-4444-8444-444444444444";
const B = "77777777-7777-4777-8777-777777777777";
const OWNER = "55555555-5555-4555-8555-555555555555";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

// Plan 2.5 (docs/designs/org-admin.md, "What 2.5 writes"): the back-fill beside other writers, an older release and an outage.
describe("linkTenants beside other writers", { timeout: 60_000 }, () => {
  let pg: TestPostgres;
  let jwks: TestJwks;
  let rig: AuthzRig;
  let db: Db<DB>;
  const settings = () => ({ host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 });

  const q = (sql: string) => pg.admin(sql, "sample");
  /** An example as an older release wrote it: `tenant_linked` is not named, so the column's default applies. */
  const old = async (tenant: string, name: string, version = 1) => {
    await q(`insert into examples (tenant_id, name, version) values ('${tenant}', '${name}', ${version})`);
    return q(`select id from examples where name = '${name}'`);
  };
  const row = (id: string) => q(`select name || ' ' || version || ' ' || tenant_linked from examples where id = '${id}'`);
  const outbox = async (id: string) => (await readOutbox(pg, "sample")).filter((r) => r.aggregateid === id);
  const commands = async (id: string) => (await outbox(id)).filter((r) => r.kind === "command");
  const direct = (id: string) => rig.grants.filter((g) => g["object"] === `${EXAMPLE_TYPE}:${id}` && g["relation"] === "tenant");

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["sample"] });
    await migrate({ service: "sample", settings: settings(), password: pg.password, serviceDir });
  }, 180_000);
  afterAll(async () => {
    await jwks?.close();
    await pg?.stop();
  }, 60_000);
  beforeEach(async () => {
    await q("delete from examples");
    rig = await startAuthzRig();
    db = openDb({ service: "sample", settings: settings(), password: pg.password, authz: rig.authz });
  });
  afterEach(async () => {
    await db?.destroy();
    await rig?.stop();
  });

  it("jit-rollback: examples an older release makes after a rollback are linked at the next run, and one it edited is not linked again", async () => {
    const linked = await old(A, "linked-before-rollback");
    expect(await linkTenants(db, [A])).toBe(1);

    // The older release runs again: it renames the linked example without knowing the column, and makes one that has since been changed four times.
    await q(`update examples set name = 'edited-by-older', version = version + 1 where id = '${linked}'`);
    const made = await old(A, "made-by-older", 5);

    expect(await linkTenants(db, [A])).toBe(1);
    expect(await row(made)).toBe("made-by-older 6 true");
    // The grant carries the example's own version, which permissions orders grants and revokes by.
    expect(direct(made)).toEqual([expect.objectContaining({ user: `tenant:${A}`, version: 6 })]);
    expect((await commands(made)).map((c) => c.payload)).toEqual([expect.objectContaining({ relation: "tenant", user: `tenant:${A}`, version: 6 })]);
    expect(await row(linked)).toBe("edited-by-older 3 true");
    expect(direct(linked)).toHaveLength(1);
    expect(await commands(linked)).toHaveLength(1);
  });

  it("jit-concurrent: an example renamed under the back-fill keeps its new name and is still linked; one deleted under it is left alone; the rest are linked", async () => {
    const renamed = await old(A, "stale-name");
    const deleted = await old(A, "to-delete");
    const last = await old(A, "last");

    // Someone writes right after the back-fill has read its first page and before it changes any row.
    let first = true;
    const racing = new Proxy(db, {
      get(target, property) {
        if (property !== "tx") {
          const value: unknown = Reflect.get(target, property, target);
          return typeof value === "function" ? (value.bind(target) as unknown) : value;
        }
        return async (...args: Parameters<typeof target.tx>) => {
          const result = await target.tx(...args);
          if (first) {
            first = false;
            await q(`update examples set name = 'fresh-name', version = version + 1 where id = '${renamed}'`);
            await q(`delete from examples where id = '${deleted}'`);
          }
          return result;
        };
      },
    }) as Db<DB>;

    expect(await linkTenants(racing, [A])).toBe(2);
    expect(await row(renamed)).toBe("fresh-name 3 true");
    // The changed event is state: the old name in it would undo the rename for every consumer.
    const events = (await outbox(renamed)).filter((r) => r.kind === "event");
    expect(events.map((e) => e.payload)).toEqual([{ id: renamed, name: "fresh-name", version: 3 }]);
    expect(direct(renamed)).toEqual([expect.objectContaining({ user: `tenant:${A}`, version: 3 })]);
    expect(await outbox(deleted)).toHaveLength(0);
    expect(direct(deleted)).toHaveLength(0);
    expect(await row(last)).toBe("last 2 true");
    expect(direct(last)).toHaveLength(1);
  });

  it("jit-outage: with permissions and edge-auth down every example still gets its command, in its own organisation, and a later run sends nothing twice", async () => {
    const a = await old(A, "outage-a");
    const b = await old(B, "outage-b");
    // Port 1 refuses: neither the service token nor the direct grant can be made.
    const authz = openAuthz({
      settings: { url: rig.fake.url, storeId: "store-test", modelId: "model-test" },
      permissionsUrl: "http://127.0.0.1:1",
      peopleUrl: "http://127.0.0.1:1",
      edgeAuthUrl: "http://127.0.0.1:1",
      key: "test-openfga-key",
      clientSecret: "test-client-secret",
      logger: createChassisLogger({ service: "sample", write: () => undefined }),
    });
    const cut = openDb({ service: "sample", settings: settings(), password: pg.password, authz });
    try {
      expect(await linkTenants(cut, [A, B])).toBe(2);
    } finally {
      await cut.destroy();
    }
    expect(rig.grants).toHaveLength(0);
    // The mark says "linked", so the command must be there to carry it, with the tenant permissions compares the link with.
    for (const [id, tenant] of [[a, A], [b, B]] as const) {
      expect(await row(id)).toMatch(/ 2 true$/);
      const sent = await commands(id);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        topic: "cmd.permissions",
        ce_tenantid: tenant,
        payload: { object: `${EXAMPLE_TYPE}:${id}`, relation: "tenant", user: `tenant:${tenant}`, version: 2 },
      });
    }

    expect(await linkTenants(db, [A, B])).toBe(0);
    expect(await commands(a)).toHaveLength(1);
    expect(await commands(b)).toHaveLength(1);
  });

  it("jit-person-after: after the back-fill the owner's old version conflicts once, the new one works, and a retried create replays without a second link", async () => {
    const app = await http({
      routes,
      logger: createChassisLogger({ service: "sample", write: () => undefined }),
      auth: { audience: "sample", issuer: TEST_ISSUER, jwksUrl: jwks.url },
      lifecycle: createLifecycle(),
      db: createIdempotencyStore(db),
    });
    try {
      const token = await mintInternalToken({ aud: "sample", tenant: A, sub: OWNER }, { jwks });
      const as = (extra: Record<string, string> = {}) => ({ "x-chassis-internal-token": token, ...extra });
      const create = () =>
        app.inject({ method: "POST", url: "/v1/examples", headers: as({ "idempotency-key": "jit-person-after-0123456789" }), payload: { name: "mine" } });
      const created = await create();
      expect(created.statusCode).toBe(201);
      const { id } = created.json() as { id: string };
      // Its owner made it with the older release: owned, and not marked as linked.
      await q(`update examples set tenant_linked = false where id = '${id}'`);
      expect(await linkTenants(db, [A])).toBe(1);
      const sent = (await commands(id)).length;
      const grants = rig.grants.length;

      const replay = await create();
      expect(replay.statusCode).toBe(201);
      expect(replay.json()).toEqual(created.json());
      expect(await q("select count(*) from examples")).toBe("1");
      expect(await commands(id)).toHaveLength(sent);
      expect(rig.grants).toHaveLength(grants);

      const rename = (version: number) =>
        app.inject({ method: "PATCH", url: `/v1/examples/${id}`, headers: as({ "if-match": `"${version}"` }), payload: { name: "renamed" } });
      expect((await rename(1)).statusCode).toBe(412);
      const read = await app.inject({ method: "GET", url: `/v1/examples/${id}`, headers: as() });
      expect(read.statusCode).toBe(200);
      expect(read.json()).toEqual({ id, name: "mine", version: 2, access: { change: true, share: true } });
      expect((await rename(2)).statusCode).toBe(200);
      expect(await row(id)).toBe("renamed 3 true");
    } finally {
      await app.close();
    }
  });
});
