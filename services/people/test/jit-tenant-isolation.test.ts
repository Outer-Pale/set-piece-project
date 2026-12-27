// JiT (plan 2.3): the Keycloak login reads the whole realm, so only the caller's token may decide whose people are shown.
import { afterEach, beforeEach, expect, it } from "vitest";
import { startPeople } from "./fixtures/app.ts";
import { id, TENANT_A, TENANT_B } from "./fixtures/keycloak.ts";

let s: Awaited<ReturnType<typeof startPeople>>;
beforeEach(async () => {
  s = await startPeople();
});
afterEach(() => s.close());

const ids = (body: Record<string, unknown>) => (body["items"] as { id: string }[]).map((p) => p.id);

it("jit-page-token-tenant: a page token from one organisation shows another organisation's caller only their own people", async () => {
  const first = await s.asPerson("/v1/people?pageSize=1", TENANT_A);
  expect(ids(first.body)).toEqual([id(1)]);
  const token = String(first.body["nextPageToken"]);
  const other = await s.asPerson(`/v1/people?pageToken=${token}`, TENANT_B);
  // Refusing the token would be as right as reading on from it; showing carol, organisation A's next person, would not.
  if (other.status === 200) expect(ids(other.body)).toEqual([id(9)]);
  else expect(other.status).toBe(400);
  expect(JSON.stringify(other.body)).not.toContain(id(3));
});

it("jit-concurrent-tenants: requests of two organisations at once each get their own people, also when Keycloak drops the shared login", async () => {
  await s.asPerson("/v1/people");
  s.keycloak.forgetTokens();
  const tenants = Array.from({ length: 10 }, (_, n) => (n % 2 === 0 ? TENANT_A : TENANT_B));
  const lists = await Promise.all(tenants.map((tenant) => s.asPerson("/v1/people", tenant)));
  for (const [n, tenant] of tenants.entries()) {
    expect(lists[n]?.status, JSON.stringify(lists[n]?.body)).toBe(200);
    expect(ids(lists[n]?.body ?? {})).toEqual(tenant === TENANT_A ? [id(1), id(3)] : [id(9)]);
  }
});
