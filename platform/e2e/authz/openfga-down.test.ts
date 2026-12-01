import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { breakerReports, compose, dump, person, startStack, TENANT_A, within, type Person, type Stack } from "./harness.ts";

/** S-1 (finding S-1, ADR 0020): at least 20 calls in 10 s, so 25 failing reads in under 10 s must open the breaker. */
const S1_CALLS = 25;
const S1_WINDOW_MS = 10_000;
/** An open breaker answers without a network wait. */
const OPEN_ANSWER_MS = 100;
/** S-1's 5 s open period, plus OpenFGA's own start. */
const RECOVER_MS = 15_000;
const OPENFGA_HEALTH = "http://127.0.0.1:18080/healthz";

const retryable = (body: unknown) => (body as { retryable?: unknown }).retryable;

async function openfgaHealthy(): Promise<boolean> {
  try {
    return (await fetch(OPENFGA_HEALTH)).status === 200;
  } catch {
    return false;
  }
}

// D-12, D-06, D-07, RES-04: with OpenFGA stopped, checks fail closed with 503 (never an allow); after S-1's 20 calls in
// 10 s the openfga breaker opens, reports once, and later checks answer 503 with no network call; with OpenFGA back,
// reads succeed again after the open period. OpenFGA is stopped for real (the stand-in's container, on its Postgres
// datastore so the store survives), and started again in afterAll whatever happens. The host drill is Phase 6.
describe("authz: OpenFGA down", () => {
  let s: Stack;
  let anne: Person;
  let id: string;
  beforeAll(async () => {
    s = await startStack();
    anne = person(TENANT_A);
    const created = await s.create(anne);
    if (created.status !== 201) throw new Error(`create: ${created.status} ${JSON.stringify(created.body)}`);
    id = (created.body as { id: string }).id;
    if (!(await within(5_000, async () => (await s.read(anne, id)).status === 200))) throw new Error("anne cannot read her example");
  });
  afterAll(async () => {
    try {
      compose(["start", "openfga"]);
      await within(60_000, openfgaHealthy);
    } finally {
      await s?.stop();
    }
  });

  it("openfga-stopped-503: with OpenFGA stopped, anne's read answers 503 with retryable true", async () => {
    onTestFailed(() => dump(s));
    const stopped = compose(["stop", "openfga"]);
    expect(stopped.status, stopped.stderr).toBe(0);
    expect(await openfgaHealthy()).toBe(false);

    const read = await s.read(anne, id);
    expect(read.status, JSON.stringify(read.body)).toBe(503);
    expect(retryable(read.body)).toBe(true);
  });

  it("breaker-opens-and-reports-once: 25 reads in under 10 s open the openfga breaker once; then 503 with no call", async () => {
    onTestFailed(() => dump(s));
    const started = Date.now();
    for (let i = 0; i < S1_CALLS; i += 1) {
      const read = await s.read(anne, id);
      expect(read.status, JSON.stringify(read.body)).toBe(503);
    }
    expect(Date.now() - started).toBeLessThan(S1_WINDOW_MS);
    expect(breakerReports(s.sample, "openfga")).toBe(1);

    // Open: each read is refused at once, and nothing more reaches OpenFGA's address.
    const checksBefore = s.openfga.requests.length;
    for (let i = 0; i < 3; i += 1) {
      const read = await s.read(anne, id);
      expect(read.status, JSON.stringify(read.body)).toBe(503);
      expect(retryable(read.body)).toBe(true);
      expect(read.ms).toBeLessThan(OPEN_ANSWER_MS);
    }
    expect(s.openfga.requests.length).toBe(checksBefore);
    expect(breakerReports(s.sample, "openfga")).toBe(1);
  });

  it("openfga-back-recovers: with OpenFGA started again, anne reads 200 within 15 s", async () => {
    onTestFailed(() => dump(s));
    const startedAt = compose(["start", "openfga"]);
    expect(startedAt.status, startedAt.stderr).toBe(0);
    expect(await within(RECOVER_MS, async () => (await s.read(anne, id)).status === 200)).toBe(true);
  });
});
