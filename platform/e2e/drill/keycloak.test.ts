import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { compose, etagVersion, hostHttps, hostLogin, person, startStack, TENANT_A, within } from "../authz/harness.ts";
import { HOST } from "../authz/target.ts";
import { load, PHASE, save } from "./lib.ts";

/** What Loki holds of the lines with `text` in them, as its raw answer. */
const stored = (text: string): string =>
  compose(["exec", "-T", "otel-lgtm", "curl", "-sS", "-G", "http://localhost:3100/loki/api/v1/query_range", "--data-urlencode", `query={service_name=~".+"} |= "${text}"`]).stdout;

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

  // Plan 3.13: Keycloak alone keeps names and addresses (ADR 0014), and its event log has what someone typed.
  it.runIf(PHASE === "before")("keycloak-before-name-not-logged: a refused sign-in is logged without the name typed", async () => {
    const typed = randomUUID();
    const lines = () => stored("LOGIN_ERROR").split("username=").length;
    const earlier = lines();
    const form = new URLSearchParams({ client_id: "setpiece-test", grant_type: "password", username: `${typed}@example.test`, password: "wrong" });
    const { status } = await hostHttps("POST", "/realms/setpiece/protocol/openid-connect/token", { "content-type": "application/x-www-form-urlencoded" }, form.toString());
    expect([400, 401]).toContain(status);
    expect(await within(60_000, async () => lines() > earlier)).toBe(true);
    expect(stored("LOGIN_ERROR")).toContain("REDACTED");
    expect(stored(typed)).not.toContain(typed);
  });

  // Plan 3.13: Kong's error log has the whole address of a request it can't pass on, and an emailed link's token works until used.
  it.runIf(PHASE === "down")("keycloak-down-link-not-logged: an emailed link opened now is logged without its token", async () => {
    const [mark, token] = [randomUUID(), randomUUID()];
    const links = [`login-actions/action-token?execution=${mark}&key=${token}`, `protocol/openid-connect/registrations?token=${token}&state=${mark}`];
    // Kong logs the address only once it gives up on Keycloak, which can take its 60 s connect timeout.
    const answers = await Promise.all(links.map((link) => hostHttps("GET", `/realms/setpiece/${link}`, {}, undefined, 90_000)));
    for (const { status } of answers) expect([502, 503, 504]).toContain(status);
    // Both requests are stored, with the token taken out.
    const both = async () => ["action-token", "registrations"].every((path) => stored(mark).includes(path));
    expect(await within(60_000, both), stored(mark)).toBe(true);
    expect(stored(mark)).toContain("=REDACTED");
    expect(stored(mark)).not.toContain(token);
  });

  // Skeleton review M23: while Keycloak stays down, nobody new can sign in.
  it.runIf(PHASE === "held")("keycloak-held-no-sign-in: a new sign-in is refused", async () => {
    await expect(hostLogin(HOST.users()[0] as string)).rejects.toThrow();
  });
});
