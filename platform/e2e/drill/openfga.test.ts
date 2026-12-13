import { describe, expect, it } from "vitest";
import { person, startStack, TENANT_A, within } from "../authz/harness.ts";
import { load, PHASE, save } from "./lib.ts";

/** More reads than Kong's passive threshold (3 failures), so a 503 that ejected sample would show. */
const READS = 6;
/** S-1's 5 s open period, plus OpenFGA's own start. */
const RECOVER_MS = 30_000;

const retryable = (body: unknown) => (body as { retryable?: unknown } | null)?.retryable;

// S5's OpenFGA row (RES-03, ROADMAP Phase 6 SC-3, CONTEXT D-12, D-14): with OpenFGA stopped, a checked read fails closed
// with sample's own 503 Problem (retryable: true), every time, so Kong keeps sending to sample; with OpenFGA back, 200.
describe("drill: openfga stopped", () => {
  it.runIf(PHASE === "before")("openfga-before: anne's example reads 200", async () => {
    const s = await startStack();
    const anne = person(TENANT_A);
    const r = await s.create(anne, "drill-openfga");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const id = (r.body as { id: string }).id;
    expect(await within(10_000, async () => (await s.read(anne, id)).status === 200)).toBe(true);
    save("openfga", { id });
  });

  it.runIf(PHASE === "down")("openfga-down-503-retryable: each read answers sample's 503 with retryable true", async () => {
    const { id } = load<{ id: string }>("openfga");
    const s = await startStack();
    const anne = person(TENANT_A);
    for (let i = 0; i < READS; i += 1) {
      const read = await s.read(anne, id);
      expect(read.status, JSON.stringify(read.body)).toBe(503);
      expect(retryable(read.body), `read ${i + 1} came from sample, not Kong`).toBe(true);
    }
  });

  // Skeleton review M23: more reads than S-1's 20 calls, so the breaker to OpenFGA opens; each read is still sample's own
  // retryable 503, so Kong keeps sample in service.
  it.runIf(PHASE === "held")("openfga-held-breaker-503-retryable: 25 reads all answer sample's 503 with retryable true", async () => {
    const { id } = load<{ id: string }>("openfga");
    const s = await startStack();
    const anne = person(TENANT_A);
    for (let i = 0; i < 25; i += 1) {
      const read = await s.read(anne, id);
      expect(read.status, JSON.stringify(read.body)).toBe(503);
      expect(retryable(read.body), `read ${i + 1} came from sample, not Kong`).toBe(true);
    }
  });

  it.runIf(PHASE === "up")("openfga-up-recovers: anne reads 200 again", async () => {
    const { id } = load<{ id: string }>("openfga");
    const s = await startStack();
    expect(await within(RECOVER_MS, async () => (await s.read(person(TENANT_A), id)).status === 200)).toBe(true);
  });
});
