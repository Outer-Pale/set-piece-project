// JiT (plan 2.3): a member may lack a first name, a last name or an email. What is missing is left out, never shown as
// "undefined" or as an empty text, and the username is not used in its place.
import { afterEach, beforeEach, expect, it } from "vitest";
import { startPeople } from "./fixtures/app.ts";
import { id, TENANT_A } from "./fixtures/keycloak.ts";

let s: Awaited<ReturnType<typeof startPeople>>;
beforeEach(async () => {
  s = await startPeople();
});
afterEach(() => s.close());

it("jit-partial-names: half a name is shown as it is, and an empty name or email is left out", async () => {
  s.keycloak.members.set(TENANT_A, [
    { id: id(1), username: "u-first", enabled: true, firstName: "Ann" },
    { id: id(2), username: "u-last", enabled: true, lastName: "Lee", email: "lee@example.test" },
    { id: id(3), username: "u-empty", enabled: true, firstName: "", lastName: "", email: "" },
    { id: id(4), username: "u-blank", enabled: true, firstName: " ", lastName: "Moe" },
  ]);
  expect(await s.asPerson("/v1/people")).toEqual({
    status: 200,
    body: { items: [{ id: id(1), name: "Ann" }, { id: id(2), name: "Lee", email: "lee@example.test" }, { id: id(3) }, { id: id(4), name: "Moe" }] },
  });
});
