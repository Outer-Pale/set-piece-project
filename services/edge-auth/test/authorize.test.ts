import { PROBLEM_TYPE_BASE } from "@outer-pale/chassis-http";
import { createRemoteJWKSet } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { authorize } from "../src/authorize.ts";
import type { AuthorizeResult } from "../src/types.ts";
import {
  DEV_TENANT_ID,
  input,
  keycloakToken,
  KEYCLOAK_ISSUER,
  startWorld,
  SUB,
  type World,
} from "./fixtures/keycloak.ts";

const NIL = "00000000-0000-0000-0000-000000000000";
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString("base64url");

let w: World;
beforeAll(async () => {
  w = await startWorld();
});
afterAll(async () => {
  await w.close();
});

/** Asserts a refusal with the given status and a Problem under the D-09 base, and its code when given. */
function expectRefused(result: AuthorizeResult, status: number, code?: string): void {
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.status).toBe(status);
  expect(result.problem.status).toBe(status);
  expect(result.problem.type.startsWith(PROBLEM_TYPE_BASE)).toBe(true);
  if (code !== undefined) expect(result.problem.code).toBe(code);
}

describe("authorize: the positive path", () => {
  it("accepts a good dev-tenant token", async () => {
    const result = await authorize(input(await keycloakToken(w.keycloak)), w.deps);
    expect(result.ok).toBe(true);
  });

  it("accepts a person on a route whose callers are both", async () => {
    const route = "GET /v1/both/{id}";
    const result = await authorize(input(await keycloakToken(w.keycloak), { route, path: "/v1/both/1" }), w.deps);
    expect(result.ok).toBe(true);
  });

  it("accepts an aud that lists the edge client among others and a token 3 s past expiry (5 s tolerance)", async () => {
    const result = await authorize(input(await keycloakToken(w.keycloak, { expiresIn: -3 })), w.deps);
    expect(result.ok).toBe(true);
  });

  it("accepts the bearer scheme in any case (RFC 9110 11.1; skeleton review L4)", async () => {
    const token = await keycloakToken(w.keycloak);
    for (const scheme of ["bearer", "BEARER"]) {
      expect((await authorize({ ...input(token), authorization: `${scheme} ${token}` }, w.deps)).ok).toBe(true);
    }
  });
});

describe("authorize: 401, the token is not acceptable", () => {
  it("no authorization header", async () => {
    expectRefused(await authorize(input(undefined), w.deps), 401);
  });

  it("not a bearer header", async () => {
    const token = await keycloakToken(w.keycloak);
    expectRefused(await authorize({ ...input(token), authorization: `Basic ${token}` }, w.deps), 401);
  });

  it("malformed token", async () => {
    expectRefused(await authorize(input("not.a.jwt"), w.deps), 401);
  });

  it("expired token", async () => {
    expectRefused(await authorize(input(await keycloakToken(w.keycloak, { expiresIn: -120 })), w.deps), 401);
  });

  it("a token expired 10 s ago is refused: the clock tolerance is 5 s (skeleton review)", async () => {
    expectRefused(await authorize(input(await keycloakToken(w.keycloak, { expiresIn: -10 })), w.deps), 401);
  });

  it("typ JWT (an ID token)", async () => {
    expectRefused(await authorize(input(await keycloakToken(w.keycloak, { typ: "JWT" })), w.deps), 401);
  });

  it("HS256 signed with the realm public key", async () => {
    expectRefused(await authorize(input(await keycloakToken(w.keycloak, { alg: "HS256" })), w.deps), 401);
  });

  it("unsigned token (alg none)", async () => {
    const now = Math.floor(w.now / 1000);
    const token = `${b64({ alg: "none", typ: "at+jwt" })}.${b64({
      iss: KEYCLOAK_ISSUER,
      aud: "setpiece-edge",
      sub: SUB,
      client_id: "setpiece-test",
      jti: "x",
      iat: now,
      exp: now + 60,
      organization: { dev: { tenant_id: [DEV_TENANT_ID] } },
    })}.`;
    expectRefused(await authorize(input(token), w.deps), 401);
  });

  it("aud without the edge client", async () => {
    expectRefused(await authorize(input(await keycloakToken(w.keycloak, { aud: ["account"] })), w.deps), 401);
  });

  it("wrong iss", async () => {
    expectRefused(await authorize(input(await keycloakToken(w.keycloak, { iss: "http://keycloak:8080/realms/setpiece" })), w.deps), 401);
  });

  it("missing client_id", async () => {
    expectRefused(await authorize(input(await keycloakToken(w.keycloak, { omit: ["client_id"] })), w.deps), 401);
  });
});

