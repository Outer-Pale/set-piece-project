import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, psql, startStack, TENANT_A, within, type Stack } from "./harness.ts";

// Plan 3.1 (docs/designs/org-admin.md): people may write on the organisation, `tenant:<id>`, by both of the ways trx.grant
// uses, and nobody else may. No code in people grants anything yet (plan 3.2), so this sends what trx.grant sends:
// services/people/test/authz.test.ts holds the shape of both.
describe("authz: people grants on the organisation", () => {
  const object = `tenant:${TENANT_A.id}`;
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });
  const token = (service: string) => s.serviceToken({ sub: `svc:${service}`, aud: "permissions", tenant: TENANT_A.id });
  const stored = (user: string) => psql("permissions", `select op from relationship_version where object = '${object}' and relation = 'admin' and subject = '${user}'`);
  const take = async (user: string) =>
    s.callPermissions(await token("people"), "POST", "/v1/revokes", { object, relation: "admin", user, version: 2, key: randomUUID().replaceAll("-", "").repeat(2) });

  it("people-grants-admin: a grant from people is accepted directly and through the outbox; the same from sample is refused", async () => {
    onTestFailed(() => dump(s));
    const [direct, byOutbox, refused] = [1, 2, 3].map(() => `user:${randomUUID()}`) as [string, string, string];
    try {
      const grant = { object, relation: "admin", version: 1 };
      expect((await s.callPermissions(await token("sample"), "POST", "/v1/grants", { ...grant, user: refused })).status).toBe(403);
      expect(stored(refused)).toBe("");

      const answer = await s.callPermissions(await token("people"), "POST", "/v1/grants", { ...grant, user: direct });
      expect(answer.status, JSON.stringify(answer.body)).toBe(204);
      expect(stored(direct)).toBe("grant");

      const payload = JSON.stringify({ ...grant, user: byOutbox, actor: { type: "service_account", id: "svc:people" } });
      psql(
        "people",
        `insert into chassis_outbox (id, kind, topic, aggregateid, type, payload, ce_subject, ce_dataschema, ce_tenantid, ce_correlationid, ce_authtype, ce_authid, ce_authclaims)
         values ('${randomUUID()}', 'command', 'cmd.permissions', '${TENANT_A.id}', 'permissions.grant.v1', '${payload}', '${TENANT_A.id}',
                 'https://outer-pale.github.io/set-piece-project/permissions/permissions.grant.v1/1.json', '${TENANT_A.id}', '${randomUUID()}', 'service_account', 'svc:people', '{}')`,
      );
      expect(await within(30_000, async () => stored(byOutbox) === "grant")).toBe(true);
    } finally {
      // The real stack keeps nobody this made up as an admin.
      for (const user of [direct, byOutbox]) if (stored(user) === "grant") expect((await take(user)).status).toBe(204);
    }
  });
});
