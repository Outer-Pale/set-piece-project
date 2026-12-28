// JiT (plan 3.5): what an admin's change to a person leaves behind when it overlaps another, stops half-way or is sent twice.
// One active admin has to be left each time, no other organisation may be touched, and nothing stored may name anyone.
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createOutbound, type Outbound } from "@outer-pale/chassis-core";
import { migrate, type Db } from "@outer-pale/chassis-db";
import { readOutbox, startTestPostgres, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { openAuthz } from "../src/authz.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { makeFirstAdmin } from "../src/first-admin.ts";
import { recordOrganisations } from "../src/organisations.ts";
import { startPeople } from "./fixtures/app.ts";
import { id, TENANT_A, TENANT_B } from "./fixtures/keycloak.ts";

const [ALICE, CAROL, DAVE, ZED] = [id(1), id(3), id(4), id(9)];
const serviceDir = fileURLToPath(new URL("..", import.meta.url));
const logger = createChassisLogger({ service: "people", write: () => undefined });

let pg: TestPostgres;
let db: Db<DB>;
let outbound: Outbound;
let permissions: Server;
let permissionsUrl: string;
let s: Awaited<ReturnType<typeof startPeople>>;
/** The revokes permissions was asked for, and what it answers them with. */
let revokes: { user: string; version: number }[];
let revokeStatus: number;

const act = (action: string, person: string, { as = ALICE, key }: { as?: string; key?: string } = {}) =>
  s.change("POST", `/v1/people/members/${person}/${action}`, {}, key, TENANT_A, as);
const set = (...ids: string[]) => `{${ids.join(",")}}`;
const row = (tenant = TENANT_A) =>
  pg.admin(`select admins::text || ' ' || admins_leaving::text from organisations where id = '${tenant}'`, "people");
const setAdmins = (tenant: string, ...ids: string[]) => pg.admin(`update organisations set admins = '${set(...ids)}' where id = '${tenant}'`, "people");
const account = (person: string) => s.keycloak.members.get(TENANT_A)!.find((m) => m.id === person)!;
const isAdmin = async (person: string) => (await s.asPerson("/v1/people/me", TENANT_A, undefined, person)).body["admin"];
const audits = async () =>
  (await readOutbox(pg, "people")).filter((r) => r.type === "people.audit.person.v1").map((r) => (r.payload as { action: string }).action);

beforeAll(async () => {
  // Stands in for edge-auth and permissions, and passes each change on to the fake OpenFGA.
  permissions = createServer((req, res) => {
    let text = "";
    req.on("data", (chunk) => (text += String(chunk)));
    req.on("end", () => {
      if (req.url === "/v1/service-tokens") {
        return void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ access_token: "stub", expires_in: 60 }));
      }
      const { user, object, version } = JSON.parse(text) as { user: string; object: string; version: number };
      if (req.url === "/v1/grants") s.openfga.allow(user, "can_manage_people", object);
      else {
        revokes.push({ user, version });
        if (revokeStatus !== 204) return void res.writeHead(revokeStatus).end();
        s.openfga.revoke(user, "can_manage_people", object);
      }
      res.writeHead(204).end();
    });
  });
  await new Promise<void>((resolve) => permissions.listen(0, "127.0.0.1", resolve));
  permissionsUrl = `http://127.0.0.1:${(permissions.address() as AddressInfo).port}`;
  pg = await startTestPostgres({ services: ["people"] });
  const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
  await migrate({ service: "people", settings, password: pg.password, serviceDir });
  outbound = createOutbound({ targets: { openfga: { url: permissionsUrl }, permissions: { url: permissionsUrl }, edgeAuth: { url: permissionsUrl } }, report: () => undefined });
  const authz = openAuthz({ outbound, settings: { url: permissionsUrl, storeId: "store", modelId: "model" }, key: "key", clientSecret: "secret", logger });
  db = openDb({ service: "people", settings, password: pg.password, authz });
}, 180_000);
afterAll(async () => {
  await db?.destroy();
  await outbound?.close();
  await pg?.stop();
  await new Promise((resolve) => permissions.close(resolve));
}, 60_000);
beforeEach(async () => {
  revokes = [];
  revokeStatus = 204;
  await pg.admin("truncate organisations, chassis_outbox, chassis_idempotency", "people");
  await recordOrganisations(db, [TENANT_A, TENANT_B]);
  await setAdmins(TENANT_A, ALICE, CAROL);
  s = await startPeople(db, permissionsUrl);
  s.keycloak.members.get(TENANT_A)!.push({ id: DAVE, username: "dave", enabled: true, firstName: "Davina", lastName: "Quill", email: "davina@example.test" });
  for (const one of [ALICE, CAROL]) s.openfga.allow(`user:${one}`, "can_manage_people", `tenant:${TENANT_A}`);
});
afterEach(() => s.close());

