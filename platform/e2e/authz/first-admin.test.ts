import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, type Person, person, psql, type Stack, startStack, TENANT_A, TENANT_B, within } from "./harness.ts";
import { ON_HOST } from "./target.ts";

// Plan 3.2 (docs/designs/org-admin.md, "For release 3"): the person FIRST_ADMIN names becomes the organisation's admin at a
// start of people, once, through permissions, and the app can tell.
describe("authz: the first admin", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });
  const isAdmin = async (call: Stack["call"], who: Person) => {
    const { status, body } = await call(who, "GET", "/v1/people/me", "/v1/people/me");
    expect(status, JSON.stringify(body)).toBe(200);
    return (body as { admin: boolean }).admin;
  };

  it("first-admin-made-once: a start of people makes the named person admin once they exist, and no later start restores them", async () => {
    onTestFailed(() => dump(s));
    const ada = person(TENANT_A);
    const other = person(TENANT_A);
    const members = [{ id: other.sub, username: "other", enabled: true }];
    // Organisation A holds `members`, and B nobody.
    const keycloak: Server = createServer((req, res) => {
      req.resume();
      const url = new URL(req.url ?? "", "http://keycloak");
      const { pathname, searchParams } = url;
      const body = pathname.endsWith("/token")
        ? { access_token: "t", expires_in: 300 }
        : pathname.endsWith("/members")
          ? members.filter((m) => pathname.includes(TENANT_A.id) && m.username === searchParams.get("search"))
          : [{ id: (searchParams.get("q") ?? "").replace("tenant_id:", "") }];
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    });
    await new Promise<void>((r) => keycloak.listen(0, "127.0.0.1", r));
    const env = { KEYCLOAK_URL: `http://127.0.0.1:${(keycloak.address() as AddressInfo).port}`, FIRST_ADMIN: "ada" };
    /** One deploy: people starts, and `check` runs once it has been through both organisations. B, the last, never has the person. */
    const deploy = async (check: (call: Stack["call"]) => Promise<void>) => {
      const people = await s.startPeople!(env);
      try {
        const through = () => people.proc.output.join("").split("\n").some((l) => l.includes("people.first_admin_missing") && l.includes(TENANT_B.id));
        expect(await within(30_000, async () => through())).toBe(true);
        await check(people.call);
      } catch (error) {
        process.stdout.write(`----- people -----\n${people.proc.output.join("")}\n`);
        throw error;
      } finally {
        await people.stop();
      }
    };
    const version = () => Number(psql("people", `select version from organisations where id = '${TENANT_A.id}'`));
    try {
      await deploy(async (call) => expect(await isAdmin(call, ada)).toBe(false));

      members.push({ id: ada.sub, username: "ada", enabled: true });
      await deploy(async (call) => {
        // The direct grant is done by now, or its command arrives through the outbox.
        expect(await within(30_000, () => isAdmin(call, ada))).toBe(true);
        expect(await isAdmin(call, other)).toBe(false);
      });
      const made = version();
      await deploy(async (call) => expect(await isAdmin(call, ada)).toBe(true));
      expect(version()).toBe(made);

      const token = await s.serviceToken({ sub: "svc:people", aud: "permissions", tenant: TENANT_A.id });
      const revoke = { object: `tenant:${TENANT_A.id}`, relation: "admin", user: `user:${ada.sub}`, version: made + 1, key: randomUUID().replaceAll("-", "").repeat(2) };
      expect((await s.callPermissions(token, "POST", "/v1/revokes", revoke)).status).toBe(204);
      await deploy(async (call) => expect(await isAdmin(call, ada)).toBe(false));
      expect(version()).toBe(made);
    } finally {
      await new Promise((r) => keycloak.close(r));
    }
  });

  it("first-admin-on-the-stack: through Kong, with the real Keycloak, the person in FIRST_ADMIN is an admin and nobody else is", async (ctx) => {
    if (!ON_HOST || process.env.FIRST_ADMIN !== "test-dev") return ctx.skip();
    onTestFailed(() => dump(s));
    const [dev, dev2] = [person(TENANT_A), person(TENANT_A)];
    expect(await within(30_000, () => isAdmin(s.call, dev))).toBe(true);
    expect(await isAdmin(s.call, dev2)).toBe(false);
  });
});
