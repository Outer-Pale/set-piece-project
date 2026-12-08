import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEdgeAuth, type Running } from "./fixtures/app.ts";
import { DEV_TENANT_ID, input, keycloakToken, SUB } from "./fixtures/keycloak.ts";

describe("the issue log", () => {
  let r: Running;
  let accessToken: string;
  beforeAll(async () => {
    r = await startEdgeAuth();
    accessToken = await keycloakToken(r.keycloak);
  });
  afterAll(async () => {
    await r.close();
  });

  const post = (body: unknown) =>
    fetch(`${r.url}/v1/authorize`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("one successful authorize writes exactly one issue line with the claims", async () => {
    const before = r.lines.length;
    const res = await post(input(accessToken));
    expect(res.status).toBe(200);
    const issued = r.lines.slice(before).map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l["event"] === "token.issued");
    expect(issued).toHaveLength(1);
    expect(issued[0]).toMatchObject({
      service: "edge-auth",
      aud: "sample",
      tenant: DEV_TENANT_ID,
      sub: SUB,
      client_id: "setpiece-test",
      lifetime_s: 60,
    });
    expect(typeof issued[0]?.["jti"]).toBe("string");
  });

  it("a refusal writes no issue line", async () => {
    const before = r.lines.length;
    expect((await post(input(await keycloakToken(r.keycloak, { typ: "JWT" })))).status).toBe(401);
    expect(r.lines.slice(before).filter((l) => l.includes("token.issued"))).toHaveLength(0);
  });

  it("no log line contains a token", async () => {
    const res = await post(input(accessToken));
    const internal = res.headers.get("x-chassis-internal-token") as string;
    expect(r.lines.length).toBeGreaterThan(0);
    for (const line of r.lines) {
      expect(line).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
      expect(line).not.toContain(internal);
      expect(line).not.toContain(accessToken);
    }
  });
});
