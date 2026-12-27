import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hostHttps, hostLogin, insideSample, startStack, TENANT_A, type Stack } from "./harness.ts";
import { HOST, ON_HOST } from "./target.ts";

// Plan 2.3: the people service against the real Keycloak and Kong. The CI stand-in has neither, so this runs on a full stack only.
describe("people", { skip: !ON_HOST }, () => {
  let s: Stack;
  let alice: Awaited<ReturnType<typeof hostLogin>>;
  let bob: Awaited<ReturnType<typeof hostLogin>>;
  beforeAll(async () => {
    s = await startStack();
    [alice, bob] = (await Promise.all(HOST.users().map(hostLogin))) as [typeof alice, typeof bob];
  });
  afterAll(async () => {
    await s?.stop();
  });

  it("people-lists-colleagues: a signed-in person gets the people of their organisation, and nobody from another", async () => {
    const res = await hostHttps("GET", "/v1/people", { authorization: `Bearer ${alice.token}` });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { items } = res.body as { items: { id: string; name?: string; email?: string }[] };
    expect(items).toContainEqual({ id: alice.sub, name: "Alice Example", email: "test-dev@example.test" });
    expect(items).toContainEqual({ id: bob.sub, name: "Bob Example", email: "test-dev-2@example.test" });
    // In the same Keycloak: a member of another organisation, and a person of none.
    const emails = items.map((p) => p.email);
    expect(emails).not.toContain("test-unknown@example.test");
    expect(emails).not.toContain("test-no-org@example.test");
  });

  it("people-active-for-services: a service learns whether an id is active, and a person can't reach that route", async () => {
    const token = await s.serviceToken({ sub: "svc:sample", aud: "people", tenant: TENANT_A.id });
    const active = (id: string) => insideSample(`http://people:8080/v1/people/${id}/active`, "GET", { "x-chassis-internal-token": token });
    expect(active(bob.sub)).toMatchObject({ status: 200, body: { active: true } });
    expect(active(randomUUID())).toMatchObject({ status: 200, body: { active: false } });
    const viaKong = await hostHttps("GET", `/v1/people/${bob.sub}/active`, { authorization: `Bearer ${alice.token}` });
    expect(viaKong.status).toBe(404);
  });
});
