import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { migrate, type Db } from "@outer-pale/chassis-db";
import { readOutbox, startTestPostgres, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { CALLER, startPeople } from "./fixtures/app.ts";
import { id, inviteId, type Invite, TENANT_A, TENANT_B } from "./fixtures/keycloak.ts";

const INVITES = "/v1/people/invites";
const SAM = { email: "sam@example.test", firstName: "Sam", lastName: "Shaw" };
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

// Plan 3.4. The words each answer leads to are in the alpha's design/people-admin.md.
describe("invites", () => {
  let pg: TestPostgres;
  let db: Db<DB>;
  let s: Awaited<ReturnType<typeof startPeople>>;
  const audits = async () => (await readOutbox(pg, "people")).filter((r) => r.type.startsWith("people.audit.invite")).map((r) => r.payload);
  const send = (body: object = SAM, key?: string) => s.change("POST", INVITES, body, key);
  const items = async () => (await s.asPerson(INVITES)).body["items"] as Record<string, unknown>[];
  const expire = () => s.keycloak.invites.set(TENANT_A, (s.keycloak.invites.get(TENANT_A) ?? []).map((i): Invite => ({ ...i, status: "EXPIRED" })));

  beforeAll(async () => {
    pg = await startTestPostgres({ services: ["people"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "people", settings, password: pg.password, serviceDir });
    db = openDb({ service: "people", settings, password: pg.password });
  }, 180_000);
  afterAll(async () => {
    await db?.destroy();
    await pg?.stop();
  }, 60_000);
  beforeEach(async () => {
    s = await startPeople(db);
    s.openfga.allow(`user:${CALLER}`, "can_manage_people", `tenant:${TENANT_A}`);
  });
  afterEach(() => s.close());

  it("refuses everyone but an admin of the organisation, before Keycloak hears of it", async () => {
    const url = `${INVITES}/${inviteId(1)}`;
    expect((await s.asPerson(INVITES, TENANT_B)).status).toBe(403);
    expect((await s.change("POST", INVITES, SAM, undefined, TENANT_B)).status).toBe(403);
    expect((await s.change("POST", `${url}/resend`, {}, undefined, TENANT_B)).status).toBe(403);
    expect((await s.change("DELETE", url, undefined, undefined, TENANT_B)).status).toBe(403);
    expect((await s.asService(INVITES)).status).toBe(403);
    expect(s.keycloak.calls).toEqual([]);
  });

  it("sends an invite, lists it, and records who did it without the email address", async () => {
    const before = (await audits()).length;
    const sent = await send({ email: " Sam@Example.test ", firstName: " Sam ", lastName: "Shaw" });
    const invite = { id: inviteId(1), status: "invited", sentAt: "2027-01-15T08:00:00.000Z", expiresAt: "2027-01-22T08:00:00.000Z" };
    expect(sent).toEqual({ status: 201, body: invite });
    expect(await items()).toEqual([{ ...invite, name: "Sam Shaw", email: "sam@example.test" }]);
    const written = (await audits()).slice(before);
    expect(written).toMatchObject([{ action: "send", invite: inviteId(1) }]);
    expect(JSON.stringify(written)).not.toContain("sam@");
    expect(s.lines.join("")).not.toContain("sam@");
    // Keycloak is the only store of names and email addresses, so none is in the answer kept for a repeat of the request.
    const kept = await pg.admin("select string_agg(i::text, ' ') from chassis_idempotency i", "people");
    expect(kept).toContain(inviteId(1));
    expect(kept).not.toMatch(/sam|shaw/i);
  });

  it("answers a repeat of the same request with the first answer, and sends one email", async () => {
    const key = randomUUID();
    const first = await send(SAM, key);
    expect(await send(SAM, key)).toEqual(first);
    expect(s.keycloak.mail).toEqual([SAM.email]);
  });

  it("refuses a name or an email address Keycloak could not use, and says which", async () => {
    for (const [field, value] of [["email", "sam"], ["email", "sam@bad"], ["firstName", " "], ["lastName", "<b>"], ["lastName", "x".repeat(256)]] as const) {
      const { status, body } = await send({ ...SAM, [field]: value });
      expect([status, body["code"], (body["errors"] as { pointer: string }[]).map((e) => e.pointer)]).toEqual([400, "validation-failed", [`/${field}`]]);
    }
    expect((await send({ ...SAM, firstName: "Zoë-Ann", lastName: "O'Neil" })).status).toBe(201);
    expect(s.keycloak.mail).toEqual([SAM.email]);
  });

  it("refuses an address someone already uses, and gives the person's id only inside the organisation", async () => {
    await send();
    const refusal = async (email: string) => {
      const { status, body } = await send({ ...SAM, email });
      return [status, body["code"], body["personId"]];
    };
    expect(await refusal("ALICE@example.test")).toEqual([409, "already-member", id(1)]);
    expect(await refusal("left@example.test")).toEqual([409, "member-deactivated", id(2)]);
    expect(await refusal("sam@example.test")).toEqual([409, "already-invited", undefined]);
    expect(await refusal("zed@example.test")).toEqual([409, "email-unavailable", undefined]);
    expect(await refusal("outside@example.test")).toEqual([409, "email-unavailable", undefined]);
    expect(s.keycloak.mail).toEqual([SAM.email]);
  });

  it("shows an expired invite as expired, and replaces it when the address is invited again", async () => {
    await send();
    expire();
    expect(await items()).toMatchObject([{ id: inviteId(1), status: "expired" }]);
    expect(await send()).toMatchObject({ status: 201, body: { id: inviteId(2) } });
    expect(await items()).toMatchObject([{ id: inviteId(2), status: "invited" }]);
  });

  it("sends an invite again under a new id, open or expired, and the old id is gone", async () => {
    await send();
    const again = (n: number) => s.change("POST", `${INVITES}/${inviteId(n)}/resend`, {});
    expect(await again(1)).toMatchObject({ status: 200, body: { id: inviteId(2), status: "invited" } });
    expire();
    expect(await again(2)).toMatchObject({ status: 200, body: { id: inviteId(3), status: "invited" } });
    expect(await again(1)).toMatchObject({ status: 404, body: { code: "not-found" } });
    expect((await items()).map((i) => i["id"])).toEqual([inviteId(3)]);
    expect((await audits()).at(-1)).toMatchObject({ action: "resend", invite: inviteId(3), replaces: inviteId(2) });
  });

  it("does not send an invite again to an address that has an account by now", async () => {
    await send();
    const again = () => s.change("POST", `${INVITES}/${inviteId(1)}/resend`, {});
    s.keycloak.outsiders.push({ id: id(21), username: "sam", enabled: true, email: SAM.email });
    expect(await again()).toMatchObject({ status: 409, body: { code: "email-unavailable" } });
    s.keycloak.members.get(TENANT_A)!.push(s.keycloak.outsiders.pop()!);
    expect(await again()).toMatchObject({ status: 409, body: { code: "already-member", personId: id(21) } });
    expect(s.keycloak.mail).toEqual([SAM.email]);
  });

  it("cancels an invite once, and the address can be invited again", async () => {
    await send();
    const cancel = () => s.change("DELETE", `${INVITES}/${inviteId(1)}`);
    expect(await cancel()).toEqual({ status: 200, body: { id: inviteId(1) } });
    expect(await items()).toEqual([]);
    expect(await cancel()).toMatchObject({ status: 404, body: { code: "not-found" } });
    expect((await audits()).at(-1)).toMatchObject({ action: "cancel", invite: inviteId(1) });
    expect((await send()).status).toBe(201);
  });

  it("says so when the mail server takes no email, and the same request works once it does", async () => {
    const key = randomUUID();
    s.keycloak.sending = () => Promise.resolve("unsent");
    expect(await send(SAM, key)).toMatchObject({ status: 503, body: { code: "email-not-sent", retryable: true } });
    expect(await items()).toEqual([]);
    s.keycloak.sending = () => Promise.resolve("sent");
    expect((await send(SAM, key)).status).toBe(201);
    s.keycloak.sending = () => Promise.resolve("unsent");
    expect(await s.change("POST", `${INVITES}/${inviteId(1)}/resend`, {})).toMatchObject({ status: 503, body: { code: "email-not-sent" } });
    expect(await items()).toMatchObject([{ id: inviteId(1) }]);
  });

  it("sends one email when two admins invite the same address at once", async () => {
    s.keycloak.sending = () => new Promise((resolve) => setTimeout(() => resolve("sent"), 300));
    const both = await Promise.all([send(), send()]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(s.keycloak.mail).toEqual([SAM.email]);
  });

  it("answers 504 when the email outlasts the request, and a new try waits for it and sends no second one", async () => {
    let finish = (): void => undefined;
    s.keycloak.sending = () => new Promise((resolve) => (finish = () => resolve("sent")));
    expect(await send()).toMatchObject({ status: 504, body: { code: "deadline-exceeded" } });
    const retry = send();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(s.keycloak.mail).toEqual([]);
    finish();
    expect(await retry).toMatchObject({ status: 409, body: { code: "already-invited" } });
    expect(s.keycloak.mail).toEqual([SAM.email]);
  }, 40_000);

  it("pages the list by id", async () => {
    await send();
    await send({ ...SAM, email: "kim@example.test" });
    const first = (await s.asPerson(`${INVITES}?pageSize=1`)).body;
    expect(first["items"]).toMatchObject([{ id: inviteId(1) }]);
    const second = (await s.asPerson(`${INVITES}?pageSize=1&pageToken=${String(first["nextPageToken"])}`)).body;
    expect(second).toMatchObject({ items: [{ id: inviteId(2) }] });
    expect(second["nextPageToken"]).toBeUndefined();
  });
});
