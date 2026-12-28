import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { routes } from "../src/routes/index.ts";
import { CALLER, startPeople } from "./fixtures/app.ts";
import { id, TENANT_A } from "./fixtures/keycloak.ts";

/** The routes a person who isn't an admin may call. Every other route a person can reach is for admins. */
const FOR_EVERYONE = ["GET /v1/people", "GET /v1/people/me"];
const forAdmins = routes.filter((r) => r.callers === "person" && !FOR_EVERYONE.includes(`${r.method} ${r.path}`));

// Plan 3.6: an admin's powers need a session that used two-step sign-in. A new admin route is tried here by itself.
describe("two-step sign-in", () => {
  let s: Awaited<ReturnType<typeof startPeople>>;
  beforeAll(async () => {
    s = await startPeople();
  });
  afterAll(() => s.close());

  const ask = (route: (typeof routes)[number]) =>
    s.withPasswordAlone(route.method as "GET", route.path.replace("{id}", id(1)), route.method === "POST" ? (route.path.endsWith("/invites") ? { email: `${randomUUID()}@example.test`, firstName: "Sam", lastName: "Shaw" } : {}) : undefined);

  it("refuses an admin without it on every admin route, with a code of its own, before Keycloak hears of it", async () => {
    s.openfga.allow(`user:${CALLER}`, "can_manage_people", `tenant:${TENANT_A}`);
    expect(forAdmins.length).toBeGreaterThan(9);
    for (const route of forAdmins) expect(await ask(route), route.path).toMatchObject({ status: 403, body: { code: "two-step-needed" } });
    expect(s.keycloak.calls).toEqual([]);
  });

  it("asks nobody for it on the routes that are for everyone, and still says who is an admin", async () => {
    expect((await s.withPasswordAlone("GET", "/v1/people")).status).toBe(200);
    expect(await s.withPasswordAlone("GET", "/v1/people/me")).toEqual({ status: 200, body: { admin: true } });
  });
});
