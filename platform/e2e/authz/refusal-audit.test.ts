import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, person, psql, startStack, TENANT_A, within, type Stack } from "./harness.ts";

/** How long the refusal's own transaction may take to be visible in the outbox after the 403. */
const AUDIT_WINDOW_MS = 5_000;

// D-11, S1 (refused branch), AUTHZ-01: a refused check answers 403 and writes one sample.audit.refusal.v1 record per actor,
// action and object per minute; a second refusal inside the minute is counted, not audited again.
describe("authz: refusals are audited once a minute", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });

  it("refusal-audit-once-per-minute: bob reads anne's example twice, two 403s and one refusal record", async () => {
    onTestFailed(() => dump(s));
    const anne = person(TENANT_A);
    const bob = person(TENANT_A);
    const created = await s.create(anne);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id } = created.body as { id: string };

    expect((await s.read(bob, id)).status).toBe(403);
    expect((await s.read(bob, id)).status).toBe(403);

    const records = () =>
      Number(
        psql(
          "sample",
          `select count(*) from chassis_outbox where type = 'sample.audit.refusal.v1' and ce_authid = '${bob.sub}'
             and payload->>'action' = 'can_read' and payload->>'object' = 'sample_example:${id}'`,
        ),
      );
    await within(AUDIT_WINDOW_MS, async () => records() >= 1);
    expect(records()).toBe(1);
  });
});
