import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CALLER, startPeople } from "./fixtures/app.ts";
import { id, SECRET, TENANT_A, TENANT_B, TENANT_EMPTY } from "./fixtures/keycloak.ts";

const ALICE = { id: id(1), name: "Alice Example", email: "alice@example.test" };
let s: Awaited<ReturnType<typeof startPeople>>;
beforeEach(async () => {
  s = await startPeople();
});
afterEach(() => s.close());

describe("GET /v1/people", () => {
  it("gives a person the active people of their own organisation, and nothing else about them", async () => {
    expect(await s.asPerson("/v1/people")).toEqual({ status: 200, body: { items: [ALICE, { id: id(3) }] } });
    expect((await s.asPerson("/v1/people", TENANT_B)).body).toEqual({ items: [{ id: id(9), name: "Zed Other", email: "zed@example.test" }] });
  });

  it("refuses a service", async () => {
    expect((await s.asService("/v1/people")).status).toBe(403);
    expect(s.keycloak.calls).toEqual([]);
  });

  it("pages by id, says when there is more, and keeps its place when the last person seen has left", async () => {
    const first = await s.asPerson("/v1/people?pageSize=1");
    expect(first.body["items"]).toEqual([ALICE]);
    const members = s.keycloak.members.get(TENANT_A) ?? [];
    s.keycloak.members.set(TENANT_A, members.filter((m) => m.id !== id(1)));
    const second = await s.asPerson(`/v1/people?pageSize=1&pageToken=${String(first.body["nextPageToken"])}`);
    expect(second.body).toEqual({ items: [{ id: id(3) }] });
  });

  it("refuses a page token it did not issue, and a page size over 500", async () => {
    expect(await s.asPerson("/v1/people?pageToken=nope")).toMatchObject({ status: 400, body: { code: "invalid-page-token" } });
    expect((await s.asPerson("/v1/people?pageSize=501")).status).toBe(400);
  });

  it("reads every member when Keycloak needs more than one page", async () => {
    const many = Array.from({ length: 1201 }, (_, n) => ({ id: id(n + 1), username: `p${n}`, enabled: true }));
    s.keycloak.members.set(TENANT_A, many);
    const seen: unknown[] = [];
    let token: unknown;
    do {
      const { body } = await s.asPerson(`/v1/people?pageSize=500${token === undefined ? "" : `&pageToken=${String(token)}`}`);
      seen.push(...(body["items"] as { id: string }[]).map((p) => p.id));
      token = body["nextPageToken"];
    } while (token !== undefined);
    expect(seen).toEqual(many.map((m) => m.id));
  });
});

describe("GET /v1/people/me", () => {
  it("says whether the caller is an admin of their own organisation, and nothing else", async () => {
    expect(await s.asPerson("/v1/people/me")).toEqual({ status: 200, body: { admin: false } });
    s.openfga.allow(`user:${CALLER}`, "can_manage_people", `tenant:${TENANT_A}`);
    expect(await s.asPerson("/v1/people/me")).toEqual({ status: 200, body: { admin: true } });
    expect((await s.asPerson("/v1/people/me", TENANT_B)).body).toEqual({ admin: false });
    expect(s.keycloak.calls).toEqual([]);
  });

  it("answers 503, never no, when OpenFGA does not", async () => {
    s.openfga.failNext(5, "503");
    expect(await s.asPerson("/v1/people/me")).toMatchObject({ status: 503, body: { retryable: true } });
  });

  it("refuses a service", async () => {
    expect((await s.asService("/v1/people/me")).status).toBe(403);
  });
});

describe("GET /v1/people/{id}/active", () => {
  const active = (person: string, tenant?: string) => s.asService(`/v1/people/${person}/active`, tenant);

  it("answers yes only for an active person of the caller's organisation, and says nothing more", async () => {
    expect(await active(id(1))).toEqual({ status: 200, body: { active: true } });
    expect(await active(id(2))).toEqual({ status: 200, body: { active: false } });
    expect(await active(id(9))).toEqual({ status: 200, body: { active: false } });
    expect(await active(id(9), TENANT_B)).toEqual({ status: 200, body: { active: true } });
    expect(await active(id(77))).toEqual({ status: 200, body: { active: false } });
  });

  it("answers no for an id that is not a person id, without asking Keycloak", async () => {
    for (const bad of ["made-up", "..%2F..%2Fusers"]) expect((await active(bad)).body).toEqual({ active: false });
    expect(s.keycloak.calls).toEqual([]);
  });

  it("refuses a person", async () => {
    expect((await s.asPerson(`/v1/people/${id(1)}/active`)).status).toBe(403);
  });
});

describe("when Keycloak cannot give a sound answer", () => {
  const unavailable = { status: 503, body: { code: "unavailable", retryable: true } };
  const both = async () => [await s.asPerson("/v1/people"), await s.asService(`/v1/people/${id(1)}/active`)];

  it("an unknown organisation is a fault", async () => {
    const tenant = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    expect(await s.asPerson("/v1/people", tenant)).toMatchObject(unavailable);
    expect(await s.asService(`/v1/people/${id(1)}/active`, tenant)).toMatchObject(unavailable);
  });

  it("an organisation with no members is a fault, because too few rights look the same", async () => {
    expect(await s.asPerson("/v1/people", TENANT_EMPTY)).toMatchObject(unavailable);
  });

  it.each([
    ["403", 403, "{}"],
    ["500", 500, "{}"],
    ["503", 503, "{}"],
    ["a page that is not JSON", 200, "<html>"],
    ["JSON of another shape", 200, '{"people":[]}'],
    ["members with no enabled flag", 200, `[{"id":"${id(1)}"}]`],
  ])("%s is a fault, logged without the answer", async (_name, status, body) => {
    s.keycloak.override = (res) => res.writeHead(status).end(body);
    for (const answer of await both()) expect(answer).toMatchObject(unavailable);
    expect(s.lines.filter((l) => l.includes('"keycloak.fault"'))).toHaveLength(2);
  });

  it("Keycloak being down is a fault", async () => {
    await s.keycloak.close();
    for (const answer of await both()) expect(answer).toMatchObject(unavailable);
  });

  it("a Keycloak that does not answer is a fault within the time budget", async () => {
    s.keycloak.override = () => undefined;
    expect(await s.asPerson("/v1/people", TENANT_A, { "x-chassis-budget-ms": "300" })).toMatchObject(unavailable);
  });
});

describe("the Keycloak login", () => {
  it("reuses its token, and gets a new one when Keycloak refuses it", async () => {
    await s.asPerson("/v1/people");
    await s.asPerson("/v1/people");
    expect(s.keycloak.tokensIssued).toBe(1);
    s.keycloak.forgetTokens();
    expect((await s.asPerson("/v1/people")).status).toBe(200);
    expect(s.keycloak.tokensIssued).toBe(2);
  });

  it("writes no name, email, token or secret to the log", async () => {
    const { body } = await s.asPerson("/v1/people?pageSize=1");
    await s.asPerson(`/v1/people?pageToken=${String(body["nextPageToken"])}`);
    await s.asService(`/v1/people/${id(1)}/active`);
    s.keycloak.override = (res) => res.writeHead(500).end("alice@example.test");
    await s.asPerson("/v1/people");
    expect(s.lines.length).toBeGreaterThan(0);
    const log = s.lines.join("\n");
    for (const secret of ["Alice", "alice@", "token-1", SECRET]) expect(log).not.toContain(secret);
    expect(Buffer.from(String(body["nextPageToken"]).split(".")[0] ?? "", "base64url").toString()).toBe(id(1));
  });
});
