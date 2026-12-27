import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, etagVersion, person, psql, startStack, TENANT_A, within, type Stack } from "./harness.ts";

// D-13, S2: the creator of an example owns it at once (the direct grant to permissions after commit), and nobody else of
// the tenant may read it until it is shared.
describe("authz: the creator owns", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });

  it("creator-owns: anne reads her new example at once, bob of the same tenant gets 403", async () => {
    onTestFailed(() => dump(s));
    const anne = person(TENANT_A);
    const bob = person(TENANT_A);
    const created = await s.create(anne);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id } = created.body as { id: string };
    // Plan 2.5: the example is linked to its organisation, under the real model and through permissions' own-tenant check.
    const link = `select subject || ' ' || op from relationship_version where object = 'sample_example:${id}' and relation = 'tenant'`;
    expect(await within(10_000, async () => psql("permissions", link) === `tenant:${TENANT_A.id} grant`)).toBe(true);
    const read = await s.read(anne, id);
    expect(read.status).toBe(200);
    // B5 (OP-416): the owner's reads say she may change and share it, on the one example and in the list.
    expect(read.body).toMatchObject({ id, access: { change: true, share: true } });
    const list = await s.call(anne, "GET", "/v1/examples", "/v1/examples");
    expect(list.status).toBe(200);
    expect((list.body as { id: string }[]).find((e) => e.id === id)).toMatchObject({ access: { change: true, share: true } });
    expect((await s.read(bob, id)).status).toBe(403);
    // Shared with bob, the real model gives him read but neither change nor share.
    const share = await s.share(anne, id, bob, etagVersion(created));
    expect(share.status, JSON.stringify(share.body)).toBe(200);
    expect(await within(10_000, async () => (await s.read(bob, id)).status === 200)).toBe(true);
    const bobRead = await s.read(bob, id);
    expect(bobRead.body).toMatchObject({ id, access: { change: false, share: false } });
    const bobList = await s.call(bob, "GET", "/v1/examples", "/v1/examples");
    expect((bobList.body as { id: string }[]).find((e) => e.id === id)).toMatchObject({ access: { change: false, share: false } });
  });
});
