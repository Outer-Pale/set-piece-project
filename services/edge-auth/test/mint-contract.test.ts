import { createInternalTokenVerifier } from "@outer-pale/chassis-http";
import { decodeProtectedHeader, decodeJwt } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { authorize } from "../src/authorize.ts";
import { DEFAULT_EDGE_ISSUER } from "../src/config.ts";
import { DEV_TENANT_ID, input, keycloakToken, startWorld, SUB, type World } from "./fixtures/keycloak.ts";

describe("authorize -> chassis-http verifier", () => {
  let w: World;
  beforeAll(async () => {
    w = await startWorld();
  });
  afterAll(async () => {
    await w.close();
  });

  it("a Keycloak token for the dev tenant becomes an internal token chassis-http accepts for sample", async () => {
    const result = await authorize(input(await keycloakToken(w.keycloak)), w.deps);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const verify = createInternalTokenVerifier({ audience: "sample", issuer: DEFAULT_EDGE_ISSUER, jwksUrl: w.edge.url });
    const claims = await verify(result.internalToken);

    expect(claims.exp - claims.iat).toBe(60);
    expect(claims.aud).toBe("sample");
    expect(claims.iss).toBe("http://edge-auth:8080");
    expect(claims.tenant).toBe(DEV_TENANT_ID);
    expect(claims.sub).toBe(SUB);
    expect(claims.client_id).toBe("setpiece-test");
    expect(claims.scope).toBe("openid organization");
    expect(decodeProtectedHeader(result.internalToken)).toMatchObject({ alg: "EdDSA", typ: "at+jwt", kid: w.edge.kid });
    expect(w.edge.publicJwk).toBeDefined();
    expect(result.budgetMs).toBe(15000);
    expect(result.correlationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(decodeJwt(result.internalToken)).not.toHaveProperty("act");
  });

  // Plan 3.6. What Keycloak writes was seen with keycloak/init/two-step-check.mjs.
  it.each([
    ["a password alone", { acr: "1", amr: [] }, "openid organization"],
    ["the code", { acr: "1", amr: ["otp"] }, "openid organization two-step"],
    ["an app set up when asked for two steps", { acr: "2", amr: [] }, "openid organization two-step"],
    ["both", { acr: "2", amr: ["otp"] }, "openid organization two-step"],
    ["claims of another shape", { acr: 2, amr: "otp" }, "openid organization"],
    ["a scope of that name, with a password alone", { acr: "1", scope: "openid two-step" }, "openid"],
    ["the code and no scope", { amr: ["otp"], scope: "" }, "two-step"],
  ])("a session that used %s", async (_name, claims, scope) => {
    const result = await authorize(input(await keycloakToken(w.keycloak, { claims })), w.deps);
    if (!result.ok) throw new Error("expected ok");
    expect(decodeJwt(result.internalToken)["scope"]).toBe(scope);
  });

  it("the token is addressed to the route's service and refused by another", async () => {
    const result = await authorize(input(await keycloakToken(w.keycloak)), w.deps);
    if (!result.ok) throw new Error("expected ok");
    const other = createInternalTokenVerifier({ audience: "permissions", issuer: DEFAULT_EDGE_ISSUER, jwksUrl: w.edge.url });
    await expect(other(result.internalToken)).rejects.toMatchObject({ problem: { status: 401 } });
  });

  it("each token gets a fresh jti and correlation id; an absent scope is an empty string", async () => {
    const t = await keycloakToken(w.keycloak, { omit: ["scope"] });
    const a = await authorize(input(t), w.deps);
    const b = await authorize(input(t), w.deps);
    if (!a.ok || !b.ok) throw new Error("expected ok");
    expect(decodeJwt(a.internalToken).jti).not.toBe(decodeJwt(b.internalToken).jti);
    expect(a.correlationId).not.toBe(b.correlationId);
    expect(decodeJwt(a.internalToken)["scope"]).toBe("");
  });
});
