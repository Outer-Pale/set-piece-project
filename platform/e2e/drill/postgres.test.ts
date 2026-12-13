import { describe, expect, it } from "vitest";
import { hostHttps, hostLogin, person, startStack, TENANT_A, within } from "../authz/harness.ts";
import { HOST } from "../authz/target.ts";
import { container, DB_SERVICES, load, PHASE, readyz, save } from "./lib.ts";

/** Kong's active check (5 s, 2 failures) and the services' own readiness both settle within this. */
const NOT_READY_MS = 20_000;
const RECOVER_MS = 60_000;

// S5's Postgres row (RES-02, ROADMAP Phase 6 SC-2): with Postgres stopped, every service with a database reports not ready
// and Kong answers 503; with Postgres back, they are ready again in the same container, with no restart (06-04).
describe("drill: postgres stopped", () => {
  it.runIf(PHASE === "before")("postgres-before: every service is ready; note each container", async () => {
    const s = await startStack();
    const r = await s.create(person(TENANT_A), "drill-postgres");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    // Keycloak keeps its database on this Postgres, so the token the down phase sends is issued now (it lives 30 s).
    const { token } = await hostLogin(HOST.users()[0] as string);
    save("postgres", { id: (r.body as { id: string }).id, token, containers: Object.fromEntries(DB_SERVICES.map((x) => [x, container(x)])) });
    for (const x of DB_SERVICES) expect(readyz(x), x).toBe(200);
  });

  it.runIf(PHASE === "down")("postgres-down-not-ready-503: Kong answers 503 and every service reports not ready", async () => {
    // Kong first, while the token from the before phase is still alive. A request that reaches sample before its /readyz
    // fails gets 500 (the query fails); Kong answers 503 once its active check has taken every target out.
    const { id, token } = load<{ id: string; token: string }>("postgres");
    const seen: string[] = [];
    const kong503 = await within(NOT_READY_MS, async () => {
      const read = await hostHttps("GET", `/v1/examples/${id}`, { authorization: `Bearer ${token}` });
      seen.push(`${read.status} ${JSON.stringify(read.body).slice(0, 120)}`);
      return read.status === 503;
    });
    console.log(`postgres down, Kong answers: ${[...new Set(seen)].join(" | ")}`);
    expect(kong503, `Kong 503 within ${NOT_READY_MS} ms; saw ${seen.slice(-3).join(" | ")}`).toBe(true);
    for (const x of DB_SERVICES) expect(await within(NOT_READY_MS, async () => readyz(x) === 503), `${x} /readyz`).toBe(true);
  });

  // Skeleton review M23: a minute later every service still reports not ready, in the same container (none crashed).
  it.runIf(PHASE === "held")("postgres-held-not-ready-same-container: still not ready, and no service restarted", async () => {
    const { containers } = load<{ containers: Record<string, string> }>("postgres");
    for (const x of DB_SERVICES) expect(readyz(x), `${x} /readyz`).toBe(503);
    for (const x of DB_SERVICES) expect(container(x), `${x} id, restart count, start time`).toBe(containers[x]);
  });

  it.runIf(PHASE === "up")("postgres-up-recovers-without-restart: ready again in the same container", async () => {
    const { id, containers } = load<{ id: string; containers: Record<string, string> }>("postgres");
    for (const x of DB_SERVICES) expect(await within(RECOVER_MS, async () => readyz(x) === 200), `${x} /readyz`).toBe(true);
    for (const x of DB_SERVICES) expect(container(x), `${x} id, restart count, start time`).toBe(containers[x]);
    // Keycloak keeps its database on this Postgres too, so its token endpoint answers 500 for a while after Postgres returns.
    let s: Awaited<ReturnType<typeof startStack>> | undefined;
    let last = "";
    const loggedIn = await within(RECOVER_MS, async () => {
      try {
        s = await startStack();
        return true;
      } catch (e) {
        last = String(e);
        return false;
      }
    });
    expect(loggedIn, `test users log in again within ${RECOVER_MS} ms; last: ${last}`).toBe(true);
    expect(await within(RECOVER_MS, async () => (await s!.read(person(TENANT_A), id)).status === 200)).toBe(true);
  });
});
