import { createOutbound, type Outbound } from "@outer-pale/chassis-core";
import { ProblemException } from "@outer-pale/chassis-http";
import { startFakeOpenFga, type FakeOpenFga } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyStored, type ApplyDeps } from "../src/apply.ts";
import type { StoredOp } from "../src/store.ts";

// D-21: after commit, permissions applies the op the version store holds, not the one the request carried, and a failed
// apply answers 503 retryable. OpenFGA is the chassis fake; the stored op comes from an injected reader.
const KEY = "test-openfga-key";
const CTX = { caller: { tenant: "11111111-1111-4111-8111-111111111111", sub: "svc:sample", client_id: "svc:sample" } };
const TUPLE = { object: "sample_example:0b0b0b0b-0000-4000-8000-000000000001", relation: "owner", subject: "user:alice" };

describe("apply", () => {
  let fake: FakeOpenFga;
  let outbound: Outbound;
  const deps = (stored: StoredOp | undefined): ApplyDeps => ({
    readStored: () => Promise.resolve(stored),
    openfga: { outbound, settings: { url: fake.url, storeId: "store-test", modelId: "model-test" }, key: KEY },
  });
  const writes = () => fake.requests().filter((r) => r.path.endsWith("/write"));

  beforeAll(async () => {
    fake = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: KEY });
    outbound = createOutbound({ targets: { openfga: { url: fake.url } }, report: () => undefined });
  });
  afterAll(async () => {
    await outbound?.close();
    await fake?.stop();
  });

  it("apply-uses-stored-op: with stored op revoke at 5, a request that said grant at 4 deletes the tuple with on_missing ignore", async () => {
    fake.allow(TUPLE.subject, TUPLE.relation, TUPLE.object);
    const before = writes().length;
    // The request was a grant at version 4; the store kept (5, revoke), so the revoke is what is applied.
    await applyStored(deps({ version: 5, op: "revoke" }), CTX, TUPLE);
    const sent = writes().slice(before);
    expect(sent).toHaveLength(1);
    const body = sent[0]?.body as { writes?: unknown; deletes?: { tuple_keys: unknown[]; on_missing: string } };
    expect(body.writes).toBeUndefined();
    expect(body.deletes).toEqual({ tuple_keys: [{ user: TUPLE.subject, relation: TUPLE.relation, object: TUPLE.object }], on_missing: "ignore" });

    // And the other way round: a stored grant writes the tuple with on_duplicate ignore.
    await applyStored(deps({ version: 6, op: "grant" }), CTX, TUPLE);
    const grant = writes().at(-1)?.body as { writes?: { tuple_keys: unknown[]; on_duplicate: string }; deletes?: unknown };
    expect(grant.deletes).toBeUndefined();
    expect(grant.writes).toEqual({ tuple_keys: [{ user: TUPLE.subject, relation: TUPLE.relation, object: TUPLE.object }], on_duplicate: "ignore" });
  });

  it("apply-failure-503: an OpenFGA 503 makes applyStored throw a 503 retryable Problem", async () => {
    fake.failNext(1, "503");
    const error = await applyStored(deps({ version: 2, op: "grant" }), CTX, TUPLE).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProblemException);
    expect((error as ProblemException).problem).toMatchObject({ status: 503, retryable: true });
  });
});