it("jit-members-three-leave: when all three admins turn their own accounts off at once, one stays an active admin", async () => {
  await setAdmins(TENANT_A, ALICE, CAROL, DAVE);
  s.openfga.allow(`user:${DAVE}`, "can_manage_people", `tenant:${TENANT_A}`);
  const everyone = [ALICE, CAROL, DAVE];
  const answers = await Promise.all(everyone.map((one) => act("deactivate", one, { as: one })));
  expect(answers.map((a) => a.status).sort(), JSON.stringify(answers)).toEqual([200, 200, 409]);
  const stayed = everyone[answers.findIndex((a) => a.status === 409)]!;
  expect(answers.find((a) => a.status === 409)?.body["code"]).toBe("last-admin");
  expect(await row()).toBe(`${set(stayed)} {}`);
  expect(everyone.filter((one) => account(one).enabled)).toEqual([stayed]);
  expect(await isAdmin(stayed)).toBe(true);
});

it("jit-members-revoke-stands: a removal the database refuses after its revoke leaves the other admin in place, and sending it again finishes it", async () => {
  await pg.admin("create function jit_refuse() returns trigger language plpgsql as $$ begin raise exception 'refused by the test'; end $$", "people");
  await pg.admin("create trigger jit_refuse before update on organisations for each row when (new.admins is distinct from old.admins) execute function jit_refuse()", "people");
  const key = randomUUID();
  try {
    expect((await act("remove-admin", CAROL, { key })).status).toBeGreaterThanOrEqual(500);
  } finally {
    await pg.admin("drop trigger jit_refuse on organisations", "people");
    await pg.admin("drop function jit_refuse()", "people");
  }
  // Carol has lost the role, whatever the row says, so Alice is the only admin left.
  expect(await isAdmin(CAROL)).toBe(false);
  for (const action of ["remove-admin", "deactivate"]) {
    expect(await act(action, ALICE), action).toMatchObject({ status: 409, body: { code: "last-admin" } });
  }
  expect([account(ALICE).enabled, await isAdmin(ALICE), await audits()]).toEqual([true, true, []]);

  expect(await act("remove-admin", CAROL, { key })).toEqual({ status: 200, body: { id: CAROL } });
  expect([await row(), await audits()]).toEqual([`${set(ALICE)} {}`, ["remove-admin"]]);
  expect(revokes.every((r) => r.user === `user:${CAROL}`)).toBe(true);
});

it("jit-members-other-organisation: a removal that stops, and is then finished, changes nothing in another organisation's row", async () => {
  await setAdmins(TENANT_B, ZED, CAROL);
  const other = () => pg.admin(`select version || ' ' || admins::text || ' ' || admins_leaving::text from organisations where id = '${TENANT_B}'`, "people");
  const before = await other();
  revokeStatus = 503;
  expect((await act("remove-admin", CAROL)).status).toBe(503);
  expect([await row(), await other()]).toEqual([`${set(ALICE, CAROL)} ${set(CAROL)}`, before]);
  revokeStatus = 204;
  expect((await act("remove-admin", CAROL)).status).toBe(200);
  expect([await row(), await other()]).toEqual([`${set(ALICE)} {}`, before]);
});

