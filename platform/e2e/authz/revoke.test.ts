import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from "vitest";
import { dump, etagVersion, person, psql, startStack, TENANT_A, within, type Person, type Stack } from "./harness.ts";

/** How long the direct viewer grant, or the revoke's apply, may take to show in a read. */
const APPLY_WINDOW_MS = 5_000;
const REVOKES = "/v1/revokes";

// D-14, S2 "Revoke retries", AUTHZ-03: the revoke goes to permissions BEFORE sample's change. A forged If-Match is refused
// before any call; a revoke that cannot be made fails the request and stores nothing; a retried revoke is identical.
describe("authz: revokes", () => {
  let s: Stack;
  beforeAll(async () => {
    s = await startStack();
  });
  afterAll(async () => {
    await s?.stop();
  });

  /** anne creates an example and shares it with bob, who can then read it. Returns the id and the version after the share. */
  async function shared(anne: Person, bob: Person): Promise<{ id: string; version: number }> {
    const created = await s.create(anne);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id } = created.body as { id: string };
    const share = await s.share(anne, id, bob, etagVersion(created));
    expect(share.status, JSON.stringify(share.body)).toBe(200);
    expect(await within(APPLY_WINDOW_MS, async () => (await s.read(bob, id)).status === 200)).toBe(true);
    return { id, version: etagVersion(share) };
  }

  /** The revokes about `id` and `who` that reached permissions through the switch. */
  const revokesFor = (id: string, who: Person) =>
    s.permissionsCalls.requests.filter((r) => r.path === REVOKES && r.body.includes(id) && r.body.includes(who.sub));

  it("forged-if-match-412: an unshare with an older If-Match gets 412, sends no revoke and changes nothing", async () => {
    onTestFailed(() => dump(s));
    const anne = person(TENANT_A);
    const bob = person(TENANT_A);
    const { id, version } = await shared(anne, bob);
    const revokesBefore = s.permissionsCalls.requests.filter((r) => r.path === REVOKES).length;

    const forged = await s.unshare(anne, id, bob, version - 1);
    expect(forged.status, JSON.stringify(forged.body)).toBe(412);

    // The recorder sees the revokes in CI only (target.ts); on the host the unchanged version and bob's read show it.
    if (s.observesCalls) expect(s.permissionsCalls.requests.filter((r) => r.path === REVOKES).length).toBe(revokesBefore);
    expect(s.version(id)).toBe(version);
    expect((await s.read(bob, id)).status).toBe(200);
  });

  it("failed-revoke-fails-request: with permissions unreachable, unshare answers 503 retryable and nothing changes", async () => {
    onTestFailed(() => dump(s));
    const anne = person(TENANT_A);
    const bob = person(TENANT_A);
    const { id, version } = await shared(anne, bob);

    s.permissionsSwitch.refuse();
    let failed;
    try {
      failed = await s.unshare(anne, id, bob, version);
    } finally {
      s.permissionsSwitch.pass();
    }
    expect(failed.status, JSON.stringify(failed.body)).toBe(503);
    expect((failed.body as { retryable?: unknown }).retryable).toBe(true);

    if (s.observesCalls) expect(revokesFor(id, bob)).toHaveLength(0);
    expect(s.version(id)).toBe(version);
    expect((await s.read(bob, id)).status).toBe(200);
  });

  it("retried-revoke-identical: one Idempotency-Key twice sends one revoke (or two identical) and stores one change", async () => {
    onTestFailed(() => dump(s));
    const anne = person(TENANT_A);
    const bob = person(TENANT_A);
    const { id, version } = await shared(anne, bob);
    const key = randomUUID();

    const first = await s.unshare(anne, id, bob, version, key);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    const second = await s.unshare(anne, id, bob, version, key);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(second.body).toEqual(first.body);

    // Either the retry was replayed with no second call, or it reached permissions with the same revoke key and version.
    // The recorder sees the revokes in CI only; on the host the stored state below is the proof.
    if (s.observesCalls) {
      const sent = revokesFor(id, bob).map((r) => JSON.parse(r.body) as { key: string; version: number });
      expect(sent.length).toBeGreaterThanOrEqual(1);
      expect(sent.length).toBeLessThanOrEqual(2);
      for (const r of sent) expect({ key: r.key, version: r.version }).toEqual({ key: sent[0]?.key, version: version + 1 });
    }

    // One stored change in permissions: the version store holds the revoke at version + 1, and one revoked event.
    const object = `sample_example:${id}`;
    const subject = `user:${bob.sub}`;
    expect(
      psql(
        "permissions",
        `select op || ' ' || version from relationship_version where object = '${object}' and relation = 'viewer' and subject = '${subject}'`,
      ),
    ).toBe(`revoke ${version + 1}`);
    expect(
      Number(
        psql(
          "permissions",
          `select count(*) from chassis_outbox where type = 'permissions.relationship.revoked.v1'
             and payload->>'object' = '${object}' and payload->>'subject' = '${subject}'`,
        ),
      ),
    ).toBe(1);
    // sample's change moved the example to the version the revoke named, once.
    expect(s.version(id)).toBe(version + 1);
    expect(await within(APPLY_WINDOW_MS, async () => (await s.read(bob, id)).status === 403)).toBe(true);
  });
});