describe("authorize: 403, the person is known but may not pass", () => {
  const organizationCase = async (organization: unknown): Promise<AuthorizeResult> =>
    authorize(input(await keycloakToken(w.keycloak, { claims: { organization } })), w.deps);

  it("unknown tenant alias", async () => {
    expectRefused(await organizationCase({ other: { tenant_id: ["11111111-1111-4111-8111-111111111111"] } }), 403, "forbidden");
  });

  it("nil tenant", async () => {
    expectRefused(await organizationCase({ dev: { tenant_id: [NIL] } }), 403, "forbidden");
  });

  it("no organization claim", async () => {
    expectRefused(await authorize(input(await keycloakToken(w.keycloak, { omit: ["organization"] })), w.deps), 403, "no-organization");
  });

  it("an organization claim that lists none", async () => {
    expectRefused(await organizationCase({}), 403, "no-organization");
  });

  it("two organizations", async () => {
    expectRefused(
      await organizationCase({ dev: { tenant_id: [DEV_TENANT_ID] }, other: { tenant_id: [DEV_TENANT_ID] } }),
      403,
      "forbidden",
    );
  });

  it("two tenant_id values", async () => {
    expectRefused(await organizationCase({ dev: { tenant_id: [DEV_TENANT_ID, "11111111-1111-4111-8111-111111111111"] } }), 403, "forbidden");
  });

  it("alias listed but the id differs", async () => {
    expectRefused(await organizationCase({ dev: { tenant_id: ["11111111-1111-4111-8111-111111111111"] } }), 403, "forbidden");
  });

  it("organization that is not an object", async () => {
    expectRefused(await organizationCase(["dev"]), 403, "forbidden");
  });

  it("tenant_id that is a string, not a list", async () => {
    expectRefused(await organizationCase({ dev: { tenant_id: DEV_TENANT_ID } }), 403, "forbidden");
  });

  it("route whose callers do not allow a person", async () => {
    const route = "GET /v1/jobs/{id}";
    expectRefused(await authorize(input(await keycloakToken(w.keycloak), { route, path: "/v1/jobs/1" }), w.deps), 403, "forbidden");
  });

  it("route not in clients.json", async () => {
    const route = "GET /v1/unknown";
    expectRefused(await authorize(input(await keycloakToken(w.keycloak), { route, path: "/v1/unknown" }), w.deps), 403, "forbidden");
  });

  it("route key that is an Object.prototype name", async () => {
    expectRefused(await authorize(input(await keycloakToken(w.keycloak), { route: "constructor" }), w.deps), 403, "forbidden");
  });
});

describe("authorize: other refusals", () => {
  it("400 when the method differs from the route's method", async () => {
    const result = await authorize(input(await keycloakToken(w.keycloak), { method: "DELETE" }), w.deps);
    expectRefused(result, 400);
    expect(!result.ok && result.problem.code).toBe("bad-request");
  });

  it("503 with retryable when Keycloak's key set is unreachable", async () => {
    const dead = await (async () => {
      const probe = await import("node:net").then(
        (net) =>
          new Promise<number>((resolve) => {
            const s = net.createServer().listen(0, "127.0.0.1", () => {
              const { port } = s.address() as { port: number };
              s.close(() => resolve(port));
            });
          }),
      );
      return createRemoteJWKSet(new URL(`http://127.0.0.1:${probe}/certs`), { timeoutDuration: 500 });
    })();
    const result = await authorize(input(await keycloakToken(w.keycloak)), { ...w.deps, keycloakJwks: dead });
    expectRefused(result, 503);
    if (!result.ok) expect(result.problem.retryable).toBe(true);
  });
});
