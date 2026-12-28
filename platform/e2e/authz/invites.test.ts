import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { compose, dump, hostHttps, person, ROOT, sleep, type Stack, startStack, TENANT_A, within } from "./harness.ts";
import { ON_HOST } from "./target.ts";

const { MAILBOX_URL, FIRST_ADMIN } = process.env;
const INVITES = "/v1/people/invites";

/** The link in the newest email to `email`. */
async function linkFor(email: string): Promise<string> {
  const get = async (path: string) => (await fetch(`${MAILBOX_URL}/api/v1/${path}`)).json();
  const { messages } = (await get("messages")) as { messages: { ID: string; To: { Address: string }[] }[] };
  const id = messages.find((m) => m.To[0]?.Address === email)?.ID;
  const { Text } = (await get(`message/${id}`)) as { Text: string };
  return /https:\S+/.exec(Text)![0];
}

/** `works`: the link opens the form that makes an account. */
async function link(url: string): Promise<"works" | "stopped"> {
  const { status, body } = await hostHttps("GET", url, {});
  const form = String(body).includes("kc-register-form");
  expect([status, form]).toEqual(form ? [200, true] : [400, false]);
  return form ? "works" : "stopped";
}

/** How long the next invites last. The realm's own setting is 7 days. */
function invitesLast(seconds: number): void {
  const password = readFileSync(`${ROOT}secrets/keycloak_admin_password`, "utf8");
  const script = `set -e
k=/opt/keycloak/bin/kcadm.sh
$k config credentials --server http://localhost:8080 --realm master --user admin --password '${password}'
$k update realms/setpiece -s actionTokenGeneratedByAdminLifespan=${seconds}
`;
  expect(compose(["exec", "-T", "keycloak", "bash", "-s"], script).status).toBe(0);
}

// Plan 3.4 (docs/designs/invites.md), through Kong, with the real Keycloak and a mailbox.
describe("authz: invites", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });

  it("invites-on-the-stack: a cancelled, replaced or expired link no longer works, only an admin may invite, and Kong logs no link", async (ctx) => {
    if (!ON_HOST || !MAILBOX_URL || FIRST_ADMIN !== "test-dev") return ctx.skip();
    onTestFailed(() => dump(s));
    const [admin, member] = [person(TENANT_A), person(TENANT_A)];
    const change = async (who: typeof admin, method: string, path: string, body?: unknown) => {
      const { status, body: answer } = await s.call(who, method, path, path, { body, headers: { "idempotency-key": randomUUID() } });
      return { status, body: answer as { id: string; status: string } };
    };
    const invite = (email: string, who = admin) => change(who, "POST", INVITES, { email, firstName: "Sam", lastName: "Shaw" });
    const email = () => `invite-${randomUUID()}@example.test`;
    expect(await within(30_000, async () => (await s.call(admin, "GET", INVITES, INVITES)).status === 200)).toBe(true);

    expect((await invite(email(), member)).status).toBe(403);

    const to = email();
    const first = await invite(to);
    expect(first, JSON.stringify(first.body)).toMatchObject({ status: 201, body: { status: "invited" } });
    const sent = await linkFor(to);
    expect(await link(sent)).toBe("works");

    const again = await change(admin, "POST", `${INVITES}/${first.body.id}/resend`, {});
    expect(again.status).toBe(200);
    const replacement = await linkFor(to);
    expect(await link(sent), "replaced").toBe("stopped");
    expect(await link(replacement)).toBe("works");

    expect((await change(admin, "DELETE", `${INVITES}/${again.body.id}`)).status).toBe(200);
    expect(await link(replacement), "cancelled").toBe("stopped");

    const late = email();
    invitesLast(1);
    try {
      expect((await invite(late)).status).toBe(201);
    } finally {
      invitesLast(604_800);
    }
    await sleep(2_000);
    expect(await link(await linkFor(late)), "expired").toBe("stopped");
    const { body } = await s.call(admin, "GET", `${INVITES}?pageSize=500`, INVITES);
    expect((body as { items: unknown[] }).items).toContainEqual(expect.objectContaining({ email: late, status: "expired" }));

    const log = compose(["logs", "--no-color", "kong"]).stdout;
    expect(log).toContain("/protocol/openid-connect/registrations");
    expect(log).not.toContain("token=");
  });
});
