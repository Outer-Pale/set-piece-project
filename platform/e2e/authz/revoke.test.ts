import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, etagVersion, person, startStack, TENANT_A, within, type Person, type Stack } from "./harness.ts";

/** How long the direct viewer grant, or the revoke's apply, may take to show in a read. */
const APPLY_WINDOW_MS = 5_000;
const REVOKES = "/v1/revokes";

// D-14, S2 "Revoke retries", AUTHZ-03: the revoke goes to permissions BEFORE sample's change. A forged If-Match is refused
// before any call; a revoke that cannot be made fails the request and stores nothing; a retried revoke is identical.
describe("authz: revokes", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });

  /** anne creates an example and shares it with bob, who can then read it. Returns the id and the version after the share. */
  async function shared(anne: Person, bob: Person): Promise<{ id: string; version: number }> {
    const created = await s.create(anne);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id } = created.body as { id: string };
    const share = await s.share(anne, id, bob, etagVersion(created));
    expect(share.status, JSON.stringify(share.body)).toBe(200);
    expect(await within(APPLY_WINDOW_MS, async () => (await s.read(bob, id)).status === 200)).toBe(true);
    return { id, version: etagVersion(share) };
  }

  it("forged-if-match-412: an unshare with an older If-Match gets 412, sends no revoke and changes nothing", async () => {
    onTestFailed(() => dump(s));
    const anne = person(TENANT_A);
    const bob = person(TENANT_A);
    const { id, version } = await shared(anne, bob);
    const revokesBefore = s.permissionsCalls.requests.filter((r) => r.path === REVOKES).length;

    const forged = await s.unshare(anne, id, bob, version - 1);
    expect(forged.status, JSON.stringify(forged.body)).toBe(412);

    expect(s.permissionsCalls.requests.filter((r) => r.path === REVOKES).length).toBe(revokesBefore);
    expect(s.version(id)).toBe(version);
    expect((await s.read(bob, id)).status).toBe(200);
  });
});
