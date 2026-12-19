import { createInternalTokenVerifier } from "@outer-pale/chassis-http";
import { decodeJwt } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_EDGE_ISSUER } from "../src/config.ts";
import { startEdgeAuth, type Running } from "./fixtures/app.ts";
import { DEV_TENANT_ID } from "./fixtures/keycloak.ts";

const SECRET = "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6";

describe("service-token-route", () => {
  let r: Running;
  beforeAll(async () => {
    r = await startEdgeAuth({ calls: { sample: ["permissions"] }, clientSecrets: new Map([["sample", SECRET]]) });
  });
  afterAll(async () => {
    await r.close();
  });

  const basic = (name: string, secret: string) => `Basic ${Buffer.from(`${name}:${secret}`).toString("base64")}`;
  const post = (authorization: string | undefined, body: unknown) =>
    fetch(`${r.url}/v1/service-tokens`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(authorization === undefined ? {} : { authorization }) },
      body: JSON.stringify(body),
    });

  it("sample gets a token for permissions", async () => {
    const res = await post(basic("sample", SECRET), { audience: "permissions", tenant: DEV_TENANT_ID });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { access_token: string; token_type: string; expires_in: number };
    expect(body.token_type).toBe("Bearer");
    expect(body.expires_in).toBe(60);
    const claims = decodeJwt(body.access_token);
    expect(claims).toMatchObject({ sub: "svc:sample", client_id: "svc:sample", aud: "permissions", tenant: DEV_TENANT_ID });
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(60);

    const verify = createInternalTokenVerifier({ audience: "permissions", issuer: DEFAULT_EDGE_ISSUER, jwksUrl: `${r.url}/.well-known/jwks.json` });
    expect(await verify(body.access_token)).toMatchObject({ sub: "svc:sample" });
  });

  it("service-token-log-no-secret: the token.issued line has sub, aud, tenant and jti, and no token or secret", async () => {
    const res = await post(basic("sample", SECRET), { audience: "permissions", tenant: DEV_TENANT_ID });
    const { access_token } = (await res.json()) as { access_token: string };
    const issued = r.lines.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l["event"] === "token.issued" && l["kind"] === "service");
    const line = issued[issued.length - 1];
    expect(line).toMatchObject({ sub: "svc:sample", aud: "permissions", tenant: DEV_TENANT_ID, jti: decodeJwt(access_token).jti });
    const all = r.lines.join("\n");
    expect(all).not.toContain(access_token);
    expect(all).not.toContain(SECRET);
    expect(all).not.toContain(Buffer.from(`sample:${SECRET}`).toString("base64"));
  });

  it("a refusal is a Problem with no token", async () => {
    const res = await post(basic("sample", "wrong"), { audience: "permissions", tenant: DEV_TENANT_ID });
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(await res.json()).toMatchObject({ status: 401, code: "unauthenticated" });
  });

  it("service-token-slowdown: the sixth bad attempt is 429 with Retry-After", async () => {
    const slow = await startEdgeAuth({ calls: { sample: ["permissions"] }, clientSecrets: new Map([["sample", SECRET]]) });
    try {
      const go = (secret: string) =>
        fetch(`${slow.url}/v1/service-tokens`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: basic("sample", secret) },
          body: JSON.stringify({ audience: "permissions", tenant: DEV_TENANT_ID }),
        });
      for (let i = 0; i < 5; i++) expect((await go("bad")).status).toBe(401);
      const res = await go(SECRET);
      expect(res.status).toBe(429);
      expect(await res.json()).toMatchObject({ status: 429, code: "too-many-requests" });
      expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    } finally {
      await slow.close();
    }
  });
});
