import { createInternalTokenVerifier } from "@outer-pale/chassis-http";
import { afterAll, beforeAll, expect, it } from "vitest";
import { DEFAULT_EDGE_ISSUER } from "../src/config.ts";
import { startEdgeAuth, type Running } from "./fixtures/app.ts";
import { input, keycloakToken } from "./fixtures/keycloak.ts";

// JiT (plan 3.6): what a service finds in `scope` for tokens the change didn't mention. Services split it on a space and look
// for the word, so that is how it is read here.
let r: Running;
beforeAll(async () => {
  r = await startEdgeAuth();
});
afterAll(() => r?.close());

async function scopes(claims: Record<string, unknown>): Promise<string[]> {
  const res = await fetch(`${r.url}/v1/authorize`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input(await keycloakToken(r.keycloak, { claims }))),
  });
  expect(res.status, JSON.stringify(claims)).toBe(200);
  const verify = createInternalTokenVerifier({ audience: "sample", issuer: DEFAULT_EDGE_ISSUER, jwksUrl: `${r.url}/.well-known/jwks.json` });
  return (await verify(res.headers.get("x-chassis-internal-token") as string)).scope.split(" ");
}

it("jit-two-step-no-evidence: a token without evidence of two steps still works, and never says two-step, whatever scopes it names", async () => {
  for (const claims of [
    {}, // a token from before the realm wrote acr and amr
    { acr: "0", amr: ["pwd"] },
    { acr: "1", amr: null },
    { acr: null, amr: { otp: true } },
    { acr: ["2"], amr: [["otp"]] },
    { acr: "1", amr: [], scope: "two-step" },
    { acr: "1", amr: [], scope: "two-step two-step  openid two-step" },
    { acr: "1", amr: [], scope: ["two-step"] },
  ]) {
    expect(await scopes(claims), JSON.stringify(claims)).not.toContain("two-step");
  }
});

it("jit-two-step-evidence: the code counts beside other references, and Keycloak's other scopes stay as they were", async () => {
  for (const evidence of [{ acr: "1", amr: ["pwd", "otp"] }, { amr: ["otp"] }, { acr: "2" }]) {
    const got = await scopes({ ...evidence, scope: "openid organization profile two-step" });
    expect(got, JSON.stringify(evidence)).toEqual(expect.arrayContaining(["openid", "organization", "profile"]));
    expect(got.filter((one) => one === "two-step"), JSON.stringify(evidence)).toEqual(["two-step"]);
  }
});