it("jit-members-made-while-deactivated: someone made an admin and deactivated at once ends deactivated and without the role", async () => {
  for (const actions of [["make-admin", "deactivate"], ["deactivate", "make-admin"]]) {
    const answers = await Promise.all(actions.map((action) => act(action, DAVE, { as: action === "deactivate" ? ALICE : CAROL })));
    const by = Object.fromEntries(actions.map((action, n) => [action, answers[n]!]));
    expect(by["deactivate"]!.status, JSON.stringify(answers)).toBe(200);
    // Whichever came first: a refusal says why.
    if (by["make-admin"]!.status !== 200) expect(by["make-admin"]).toMatchObject({ status: 409, body: { code: "member-deactivated" } });
    expect([account(DAVE).enabled, await row(), await isAdmin(DAVE)]).toEqual([false, `${set(ALICE, CAROL)} {}`, false]);
    expect((await act("reactivate", DAVE)).status).toBe(200);
    expect([account(DAVE).enabled, await isAdmin(DAVE)]).toEqual([true, false]);
  }
});

it("jit-members-nothing-named: no change stores the person's name or address, and a repeat gets the same answer and no second email", async () => {
  for (const action of ["make-admin", "remove-admin", "reset-password", "deactivate", "reactivate"]) {
    const key = randomUUID();
    const first = await act(action, DAVE, { key });
    expect(first, action).toEqual({ status: 200, body: { id: DAVE } });
    expect(await act(action, DAVE, { key }), action).toEqual(first);
  }
  expect(s.keycloak.mail).toHaveLength(1);
  const stored = await pg.admin("select string_agg(i::text, ' ') from chassis_idempotency i", "people");
  expect(stored).toContain(DAVE);
  const kept = `${stored} ${JSON.stringify(await readOutbox(pg, "people"))} ${s.lines.join("")}`;
  for (const personal of ["Davina", "Quill", "davina@example.test"]) expect(kept).not.toContain(personal);
  expect(await audits()).toEqual(["make-admin", "remove-admin", "reset-password", "deactivate", "reactivate"]);
});

it("jit-members-reset-twin: one reset sent twice at once, under one Idempotency-Key, emails one link", async () => {
  s.keycloak.sending = async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    return "sent";
  };
  const key = randomUUID();
  const answers = await Promise.all([act("reset-password", DAVE, { key }), act("reset-password", DAVE, { key })]);
  // The second may be told that the first is still running.
  expect(answers.map((a) => a.status).sort()[0], JSON.stringify(answers)).toBe(200);
  for (const a of answers) if (a.status !== 200) expect(a.body["code"]).toBe("idempotency-in-progress");
  expect(await audits()).toEqual(["reset-password"]);
  expect(s.keycloak.mail).toHaveLength(1);
});

it("jit-members-admin-gone: an admin whose account has left the organisation does not count as the one who is left", async () => {
  s.keycloak.members.set(TENANT_A, s.keycloak.members.get(TENANT_A)!.filter((m) => m.id !== CAROL));
  for (const action of ["remove-admin", "deactivate"]) {
    expect(await act(action, ALICE), action).toMatchObject({ status: 409, body: { code: "last-admin" } });
  }
  expect([account(ALICE).enabled, await isAdmin(ALICE), revokes]).toEqual([true, true, []]);
});

it("jit-members-first-admin-stays-removed: a restart neither gives a removed first admin the role back nor drops the admins made since", async () => {
  await setAdmins(TENANT_A);
  s.openfga.revoke(`user:${ALICE}`, "can_manage_people", `tenant:${TENANT_A}`);
  const start = () => makeFirstAdmin({ db, keycloak: { memberNamed: () => Promise.resolve(account(ALICE)) }, logger }, [TENANT_A], "alice");
  await start();
  expect([await row(), await isAdmin(ALICE)]).toEqual([`${set(ALICE)} {}`, true]);
  expect((await act("make-admin", DAVE)).status).toBe(200);
  expect((await act("remove-admin", ALICE, { as: DAVE })).status).toBe(200);
  await start();
  expect([await row(), await isAdmin(ALICE), await isAdmin(DAVE)]).toEqual([`${set(DAVE)} {}`, false, true]);
});
