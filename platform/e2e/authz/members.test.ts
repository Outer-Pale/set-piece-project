import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, hostHttps, person, type Person, type Stack, startStack, TENANT_A, useTwoSteps, within } from "./harness.ts";
import { HOST, ON_HOST } from "./target.ts";

const { MAILBOX_URL, FIRST_ADMIN } = process.env;
const MEMBERS = "/v1/people/members";

/** The second test user signs in, or refreshes, with the test client. */
async function signIn(grant: Record<string, string>): Promise<{ status: number; access: string; refresh: string }> {
  const form = new URLSearchParams({ client_id: "setpiece-test", scope: "openid organization", ...grant });
  const { status, body } = await hostHttps("POST", "/realms/setpiece/protocol/openid-connect/token", { "content-type": "application/x-www-form-urlencoded" }, form.toString());
  const answer = body as { access_token?: string; refresh_token?: string };
  return { status, access: answer.access_token ?? "", refresh: answer.refresh_token ?? "" };
}
const withPassword = () =>
  signIn({ grant_type: "password", username: HOST.users()[1]!, password: readFileSync(HOST.passwordFile(), "utf8").replace(/\r?\n$/, "") });

// Plan 3.5 (docs/designs/org-admin.md, "Admins and accounts"), through Kong, with the real Keycloak and a mailbox. It leaves the
// two test users as it found them: the first the only admin, the second active with the password it had.
describe("authz: an admin changes accounts and admins", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });

  it("members-on-the-stack: a deactivated person can't sign in or refresh, their token soon stops, and one admin is always left", async (ctx) => {
    if (!ON_HOST || !MAILBOX_URL || FIRST_ADMIN !== "test-dev") return ctx.skip();
    onTestFailed(() => dump(s));
    const [ada, bob] = [person(TENANT_A), person(TENANT_A)];
    const change = async (who: Person, action: string, whom: Person) => {
      const { status, body } = await s.call(who, "POST", `${MEMBERS}/{id}/${action}`, `${MEMBERS}/${whom.sub}/${action}`, { body: {}, headers: { "idempotency-key": randomUUID() } });
      return { status, code: (body as { code?: string }).code };
    };
    const isAdmin = async (who: Person) => ((await s.call(who, "GET", "/v1/people/me", "/v1/people/me")).body as { admin?: boolean }).admin;
    const bobIs = async () => (await s.call(ada, "GET", `${MEMBERS}/{id}`, `${MEMBERS}/${bob.sub}`)).body;
    // Ten at once, because each of Kong's workers finds out for itself that people is up.
    expect(await within(30_000, async () => (await Promise.all(Array.from({ length: 10 }, () => isAdmin(ada)))).every((is) => is === true))).toBe(true);

    // With a password alone an admin changes nothing (plan 3.6). Someone who isn't one hears only that.
    expect(await change(ada, "deactivate", bob)).toEqual({ status: 403, code: "two-step-needed" });
    await useTwoSteps(ada);

    // One admin: nobody can take that away.
    expect(await change(bob, "deactivate", ada)).toEqual({ status: 403, code: "forbidden" });
    expect(await change(ada, "remove-admin", ada)).toEqual({ status: 409, code: "last-admin" });
    expect(await change(ada, "deactivate", ada)).toEqual({ status: 409, code: "last-admin" });

    // Two admins who each remove the other at once: one stays.
    expect((await change(ada, "make-admin", bob)).status).toBe(200);
    expect(await within(30_000, async () => (await isAdmin(bob)) === true)).toBe(true);
    // Bob signed in before he was an admin, with a password alone.
    expect(await change(bob, "remove-admin", ada)).toEqual({ status: 403, code: "two-step-needed" });
    await useTwoSteps(bob);
    const removed = await Promise.all([change(ada, "remove-admin", bob), change(bob, "remove-admin", ada)]);
    expect(removed.map((r) => r.status).sort(), JSON.stringify(removed)).toEqual([200, 403]);
    if (removed[1]!.status === 200) {
      expect((await change(bob, "make-admin", ada)).status).toBe(200);
      expect(await within(30_000, async () => (await isAdmin(ada)) === true)).toBe(true);
      expect((await change(ada, "remove-admin", bob)).status).toBe(200);
    }
    expect(await within(30_000, async () => (await isAdmin(bob)) === false)).toBe(true);

    expect((await change(ada, "reset-password", bob)).status).toBe(200);
    const { messages } = (await (await fetch(`${MAILBOX_URL}/api/v1/messages`)).json()) as { messages: { Subject: string }[] };
    expect(messages[0]!.Subject).toBe("Choose a new Setpiece password");

    const session = await withPassword();
    expect(session.status).toBe(200);
    const works = async () => (await hostHttps("GET", "/v1/people/me", { authorization: `Bearer ${session.access}` })).status;
    expect(await works()).toBe(200);
    expect((await change(ada, "deactivate", bob)).status).toBe(200);
    const off = performance.now();
    try {
      expect(await bobIs()).toMatchObject({ status: "deactivated", admin: false });
      expect((await withPassword()).status, "sign in").toBe(400);
      expect((await signIn({ grant_type: "refresh_token", refresh_token: session.refresh })).status, "refresh").toBe(400);
      expect(await change(ada, "make-admin", bob)).toEqual({ status: 409, code: "member-deactivated" });
      // The test client's tokens last 30 s, the alpha's 60 s.
      expect(await within(45_000, async () => (await works()) === 401)).toBe(true);
      process.stdout.write(`a deactivated person's token stopped after ${Math.round((performance.now() - off) / 1000)} s\n`);
    } finally {
      expect((await change(ada, "reactivate", bob)).status).toBe(200);
    }
    expect(await bobIs()).toMatchObject({ status: "active", admin: false });
    expect((await signIn({ grant_type: "refresh_token", refresh_token: session.refresh })).status, "the old session").toBe(400);
    expect((await withPassword()).status).toBe(200);
  });
});
