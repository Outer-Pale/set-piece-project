import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, etagVersion, person, psql, startStack, TENANT_A, useTwoSteps, within, type Person, type Stack } from "./harness.ts";
import { ON_HOST } from "./target.ts";

// Plan 3.11 (docs/designs/org-admin.md, "Transferring an item"): under the real model and the real permissions, an admin of the
// organisation gives someone's example to a colleague, without ever being able to open it.
describe("authz: an admin transfers an example", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });

  it("transfer-by-admin: the new owner can rename and share, the old one can't, and permissions' events name the admin", async (ctx) => {
    if (ON_HOST && process.env.FIRST_ADMIN !== "test-dev") return ctx.skip();
    onTestFailed(() => dump(s));
    const ada = person(TENANT_A);
    const bob = person(TENANT_A);
    // The host has two people, and its admin is the first (FIRST_ADMIN): there she gives away her own.
    const olive = ON_HOST ? ada : person(TENANT_A);
    if (!ON_HOST) {
      const token = await s.serviceToken({ sub: "svc:people", aud: "permissions", tenant: TENANT_A.id });
      const admin = { object: `tenant:${TENANT_A.id}`, relation: "admin", user: `user:${ada.sub}`, version: 1 };
      expect((await s.callPermissions(token, "POST", "/v1/grants", admin)).status).toBe(204);
    }
    const created = await s.create(olive, "to hand over");
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id } = created.body as { id: string };
    const object = `sample_example:${id}`;
    expect(await within(10_000, async () => psql("permissions", `select op from relationship_version where object = '${object}' and relation = 'tenant'`) === "grant")).toBe(true);

    const owned = async (who: Person, whose: Person) => s.call(who, "GET", "/v1/owners/{person}/examples", `/v1/owners/${whose.sub}/examples`);
    const ids = async (whose: Person) => {
      const res = await owned(ada, whose);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return (res.body as { items: { id: string }[] }).items.map((i) => i.id);
    };
    const transfer = async (who: Person, to: Person) =>
      s.call(who, "POST", "/v1/examples/{id}/transfer", `/v1/examples/${id}/transfer`, {
        body: { from: olive.sub, to: to.sub },
        headers: { "if-match": `"${etagVersion(created)}"`, "idempotency-key": `transfer-${randomUUID()}` },
      });

    if (ON_HOST) expect((await owned(ada, olive)).body, "with a password alone").toMatchObject({ code: "two-step-needed" });
    await useTwoSteps(ada);
    expect((await owned(bob, olive)).status).toBe(403);
    expect((await transfer(bob, bob)).status).toBe(403);
    expect(await ids(olive)).toContain(id);
    if (!ON_HOST) expect((await s.read(ada, id)).status).toBe(403);
    expect((await transfer(ada, ada)).body).toMatchObject({ code: "new-owner-is-you" });

    const moved = await transfer(ada, bob);
    expect(moved.status, JSON.stringify(moved.body)).toBe(200);
    expect(await within(30_000, async () => (await s.read(bob, id)).status === 200)).toBe(true);
    expect((await s.read(bob, id)).body).toMatchObject({ access: { change: true, share: true } });
    expect((await s.read(olive, id)).status).toBe(403);
    expect((await s.read(ada, id)).status).toBe(403);
    expect(await ids(olive)).not.toContain(id);
    expect(await ids(bob)).toContain(id);
    // A second ask, as after a lost answer, is the same answer.
    expect((await transfer(ada, bob)).body).toEqual(moved.body);

    const events = psql(
      "permissions",
      `select type || ' ' || (payload::jsonb ->> 'subject') || ' by ' || ce_authid from chassis_outbox
       where payload::jsonb ->> 'object' = '${object}' and payload::jsonb ->> 'relation' = 'owner' and (payload::jsonb ->> 'version')::int = 2 order by type`,
    ).split("\n");
    expect(events).toEqual([
      `permissions.relationship.granted.v1 user:${bob.sub} by ${ada.sub}`,
      `permissions.relationship.revoked.v1 user:${olive.sub} by ${ada.sub}`,
    ]);
  });
});
