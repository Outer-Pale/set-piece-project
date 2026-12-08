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

  it.runIf(PHASE === "up")("edge-auth-up-recovers: anne reads 200 again", async () => {
    const { id } = load<{ id: string }>("edge-auth");
    const s = await startStack();
    expect(await within(RECOVER_MS, async () => (await s.read(person(TENANT_A), id)).status === 200)).toBe(true);
  });
});
