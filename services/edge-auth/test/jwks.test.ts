import { startTestJwks } from "@outer-pale/chassis-testing";
import { errors, jwtVerify } from "jose";
import { describe, expect, it } from "vitest";
import { keycloakKeySet } from "../src/jwks.ts";
import { KEYCLOAK_ISSUER, keycloakToken } from "./fixtures/keycloak.ts";

const verify = (token: string, keys: ReturnType<typeof keycloakKeySet>) =>
  jwtVerify(token, keys, { issuer: KEYCLOAK_ISSUER, audience: "setpiece-edge", algorithms: ["RS256"] });

// RES-03, skeleton review M22: with Keycloak down, a token still verifies after the key cache has aged.
describe("keycloakKeySet", () => {
  it("stale-keys-when-down: once fetched, the keys still verify after the cache ages and Keycloak stops", async () => {
    const keycloak = await startTestJwks({ alg: "RS256" });
    const keys = keycloakKeySet(new URL(keycloak.url), { timeoutDuration: 500, cacheMaxAge: 50 });
    const token = await keycloakToken(keycloak);
    await verify(token, keys);
    await keycloak.close();
    await new Promise((resolve) => setTimeout(resolve, 100));
    const { payload } = await verify(token, keys);
    expect(payload.iss).toBe(KEYCLOAK_ISSUER);
  });

  it("no-keys-yet: with nothing fetched and Keycloak down, the fetch failure stands", async () => {
    const keycloak = await startTestJwks({ alg: "RS256" });
    const token = await keycloakToken(keycloak);
    const url = new URL(keycloak.url);
    await keycloak.close();
    const keys = keycloakKeySet(url, { timeoutDuration: 500 });
    const error = await verify(token, keys).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(errors.JWSSignatureVerificationFailed);
  });

  it("bad-token-still-refused: a token signed by a key not in the set is not accepted from the cache, and keeps the fetch failure", async () => {
    const keycloak = await startTestJwks({ alg: "RS256" });
    const other = await startTestJwks({ alg: "RS256" });
    const keys = keycloakKeySet(new URL(keycloak.url), { timeoutDuration: 500, cacheMaxAge: 50 });
    await verify(await keycloakToken(keycloak), keys);
    await keycloak.close();
    await new Promise((resolve) => setTimeout(resolve, 100));
    await expect(verify(await keycloakToken(other), keys)).rejects.not.toBeInstanceOf(errors.JOSEError);
    await other.close();
  });
});
