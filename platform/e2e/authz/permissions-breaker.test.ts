import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { breakerReports, dump, etagVersion, person, sleep, startStack, TENANT_A, within, type Stack } from "./harness.ts";

/** S-1 (finding S-1, ADR 0020): at least 20 calls in 10 s, so 25 failing unshares in under 10 s must open the breaker. */
const S1_CALLS = 25;
const S1_WINDOW_MS = 10_000;
/** S-1's open period (OUTBOUND__PERMISSIONS__BREAKER__HALF_OPEN_AFTER_MS in the harness), and a margin. */
const HALF_OPEN_AFTER_MS = 5_000;
const MARGIN_MS = 500;

const retryable = (body: unknown) => (body as { retryable?: unknown }).retryable;

// D-06, D-07, RES-04 on the permissions target: sample's calls to permissions go through a breaker that is on by default
// at S-1's values (set explicitly in sample's environment by the harness, never lowered). With every connection to
// permissions refused, unshares fail until the breaker opens; then an unshare answers 503 retryable without opening a
// connection, sample reports the opening once, and after the open period an unshare goes through again.
describe("authz: the breaker in front of permissions", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    s?.permissionsSwitch.pass();
    await s?.stop();
  });

  it("permissions-breaker-opens-and-reports-once: refused unshares open the breaker once; then 503 with no connection", async () => {
    onTestFailed(() => dump(s));
    const anne = person(TENANT_A);
    const bob = person(TENANT_A);
    const created = await s.create(anne);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id } = created.body as { id: string };
    const share = await s.share(anne, id, bob, etagVersion(created));
    expect(share.status, JSON.stringify(share.body)).toBe(200);
    const version = etagVersion(share);
    expect(await within(5_000, async () => (await s.read(bob, id)).status === 200)).toBe(true);
    expect(breakerReports(s.sample, "permissions")).toBe(0);

    s.permissionsSwitch.refuse();
    try {
      // One unshare per call, each with its own Idempotency-Key (the harness's default) and the current If-Match.
      const connections: number[] = [];
      const reported: boolean[] = [];
      const started = Date.now();
      for (let i = 0; i < S1_CALLS; i += 1) {
        const r = await s.unshare(anne, id, bob, version);
        expect(r.status, JSON.stringify(r.body)).toBe(503);
        expect(retryable(r.body)).toBe(true);
        connections.push(s.permissionsSwitch.connections);
        reported.push(breakerReports(s.sample, "permissions") > 0);
      }
      expect(Date.now() - started).toBeLessThan(S1_WINDOW_MS);
      expect(breakerReports(s.sample, "permissions")).toBe(1);

      // From the call after the opening was reported, the switch saw no new connection (counted in CI only: on the host
      // permissions is stopped, not behind a switch, so the single report and the 503s are what shows).
      const opened = reported.indexOf(true);
      expect(opened).toBeGreaterThanOrEqual(0);
      expect(opened).toBeLessThan(S1_CALLS - 1);
      if (s.observesCalls) for (const n of connections.slice(opened + 1)) expect(n).toBe(connections[opened]);

      const before = s.permissionsSwitch.connections;
      const next = await s.unshare(anne, id, bob, version);
      expect(next.status, JSON.stringify(next.body)).toBe(503);
      expect(retryable(next.body)).toBe(true);
      if (s.observesCalls) expect(s.permissionsSwitch.connections).toBe(before);
      expect(breakerReports(s.sample, "permissions")).toBe(1);
      expect(s.version(id)).toBe(version);
    } finally {
      s.permissionsSwitch.pass();
    }

    // After the open period the next call is the probe; permissions answers, and the unshare goes through.
    await sleep(HALF_OPEN_AFTER_MS + MARGIN_MS);
    const ok = await s.unshare(anne, id, bob, version);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(s.version(id)).toBe(version + 1);
  });
});
