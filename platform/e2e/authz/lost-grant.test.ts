import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { countLog, dump, person, startStack, TENANT_A, within, type Stack } from "./harness.ts";

/** How long the grant may take to arrive through cmd.permissions once the direct call is lost (S2 E-5). */
const OUTBOX_WINDOW_MS = 30_000;
const DIRECT_GRANT_FAILED = "chassis.authz.grant_direct_failed";

// D-13, S2 E-5, AUTHZ-02: the owner grant is a command in the create's transaction, and also a direct call to permissions
// after commit. With the direct call lost (the harness's proxy resets every connection to permissions), the create still
// answers 201 and the grant still arrives, through the outbox, Connect, Kafka and permissions' cmd.permissions subscriber.
describe("authz: a lost grant arrives through the outbox", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });

  it("lost-grant-arrives-by-outbox: with the direct call refused, anne's create is 201 and she can read it within 30 s", async () => {
    onTestFailed(() => dump(s));
    const anne = person(TENANT_A);
    const failedBefore = countLog(s.sample, DIRECT_GRANT_FAILED);
    s.permissionsSwitch.refuse();
    let created;
    try {
      created = await s.create(anne);
    } finally {
      s.permissionsSwitch.pass();
    }
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(countLog(s.sample, DIRECT_GRANT_FAILED) - failedBefore).toBe(2); // the owner grant and the organisation link (plan 2.5)
    const { id } = created.body as { id: string };
    expect(await within(OUTBOX_WINDOW_MS, async () => (await s.read(anne, id)).status === 200)).toBe(true);
  });
});
