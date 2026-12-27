import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { etagVersion, hostHttps, hostLogin, person, startStack, TENANT_A } from "../authz/harness.ts";
import { HOST } from "../authz/target.ts";
import { load, PHASE, save } from "./lib.ts";

// S5's Keycloak row (RES-03, ROADMAP Phase 6 SC-3): with Keycloak stopped, a token it issued before still verifies
// (edge-auth holds Keycloak's keys), so the request reaches sample. The test client's tokens live 30 s, and the drill
// stops Keycloak between the two phases, so the token is issued at the end of the before phase.
// Plan 2.8: sharing asks people, which asks Keycloak, so it fails with "try again"; opening and unsharing don't.
describe("drill: keycloak stopped", () => {
  it.runIf(PHASE === "before")("keycloak-before: an example shared with a colleague, and a token issued now", async () => {
    const s = await startStack();
    const [owner, colleague] = [person(TENANT_A), person(TENANT_A)];
    const r = await s.create(owner, "drill-keycloak");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const { id } = r.body as { id: string };
    const shared = await s.share(owner, id, colleague, etagVersion(r));
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    const { token } = await hostLogin(HOST.users()[0] as string);
    save("keycloak", { id, token, colleague: colleague.sub, version: etagVersion(shared) });
  });

  it.runIf(PHASE === "down")("keycloak-down-token-still-verifies: the earlier token reads 200, sharing says try again, unsharing works", async () => {
    const { id, token, colleague, version } = load<{ id: string; token: string; colleague: string; version: number }>("keycloak");
    const authorization = `Bearer ${token}`;
    const read = await hostHttps("GET", `/v1/examples/${id}`, { authorization });
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    const change = () => ({ authorization, "if-match": `"${version}"`, "idempotency-key": randomUUID() });
    const share = await hostHttps("POST", `/v1/examples/${id}/viewers`, { ...change(), "content-type": "application/json" }, JSON.stringify({ user: colleague }));
    expect(share.status, JSON.stringify(share.body)).toBe(503);
    expect(share.body).toMatchObject({ code: "unavailable", retryable: true });
    const unshare = await hostHttps("DELETE", `/v1/examples/${id}/viewers/${colleague}`, change());
    expect(unshare.status, JSON.stringify(unshare.body)).toBe(200);
  });

  // Skeleton review M23: while Keycloak stays down, nobody new can sign in.
  it.runIf(PHASE === "held")("keycloak-held-no-sign-in: a new sign-in is refused", async () => {
    await expect(hostLogin(HOST.users()[0] as string)).rejects.toThrow();
  });
});
