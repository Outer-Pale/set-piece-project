import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serviceToken, createThrottle } from "../src/service-token.ts";
import { InternalTokenClaims } from "@outer-pale/chassis-http";
import Value from "typebox/value";
import { decodeJwt } from "jose";
import type { ServiceTokenDeps, ServiceTokenInput } from "../src/types.ts";
import { clients, DEV_TENANT_ID, startWorld, type World } from "./fixtures/keycloak.ts";

const SECRET = "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6";
const NIL = "00000000-0000-0000-0000-000000000000";
const basic = (name: string, secret: string): string => `Basic ${Buffer.from(`${name}:${secret}`).toString("base64")}`;

let w: World;
let now: number;
beforeAll(async () => {
  w = await startWorld();
  now = w.now;
});
afterAll(async () => {
  await w.close();
});

const deps = (clock: () => number = () => now): ServiceTokenDeps => ({
  ...w.deps,
  clients: { ...clients, calls: { sample: ["permissions"] } },
  clock,
  clientSecrets: new Map([["sample", SECRET], ["other", "Zz9Yy8Xx7Ww6Vv5Uu4Tt3Ss2Rr1Qq0Pp"]]),
  throttle: createThrottle(),
});
const input = (over: Partial<ServiceTokenInput> = {}): ServiceTokenInput => ({
  authorization: basic("sample", SECRET),
  audience: "permissions",
  tenant: DEV_TENANT_ID,
  remote: "10.0.0.1",
  ...over,
});

describe("service-token", () => {
  it("service-token-claims-valid: the minted claims pass InternalTokenClaims", async () => {
    const r = await serviceToken(input(), deps());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const claims = decodeJwt(r.token);
    expect(Value.Check(InternalTokenClaims, claims)).toBe(true);
    expect(claims["sub"]).toBe("svc:sample");
    expect(claims).not.toHaveProperty("act");
  });

  it("service-token-wrong-secret-401: a wrong secret, an unknown service and no header give the same 401", async () => {
    const wrong = await serviceToken(input({ authorization: basic("sample", "nope") }), deps());
    const unknown = await serviceToken(input({ authorization: basic("ghost", SECRET) }), deps());
    const none = await serviceToken(input({ authorization: undefined }), deps());
    for (const r of [wrong, unknown, none]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.status).toBe(401);
    }
    expect(JSON.stringify(wrong)).toBe(JSON.stringify(unknown));
    expect(JSON.stringify(wrong)).toBe(JSON.stringify(none));
  });

  it("service-token-audience-not-in-calls-403: sample asking for edge-auth gets 403", async () => {
    const r = await serviceToken(input({ audience: "edge-auth" }), deps());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });

  it("a service with no calls entry cannot ask for anything", async () => {
    const r = await serviceToken(input({ authorization: basic("other", "Zz9Yy8Xx7Ww6Vv5Uu4Tt3Ss2Rr1Qq0Pp") }), deps());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });

  it("service-token-unknown-tenant-403: a tenant not in tenants.yaml gets 403", async () => {
    const r = await serviceToken(input({ tenant: "11111111-1111-4111-8111-111111111111" }), deps());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });

  it("service-token-reserved-tenant-403: the reserved tenant gets 403", async () => {
    const r = await serviceToken(input({ tenant: NIL }), deps());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
  });

  it("service-token-slowdown: after 5 failures from one address the next attempt gets 429 with a wait", async () => {
    let t = now;
    const d = deps(() => t);
    for (let i = 0; i < 5; i++) {
      const r = await serviceToken(input({ authorization: basic("sample", `bad${i}`) }), d);
      expect(r.ok === false && r.status).toBe(401);
    }
    const blocked = await serviceToken(input(), d);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.status).toBe(429);
      expect(blocked.problem.code).toBe("too-many-requests");
      expect(blocked.retryAfterS).toBeGreaterThan(0);
    }
    // another address is not slowed, and the window passes
    expect((await serviceToken(input({ remote: "10.0.0.2" }), d)).ok).toBe(true);
    t += 61_000;
    expect((await serviceToken(input(), d)).ok).toBe(true);
  });
});
