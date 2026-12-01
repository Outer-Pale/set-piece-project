import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, psql, startStack, TENANT_A, type Stack } from "./harness.ts";

// D-20, AUTHZ-04: permissions refuses a grant on a type the calling service does not own, and stores nothing. The caller is
// sample-sink, which owns no type and declares no `calls`, so edge-auth would rightly refuse to mint its token: the harness
// signs it with edge-auth's own key for this run instead (test only), so permissions' ownership check is what refuses it.
describe("authz: a foreign type", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });

  it("foreign-type-refused-direct: sample-sink granting on sample_example gets 403 and nothing is stored", async () => {
    onTestFailed(() => dump(s));
    const object = `sample_example:${randomUUID()}`;
    const token = await s.serviceToken({ sub: "svc:sample-sink", aud: "permissions", tenant: TENANT_A.id });

    const refused = await s.callPermissions(token, "POST", "/v1/grants", {
      object,
      relation: "viewer",
      user: `user:${randomUUID()}`,
      version: 1,
    });
    expect(refused.status, JSON.stringify(refused.body)).toBe(403);
    // The ownership refusal, not a token or caller-kind refusal: the token was accepted and the type was the reason.
    expect((refused.body as { detail?: string }).detail).toContain("sample-sink does not own");

    expect(Number(psql("permissions", `select count(*) from relationship_version where object = '${object}'`))).toBe(0);
    expect(Number(psql("permissions", `select count(*) from chassis_outbox where payload->>'object' = '${object}'`))).toBe(0);
  });
});
