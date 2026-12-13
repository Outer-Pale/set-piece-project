import { describe, expect, it } from "vitest";
import { hostHttps, hostLogin, person, startStack, TENANT_A } from "../authz/harness.ts";
import { HOST } from "../authz/target.ts";
import { load, PHASE, save } from "./lib.ts";

// S5's Keycloak row (RES-03, ROADMAP Phase 6 SC-3): with Keycloak stopped, a token it issued before still verifies
// (edge-auth holds Keycloak's keys), so the request reaches sample. The test client's tokens live 30 s, and the drill
// stops Keycloak between the two phases, so the token is issued at the end of the before phase.
describe("drill: keycloak stopped", () => {
  it.runIf(PHASE === "before")("keycloak-before: an example to read, and a token issued now", async () => {
    const s = await startStack();
    const r = await s.create(person(TENANT_A), "drill-keycloak");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const { token } = await hostLogin(HOST.users()[0] as string);
    save("keycloak", { id: (r.body as { id: string }).id, token });
  });

  it.runIf(PHASE === "down")("keycloak-down-token-still-verifies: the earlier token reads 200", async () => {
    const { id, token } = load<{ id: string; token: string }>("keycloak");
    const read = await hostHttps("GET", `/v1/examples/${id}`, { authorization: `Bearer ${token}` });
    expect(read.status, JSON.stringify(read.body)).toBe(200);
  });

  // Skeleton review M23: while Keycloak stays down, nobody new can sign in.
  it.runIf(PHASE === "held")("keycloak-held-no-sign-in: a new sign-in is refused", async () => {
    await expect(hostLogin(HOST.users()[0] as string)).rejects.toThrow();
  });
});
