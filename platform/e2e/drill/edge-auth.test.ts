import { describe, expect, it } from "vitest";
import { person, startStack, TENANT_A, within } from "../authz/harness.ts";
import { load, PHASE, save } from "./lib.ts";

const RECOVER_MS = 30_000;

// S5's edge-auth row (RES-03, ROADMAP Phase 6 SC-3): with edge-auth stopped, Kong answers 503 (no request passes without
// the internal token); with it back, reads reach sample again.
describe("drill: edge-auth stopped", () => {
  it.runIf(PHASE === "before")("edge-auth-before: anne's example reads 200", async () => {
    const s = await startStack();
    const anne = person(TENANT_A);
    const r = await s.create(anne, "drill-edge-auth");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    save("edge-auth", { id: (r.body as { id: string }).id });
  });

  it.runIf(PHASE === "down")("edge-auth-down-503: Kong answers 503", async () => {
    const { id } = load<{ id: string }>("edge-auth");
    const s = await startStack();
    const read = await s.read(person(TENANT_A), id);
    expect(read.status, JSON.stringify(read.body)).toBe(503);
  });

  it.runIf(PHASE === "held")("edge-auth-held-503: after the hold, Kong still answers 503", async () => {
    const { id } = load<{ id: string }>("edge-auth");
    const s = await startStack();
    const read = await s.read(person(TENANT_A), id);
    expect(read.status, JSON.stringify(read.body)).toBe(503);
  });

  // The hold outlasts sample's 60 s service token, so the create's direct grant to permissions needs a new one from
  // edge-auth (skeleton review M23). A failed direct grant still arrives through the outbox, so this shows the create path
  // recovers, not the token refresh on its own.
  it.runIf(PHASE === "up")("edge-auth-up-recovers: anne reads 200 again, and a create's grant reaches permissions", async () => {
    const { id } = load<{ id: string }>("edge-auth");
    const s = await startStack();
    const anne = person(TENANT_A);
    expect(await within(RECOVER_MS, async () => (await s.read(anne, id)).status === 200)).toBe(true);
    const created = await s.create(anne, "drill-edge-auth-after");
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const newId = (created.body as { id: string }).id;
    expect(await within(RECOVER_MS, async () => (await s.read(anne, newId)).status === 200), "the owner grant arrived").toBe(true);
  });
});
