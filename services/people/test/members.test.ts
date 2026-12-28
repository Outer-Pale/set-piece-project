import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createOutbound, type Outbound } from "@outer-pale/chassis-core";
import { migrate, type Db } from "@outer-pale/chassis-db";
import { readOutbox, startTestPostgres, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openAuthz } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { recordOrganisations } from "../src/organisations.ts";
import { startPeople } from "./fixtures/app.ts";
import { id, TENANT_A, TENANT_B } from "./fixtures/keycloak.ts";

const MEMBERS = "/v1/people/members";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));
const [ALICE, LEFT, CAROL, DAVE] = [id(1), id(2), id(3), id(4)];

// Plan 3.5. The words each answer leads to are in the alpha's design/people-admin.md. Alice and Carol are admins; Dave isn't.
describe("members", () => {
  let pg: TestPostgres;
  let db: Db<DB>;
  let outbound: Outbound;
  let permissions: Server;
  let s: Awaited<ReturnType<typeof startPeople>>;
  /** What permissions was asked to do, in order, and what it answers a revoke with. */
  let asked: { op: string; user: string; version: number }[];
  let revokeStatus: number;

  const row = () => pg.admin(`select admins::text || ' ' || admins_leaving::text from organisations where id = '${TENANT_A}'`, "people");
  const set = (...ids: string[]) => `{${ids.join(",")}}`;
  const sent = async (type: string) => (await readOutbox(pg, "people")).filter((r) => r.type === type);
  const audits = async () => (await sent("people.audit.person.v1")).map((r) => [r.ce_authid, (r.payload as { action: string }).action, (r.payload as { person: string }).person]);
  const act = (action: string, person: string, { as = ALICE, key }: { as?: string; key?: string } = {}) =>
    s.change("POST", `${MEMBERS}/${person}/${action}`, {}, key, TENANT_A, as);
  const list = async (as = ALICE) => (await s.asPerson(MEMBERS, TENANT_A, undefined, as)).body["items"];
  const enabled = (person: string) => s.keycloak.members.get(TENANT_A)!.find((m) => m.id === person)?.enabled;

  beforeAll(async () => {
    // Stands in for edge-auth and permissions, and lets the fake OpenFGA know of each change, as permissions does.
    permissions = createServer((req, res) => {
      let text = "";
      req.on("data", (chunk) => (text += String(chunk)));
      req.on("end", () => {
        if (req.url === "/v1/service-tokens") return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ access_token: "stub", expires_in: 60 }));
        const { user, object, version } = JSON.parse(text) as { user: string; object: string; version: number };
        const op = req.url === "/v1/grants" ? "grant" : "revoke";
        asked.push({ op, user: user.replace("user:", ""), version });
        if (op === "revoke" && revokeStatus !== 204) return void res.writeHead(revokeStatus).end();
        s.openfga[op === "grant" ? "allow" : "revoke"](user, "can_manage_people", object);
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((resolve) => permissions.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(permissions.address() as AddressInfo).port}`;
    pg = await startTestPostgres({ services: ["people"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "people", settings, password: pg.password, serviceDir });
    outbound = createOutbound({ targets: { openfga: { url }, permissions: { url }, edgeAuth: { url } }, report: () => undefined });
    const logger = createChassisLogger({ service: "people", write: () => undefined });
    db = openDb({ service: "people", settings, password: pg.password, authz: openAuthz({ outbound, settings: { url, storeId: "store", modelId: "model" }, key: "key", clientSecret: "secret", logger }) });
  }, 180_000);
  afterAll(async () => {
    await db?.destroy();
    await outbound?.close();
    await pg?.stop();
    await new Promise((resolve) => permissions.close(resolve));
  }, 60_000);
  beforeEach(async () => {
    asked = [];
    revokeStatus = 204;
    await pg.admin("truncate organisations, chassis_outbox, chassis_idempotency", "people");
    await recordOrganisations(db, [TENANT_A, TENANT_B]);
    await pg.admin(`update organisations set admins = '${set(ALICE, CAROL)}' where id = '${TENANT_A}'`, "people");
    s = await startPeople(db, `http://127.0.0.1:${(permissions.address() as AddressInfo).port}`);
    s.keycloak.members.get(TENANT_A)!.push({ id: DAVE, username: "dave", enabled: true, email: "dave@example.test" });
    for (const one of [ALICE, CAROL]) s.openfga.allow(`user:${one}`, "can_manage_people", `tenant:${TENANT_A}`);
  });
  afterEach(() => s.close());

  it("refuses everyone but an admin of the organisation, before Keycloak hears of it", async () => {
    for (const action of ["deactivate", "reactivate", "make-admin", "remove-admin", "reset-password"]) expect((await act(action, CAROL, { as: DAVE })).status, action).toBe(403);
    expect((await s.asPerson(MEMBERS, TENANT_A, undefined, DAVE)).status).toBe(403);
    expect((await s.asPerson(`${MEMBERS}/${CAROL}`, TENANT_A, undefined, DAVE)).status).toBe(403);
    expect((await s.asPerson(MEMBERS, TENANT_B, undefined, ALICE)).status).toBe(403);
    expect((await s.asService(MEMBERS)).status).toBe(403);
    // Without two-step sign-in they hear only that they aren't an admin (an admin does hear of it: two-step.test.ts).
    expect(await s.withPasswordAlone("GET", MEMBERS)).toMatchObject({ status: 403, body: { code: "forbidden" } });
    expect(s.keycloak.calls).toEqual([]);
  });

  it("lists everyone, deactivated people too, and says who is an admin; one person has the same", async () => {
    const left = { id: LEFT, name: "Left Leaver", email: "left@example.test", status: "deactivated", admin: false };
    expect(await list()).toEqual([
      { id: ALICE, name: "Alice Example", email: "alice@example.test", status: "active", admin: true },
      left,
      { id: CAROL, status: "active", admin: true },
      { id: DAVE, email: "dave@example.test", status: "active", admin: false },
    ]);
    expect(await s.asPerson(`${MEMBERS}/${LEFT}`, TENANT_A, undefined, ALICE)).toEqual({ status: 200, body: left });
    const { body } = await s.asPerson(`${MEMBERS}?pageSize=3`, TENANT_A, undefined, ALICE);
    expect((await s.asPerson(`${MEMBERS}?pageToken=${String(body["nextPageToken"])}`, TENANT_A, undefined, ALICE)).body["items"]).toMatchObject([{ id: DAVE }]);
  });

  it("answers 404 for someone outside the organisation, and changes nothing about them", async () => {
    for (const action of ["deactivate", "reactivate", "make-admin", "remove-admin", "reset-password"]) expect((await act(action, id(9))).body["code"], action).toBe("not-found");
    expect((await s.asPerson(`${MEMBERS}/${id(9)}`, TENANT_A, undefined, ALICE)).status).toBe(404);
    expect((await act("deactivate", "me")).status).toBe(400);
    expect(s.keycloak.calls.filter((c) => !c.startsWith("GET") && !c.endsWith("/token"))).toEqual([]);
    expect([asked, await audits()]).toEqual([[], []]);
  });

  it("turns an account off, ends its sessions and turns it on again, each once with a record of who did it", async () => {
    const key = randomUUID();
    expect(await act("deactivate", DAVE, { key })).toEqual({ status: 200, body: { id: DAVE } });
    expect(await act("deactivate", DAVE, { key })).toEqual({ status: 200, body: { id: DAVE } });
    expect([enabled(DAVE), s.keycloak.signedOut]).toEqual([false, [DAVE]]);
    expect((await s.asService(`/v1/people/${DAVE}/active`)).body).toEqual({ active: false });
    expect((await act("reactivate", DAVE)).status).toBe(200);
    expect(enabled(DAVE)).toBe(true);
    expect(await audits()).toEqual([[ALICE, "deactivate", DAVE], [ALICE, "reactivate", DAVE]]);
    // Nothing about admins moved, and no name or address is kept.
    expect([asked, await sent("people.organisation.changed.v1")]).toEqual([[], []]);
    expect(await pg.admin("select string_agg(i::text, ' ') from chassis_idempotency i", "people")).not.toContain("example.test");
  });

  it("makes an active person an admin, and takes it back, with the grant and the revoke in order", async () => {
    expect((await act("make-admin", DAVE)).status).toBe(200);
    expect(await row()).toBe(`${set(ALICE, CAROL, DAVE)} {}`);
    expect((await act("remove-admin", ALICE, { as: DAVE })).status).toBe(200);
    expect(await row()).toBe(`${set(CAROL, DAVE)} {}`);
    expect(asked).toEqual([{ op: "grant", user: DAVE, version: 2 }, { op: "revoke", user: ALICE, version: 3 }]);
    expect((await sent("people.organisation.changed.v1")).map((r) => r.payload)).toEqual([{ id: TENANT_A, version: 2 }, { id: TENANT_A, version: 3 }]);
    expect(await audits()).toEqual([[ALICE, "make-admin", DAVE], [DAVE, "remove-admin", ALICE]]);
    expect((await act("make-admin", ALICE)).status).toBe(403);
    expect((await act("make-admin", LEFT, { as: DAVE })).body["code"]).toBe("member-deactivated");
    expect(await pg.admin(`select first_admin_made::text from organisations where id = '${TENANT_A}'`, "people")).toBe("false");
  });

  it("never removes or deactivates the last admin, itself included", async () => {
    expect((await act("remove-admin", CAROL)).status).toBe(200);
    for (const action of ["remove-admin", "deactivate"]) expect(await act(action, ALICE)).toMatchObject({ status: 409, body: { code: "last-admin" } });
    expect([await row(), enabled(ALICE), asked.length]).toEqual([`${set(ALICE)} {}`, true, 1]);
  });

  it("does not count an admin whose account is off", async () => {
    s.keycloak.members.get(TENANT_A)!.find((m) => m.id === CAROL)!.enabled = false;
    expect((await act("remove-admin", ALICE)).body["code"]).toBe("last-admin");
  });

  it.each([["remove-admin", "remove-admin"], ["deactivate", "deactivate"], ["remove-admin", "deactivate"]])("leaves one admin when two act on each other at once: %s and %s", async (one, two) => {
    const both = await Promise.all([act(one, CAROL, { as: ALICE }), act(two, ALICE, { as: CAROL })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 403]);
    expect([set(ALICE), set(CAROL)].map((admins) => `${admins} {}`)).toContain(await row());
    expect(asked).toHaveLength(1);
  });

  it("leaves one admin when two remove themselves at once", async () => {
    const both = await Promise.all([act("remove-admin", CAROL, { as: CAROL }), act("remove-admin", ALICE, { as: ALICE })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(asked).toHaveLength(1);
  });

  it("an admin who is deactivated stops being one first, and is not one when reactivated", async () => {
    let adminThen: boolean | undefined;
    s.keycloak.changing = async (call) => {
      if (call.startsWith("PUT")) adminThen ??= (await s.asPerson("/v1/people/me", TENANT_A, undefined, CAROL)).body["admin"] as boolean;
      return "done";
    };
    expect((await act("deactivate", CAROL)).status).toBe(200);
    expect([adminThen, enabled(CAROL), await row()]).toEqual([false, false, `${set(ALICE)} {}`]);
    expect((await act("reactivate", CAROL, { as: CAROL })).status).toBe(403);
    expect((await act("reactivate", CAROL)).status).toBe(200);
    expect(await list()).toContainEqual({ id: CAROL, status: "active", admin: false });
  });

  it("a removal whose revoke has no clear answer no longer counts as an admin, and the same request finishes it", async () => {
    revokeStatus = 503;
    const key = randomUUID();
    expect(await act("remove-admin", CAROL, { key })).toMatchObject({ status: 503, body: { retryable: true } });
    expect(await row()).toBe(`${set(ALICE, CAROL)} ${set(CAROL)}`);
    revokeStatus = 204;
    expect((await act("remove-admin", ALICE)).body["code"]).toBe("last-admin");
    expect((await act("remove-admin", CAROL, { key })).status).toBe(200);
    expect(await row()).toBe(`${set(ALICE)} {}`);
    expect(await audits()).toEqual([[ALICE, "remove-admin", CAROL]]);
  });

  it("making them an admin again undoes a removal that stopped", async () => {
    revokeStatus = 503;
    await act("remove-admin", CAROL);
    expect((await act("make-admin", CAROL)).status).toBe(200);
    expect(await row()).toBe(`${set(ALICE, CAROL)} {}`);
    revokeStatus = 204;
    expect((await act("remove-admin", ALICE)).status).toBe(200);
  });

  it.each(["PUT", "POST"])("a deactivation Keycloak stops at its %s can be sent again, and reactivating instead leaves no admin half removed", async (method) => {
    const stop = () => (s.keycloak.changing = (call) => Promise.resolve(call.startsWith(method) ? "down" : "done"));
    stop();
    const key = randomUUID();
    expect(await act("deactivate", CAROL, { key })).toMatchObject({ status: 503, body: { code: "unavailable" } });
    s.keycloak.changing = () => Promise.resolve("done");
    expect((await act("deactivate", CAROL, { key })).status).toBe(200);
    expect([enabled(CAROL), s.keycloak.signedOut, await row()]).toEqual([false, [CAROL], `${set(ALICE)} {}`]);

    await act("reactivate", CAROL);
    await act("make-admin", CAROL);
    stop();
    await act("deactivate", CAROL);
    // Still active, they may still be an admin, so the list says so. Turned off, reactivating them ends it.
    expect(await list()).toContainEqual(expect.objectContaining({ id: CAROL, admin: enabled(CAROL) }));
    s.keycloak.changing = () => Promise.resolve("done");
    s.keycloak.signedOut.length = 0;
    const wasOff = !enabled(CAROL);
    expect((await act("reactivate", CAROL)).status).toBe(200);
    expect([enabled(CAROL), s.keycloak.signedOut, await row()]).toEqual([true, wasOff ? [CAROL] : [], `${set(ALICE)} {}`]);
  });

  it("an admin whose removal has started may only finish their own", async () => {
    await pg.admin(`update organisations set admins_leaving = '${set(CAROL)}' where id = '${TENANT_A}'`, "people");
    expect((await act("make-admin", CAROL, { as: CAROL })).status).toBe(403);
    expect((await act("deactivate", DAVE, { as: CAROL })).status).toBe(403);
    expect((await act("remove-admin", CAROL, { as: CAROL })).status).toBe(200);
    expect(await row()).toBe(`${set(ALICE)} {}`);
  });

  it("answers 504 when Keycloak outlasts the request, and the next change waits for it", async () => {
    let finish = (): void => undefined;
    s.keycloak.changing = () => new Promise((resolve) => (finish = () => resolve("done")));
    expect(await act("deactivate", DAVE)).toMatchObject({ status: 504, body: { code: "deadline-exceeded" } });
    s.keycloak.changing = () => Promise.resolve("done");
    const next = act("reactivate", DAVE);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(enabled(DAVE)).toBe(true);
    finish();
    expect((await next).status).toBe(200);
    expect(enabled(DAVE)).toBe(true);
  }, 40_000);

  it("emails a link to choose a new password, for 30 minutes, and says why when it can't", async () => {
    expect(await act("reset-password", DAVE)).toEqual({ status: 200, body: { id: DAVE } });
    expect(s.keycloak.mail).toEqual(['dave@example.test ["UPDATE_PASSWORD"] ?lifespan=1800&client_id=setpiece-alpha-web']);
    expect(await audits()).toEqual([[ALICE, "reset-password", DAVE]]);
    expect((await act("reset-password", CAROL)).body["code"]).toBe("no-email");
    expect((await act("reset-password", LEFT)).body["code"]).toBe("member-deactivated");
    s.keycloak.sending = () => Promise.resolve("unsent");
    expect(await act("reset-password", DAVE)).toMatchObject({ status: 503, body: { code: "email-not-sent", retryable: true } });
    expect(await audits()).toHaveLength(1);
    expect(s.lines.join("")).not.toContain("example.test");
  });
});
