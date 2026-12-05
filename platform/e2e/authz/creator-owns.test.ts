import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, person, startStack, TENANT_A, type Stack } from "./harness.ts";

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
    expect((await s.read(anne, id)).status).toBe(200);
    expect((await s.read(bob, id)).status).toBe(403);
  });
});
