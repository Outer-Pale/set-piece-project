import { fileURLToPath } from "node:url";
import { migrate, type Db } from "@outer-pale/chassis-db";
import { readOutbox, startTestPostgres, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXAMPLE_TYPE } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { linkTenants } from "../src/link-tenants.ts";
import { startAuthzRig, type AuthzRig } from "./authz-rig.ts";

const A = "44444444-4444-4444-8444-444444444444";
const B = "77777777-7777-4777-8777-777777777777";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

// Plan 2.5 (docs/designs/org-admin.md, "What 2.5 writes"): the examples made before the link existed get it once, each to
// its own organisation, and a second run changes nothing.
describe("linkTenants", () => {
  let pg: TestPostgres;
  let rig: AuthzRig;
  let db: Db<DB>;

  const q = (sql: string) => pg.admin(sql, "sample");
  /** An example as the release before this one left it: the column's default says it has no link. */
  const old = async (tenant: string, name: string) => {
    await q(`insert into examples (tenant_id, name) values ('${tenant}', '${name}')`);
    return q(`select id from examples where name = '${name}'`);
  };
  const state = () => q("select id || ' ' || version || ' ' || tenant_linked from examples order by id");
  const links = () => rig.grants.map((g) => ({ object: g["object"], relation: g["relation"], user: g["user"], version: g["version"] }));

  beforeAll(async () => {
    pg = await startTestPostgres({ services: ["sample"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "sample", settings, password: pg.password, serviceDir });
    rig = await startAuthzRig();
    db = openDb({ service: "sample", settings, password: pg.password, authz: rig.authz });
  }, 180_000);
  afterAll(async () => {
    await db?.destroy();
    await rig?.stop();
    await pg?.stop();
  }, 60_000);

  it("links every old example to its own organisation, and a second run changes nothing", async () => {
    const a1 = await old(A, "a1");
    const a2 = await old(A, "a2");
    const b1 = await old(B, "b1");

    expect(await linkTenants(db, [A, B])).toBe(3);
    const expected = [[a1, A], [a2, A], [b1, B]].map(([id, t]) => ({ object: `${EXAMPLE_TYPE}:${id}`, relation: "tenant", user: `tenant:${t}`, version: 2 }));
    expect(links()).toHaveLength(3);
    expect(links()).toEqual(expect.arrayContaining(expected));
    const outbox = await readOutbox(pg, "sample");
    for (const [id, name, tenant] of [[a1, "a1", A], [a2, "a2", A], [b1, "b1", B]] as const) {
      const rows = outbox.filter((r) => r.aggregateid === id);
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.kind === "event")).toMatchObject({ type: "sample.example.changed.v1", ce_authid: "svc:sample", payload: { id, name, version: 2 } });
      expect(rows.find((r) => r.kind === "command")).toMatchObject({ topic: "cmd.permissions", payload: { relation: "tenant", user: `tenant:${tenant}` } });
    }

    const before = await state();
    expect(before.split("\n").every((l) => l.endsWith(" 2 true"))).toBe(true);
    expect(await linkTenants(db, [A, B])).toBe(0);
    expect(await state()).toBe(before);
    expect((await readOutbox(pg, "sample")).length).toBe(outbox.length);
    expect(links()).toHaveLength(3);
  });

  it("two runs at once, over more than one page of examples, link each example once", async () => {
    await q(`insert into examples (tenant_id, name) select '${A}', 'many-' || g from generate_series(1, 120) g`);
    const sent = links().length;
    const [x, y] = await Promise.all([linkTenants(db, [A]), linkTenants(db, [A])]);
    expect(x + y).toBe(120);
    expect(links().length - sent).toBe(120);
    expect(await q("select count(*) from examples where not tenant_linked or version <> 2")).toBe("0");
  }, 60_000);
});
