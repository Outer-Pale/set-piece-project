import { createInternalTokenVerifier } from "@outer-pale/chassis-http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_EDGE_ISSUER } from "../src/config.ts";
import { startEdgeAuth, type Running } from "./fixtures/app.ts";
import { DEV_TENANT_ID, input, keycloakToken, SUB } from "./fixtures/keycloak.ts";

describe("edge-auth over HTTP", () => {
  let r: Running;
  beforeAll(async () => {
    r = await startEdgeAuth();
  });
  afterAll(async () => {
    await r.close();
  });

  const post = (body: unknown, raw?: string) =>
    fetch(`${r.url}/v1/authorize`, { method: "POST", headers: { "content-type": "application/json" }, body: raw ?? JSON.stringify(body) });

  it("POST /v1/authorize returns the three headers, and the token verifies against the JWKS route", async () => {
    const res = await post(input(await keycloakToken(r.keycloak)));
    expect(res.status).toBe(200);
    const token = res.headers.get("x-chassis-internal-token");
    expect(token).toBeTruthy();
    expect(res.headers.get("x-chassis-correlation-id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get("x-chassis-budget-ms")).toBe("15000");
    expect(await res.text()).toBe("");

    const verify = createInternalTokenVerifier({ audience: "sample", issuer: DEFAULT_EDGE_ISSUER, jwksUrl: `${r.url}/.well-known/jwks.json` });
    const claims = await verify(token as string);
    expect(claims).toMatchObject({ aud: "sample", tenant: DEV_TENANT_ID, sub: SUB, client_id: "setpiece-test" });
    expect(claims.exp - claims.iat).toBe(60);
  });

  it("GET /.well-known/jwks.json serves one Ed25519 key with Cache-Control max-age=60", async () => {
    const res = await fetch(`${r.url}/.well-known/jwks.json`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("max-age=60");
    const { keys } = (await res.json()) as { keys: Record<string, string>[] };
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatchObject({ kty: "OKP", crv: "Ed25519", alg: "EdDSA", use: "sig" });
    expect(keys[0]?.["kid"]).toBeTruthy();
    expect(keys[0]?.["x"]).toBeTruthy();
    expect(keys[0]).not.toHaveProperty("d");
  });

  it("a refusal answers its status with a Problem body and no token header", async () => {
    const res = await post(input(await keycloakToken(r.keycloak, { typ: "JWT" })));
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(res.headers.get("x-chassis-internal-token")).toBeNull();
    expect(await res.json()).toMatchObject({ status: 401, code: "unauthenticated", retryable: false });
  });

  it("a missing Authorization is a 401 and an extra body member is a 400", async () => {
    expect((await post(input(undefined))).status).toBe(401);
    const extra = await post({ ...input(await keycloakToken(r.keycloak)), admin: true });
    expect(extra.status).toBe(400);
    expect(extra.headers.get("content-type")).toContain("application/problem+json");
  });

  it("a 17 KiB body is refused with 413", async () => {
    const res = await post(undefined, JSON.stringify({ ...input("x"), path: "p".repeat(17 * 1024) }));
    expect(res.status).toBe(413);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
  });
});
