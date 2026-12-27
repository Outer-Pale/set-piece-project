import { randomUUID } from "node:crypto";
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
    // Plan 2.6: sample, which owns the type, can list who holds the example; the grants are those the requests above made.
    const token = await s.serviceToken({ sub: "svc:sample", aud: "permissions", tenant: TENANT_A.id });
    const held = await s.callPermissions(token, "GET", `/v1/grants?object=sample_example:${id}`);
    expect(held.status, JSON.stringify(held.body)).toBe(200);
    const { items } = held.body as { items: { relation: string; user: string }[] };
    expect(items).toContainEqual({ relation: "owner", user: `user:${anne.sub}` });
    expect(items).toContainEqual({ relation: "viewer", user: `user:${bob.sub}` });
    // Plan 2.7: through sample, anne sees the same two people, without the organisation link; bob, a viewer, is refused.
    const holders = (who: typeof anne) => s.call(who, "GET", "/v1/examples/{id}/holders", `/v1/examples/${id}/holders`);
    const seen = await holders(anne);
    expect(seen.status, JSON.stringify(seen.body)).toBe(200);
    expect(seen.body).toEqual({ items: [{ user: anne.sub, relation: "owner" }, { user: bob.sub, relation: "viewer" }] });
    expect((await holders(bob)).status).toBe(403);
  });

  // Plan 2.8. On a full stack this asks the real people service and Keycloak, with a real service token.
  it("share-stranger-refused: a made-up id can't be shared with, and the example doesn't change", async () => {
    onTestFailed(() => dump(s));
    const anne = person(TENANT_A);
    const created = await s.create(anne);
    const { id } = created.body as { id: string };
    const stranger = { sub: randomUUID(), tenant: TENANT_A };
    s.strangers?.add(stranger.sub);
    const share = await s.share(anne, id, stranger, etagVersion(created));
    expect(share.status, JSON.stringify(share.body)).toBe(400);
    expect(share.body).toMatchObject({ code: "validation-failed", errors: [{ pointer: "/user" }] });
    expect(s.version(id)).toBe(etagVersion(created));
  });
});
