import { mintAccessToken, startTestJwks, type TestJwks } from "@outer-pale/chassis-testing";
import { createRemoteJWKSet } from "jose";
import { authorizeConfig } from "../../src/config.ts";
import type { AuthorizeInput, Clients, Deps, Tenant } from "../../src/types.ts";

export const KEYCLOAK_ISSUER = "http://localhost:8080/realms/setpiece";
export const DEV_TENANT_ID = "6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90";
export const SUB = "5c0e3d1a-0d38-4d2f-9f43-8d6f6a1f2b11";
export const ROUTE = "GET /v1/examples/{id}";

export const tenants: Tenant[] = [{ alias: "dev", id: DEV_TENANT_ID, name: "Development" }];

export const clients: Clients = {
  schemaVersion: 1,
  routes: {
    [ROUTE]: { callers: "person", service: "sample", timeoutMs: 15000 },
    "GET /v1/jobs/{id}": { callers: "service", service: "sample", timeoutMs: 5000 },
    "GET /v1/both/{id}": { callers: "both", service: "sample", timeoutMs: 5000 },
  },
};

/** `organization` as Keycloak writes it for the dev user (02-05). */
export const devOrganization = { dev: { tenant_id: [DEV_TENANT_ID] } };

export interface World {
  keycloak: TestJwks;
  edge: TestJwks;
  deps: Deps;
  now: number;
  close(): Promise<void>;
}

/** A Keycloak-like RS256 key set and an edge Ed25519 key set, on ephemeral ports. */
export async function startWorld(): Promise<World> {
  const keycloak = await startTestJwks({ alg: "RS256" });
  const edge = await startTestJwks();
  const now = Date.now();
  const deps: Deps = {
    keycloakJwks: createRemoteJWKSet(new URL(keycloak.url)),
    clients,
    tenants,
    signer: { privateKey: edge.privateKey, kid: edge.kid },
    clock: () => now,
    cfg: authorizeConfig({ keycloakIssuer: KEYCLOAK_ISSUER }),
  };
  return { keycloak, edge, deps, now, close: async () => { await keycloak.close(); await edge.close(); } };
}

type Mint = Parameters<typeof mintAccessToken>[0];

/** A good Keycloak access token for the dev user; options turn it into a bad one. */
export function keycloakToken(jwks: TestJwks, options: Partial<Mint> = {}): Promise<string> {
  const { claims, ...rest } = options;
  return mintAccessToken({
    jwks,
    iss: KEYCLOAK_ISSUER,
    aud: ["setpiece-edge", "account"],
    ...rest,
    claims: {
      sub: SUB,
      client_id: "setpiece-test",
      azp: "setpiece-test",
      scope: "openid organization",
      organization: devOrganization,
      ...claims,
    },
  });
}

export const input = (token: string | undefined, over: Partial<AuthorizeInput> = {}): AuthorizeInput => ({
  authorization: token === undefined ? undefined : `Bearer ${token}`,
  route: ROUTE,
  method: "GET",
  path: "/v1/examples/42",
  ...over,
});
