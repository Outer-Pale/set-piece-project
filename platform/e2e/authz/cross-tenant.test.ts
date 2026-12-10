import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, person, startStack, TENANT_A, TENANT_B, type Stack } from "./harness.ts";

// D-10, S2, ADR 0021: a person of another tenant never sees the example. Row-level security hides the row, so the read is a
// 404 and OpenFGA is never asked about the object (the harness records every request sample makes to OpenFGA).
describe("authz: cross-tenant is denied", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });

  it("cross-tenant-denied: carol of tenant b reading tenant a's example gets 404, and OpenFGA gets no check for it", async () => {
    onTestFailed(() => dump(s));
    const anne = person(TENANT_A);
    const bob = person(TENANT_A);
    const carol = person(TENANT_B);
    const created = await s.create(anne);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id } = created.body as { id: string };
    const checks = () => s.openfga.requests.filter((r) => r.path.includes("check") && r.body.includes(id)).length;

    // The recorder is in sample's path to OpenFGA: a same-tenant read is checked there (bob is refused).
    expect((await s.read(bob, id)).status).toBe(403);
    const before = checks();
    expect(before).toBeGreaterThan(0);

    expect((await s.read(carol, id)).status).toBe(404);
    expect(checks()).toBe(before);
  });
});
