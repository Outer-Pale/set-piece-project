import { describe, expect, it } from "vitest";
import { type Call, Keys, ProblemError, createClient, normaliseCode, withKey } from "./api";
import { messageFor } from "./messages";
import { OTHER, createMock } from "./mock";

function setup() {
  const mock = createMock({ latencyMs: 0 });
  const calls: Call[] = [];
  const client = createClient({ fetch: mock.fetch, base: "", token: () => "a-very-long-mock-access-token", onCall: (c) => calls.push(c) });
  return { mock, client, calls };
}

async function problemOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ProblemError) return e.problem;
    throw e;
  }
  throw new Error("expected a Problem");
}

describe("versions and If-Match (FE-17, FE-18)", () => {
  it("sends the ETag from the last read as If-Match and gets the next version", async () => {
    const { client, calls } = setup();
    const { data } = await client.create("Fire drill rota", "k1");
    const read = await client.get(data.id);
    expect(read.etag).toBe('"1"');
    const renamed = await client.rename(data.id, "Quarterly fire drill rota", read.etag!);
    expect(calls.at(-1)?.sent["If-Match"]).toBe('"1"');
    expect(renamed).toEqual({ data: { id: data.id, name: "Quarterly fire drill rota", version: 2 }, etag: '"2"' });
  });

  it("answers 412 precondition-failed when someone else changed it first", async () => {
    const { client, mock } = setup();
    const { data, etag } = await client.create("Rota", "k1");
    mock.changeBehindYourBack(data.id);
    const p = await problemOf(client.rename(data.id, "Mine", etag!));
    expect(p).toMatchObject({ status: 412, code: "precondition-failed", retryable: false });
    expect(messageFor(p)).toMatch(/Someone else changed this example/);
  });

  it("answers 428 when a change carries no If-Match", async () => {
    const { mock } = setup();
    const list = await (await mock.fetch("/v1/examples", { method: "GET" })).json();
    const res = await mock.fetch(`/v1/examples/${list[0].id}`, { method: "PATCH", body: JSON.stringify({ name: "x" }) });
    expect(res.status).toBe(428);
  });

  it("puts field errors on the field's pointer (FE-22)", async () => {
    const { client } = setup();
    const p = await problemOf(client.create("", "k1"));
    expect(p.errors).toEqual([{ pointer: "/name", detail: "must be 1 to 200 characters" }]);
  });
});

describe("idempotency keys (FE-19, FE-20)", () => {
  it("keeps the key across a retryable failure, so the retry replays rather than creating twice", async () => {
    const { client, mock } = setup();
    let n = 0;
    const keys = new Keys(() => `key-${++n}`);
    mock.failNext("504");
    const p = await problemOf(withKey(keys, "create:Rota", (k) => client.create("Rota", k)));
    expect(p).toMatchObject({ code: "deadline-exceeded", retryable: true });
    const first = await withKey(keys, "create:Rota", (k) => client.create("Rota", k));
    expect(n).toBe(1);
    // The action is finished, so the next create of the same name is a new request with a new key.
    const second = await withKey(keys, "create:Rota", (k) => client.create("Rota", k));
    expect(n).toBe(2);
    expect(second.data.id).not.toBe(first.data.id);
  });

  it("replays the first answer for the same key and body", async () => {
    const { client } = setup();
    const a = await client.create("Rota", "same");
    const b = await client.create("Rota", "same");
    expect(b).toEqual(a);
  });

  it("answers 422 when a key is reused with a different body", async () => {
    const { client } = setup();
    await client.create("Rota", "same");
    expect(await problemOf(client.create("Other", "same"))).toMatchObject({ status: 422, code: "idempotency-key-reused" });
  });

  it("drops the key after a failure a retry cannot fix", async () => {
    const { client } = setup();
    let n = 0;
    const keys = new Keys(() => `key-${++n}`);
    await problemOf(withKey(keys, "create:", (k) => client.create("", k)));
    await problemOf(withKey(keys, "create:", (k) => client.create("", k)));
    expect(n).toBe(2);
  });
});

describe("permissions and tenancy (FE-09, FE-23)", () => {
  it("refuses a viewer's rename with 403 and an unknown id with 404", async () => {
    const { client } = setup();
    const { data } = await client.list();
    const shared = data.find((x) => x.name === "Visitor parking map")!;
    const { etag } = await client.get(shared.id);
    expect(await problemOf(client.rename(shared.id, "Mine", etag!))).toMatchObject({ status: 403, code: "forbidden" });
    expect(await problemOf(client.get(crypto.randomUUID()))).toMatchObject({ status: 404, code: "not-found" });
  });

  it("shares and unshares with If-Match and a key, each moving the version on", async () => {
    const { client } = setup();
    const created = await client.create("Rota", "k1");
    const shared = await client.share(created.data.id, OTHER, created.etag!, "k2");
    expect(shared.etag).toBe('"2"');
    const unshared = await client.unshare(created.data.id, OTHER, shared.etag!, "k3");
    expect(unshared.etag).toBe('"3"');
  });
});

describe("Problems (FE-32 to FE-36)", () => {
  it("reads Kong's 429, which is not a Problem, as a retryable too-many-requests", async () => {
    const { client, mock } = setup();
    mock.failNext("429");
    expect(await problemOf(client.list())).toEqual({ status: 429, code: "too-many-requests", retryable: true });
  });

  it("treats both spellings of a code alike (gap G11)", async () => {
    expect(normaliseCode("not_found")).toBe("not-found");
    const { client, mock } = setup();
    mock.failNext("unknown-tenant");
    expect(messageFor(await problemOf(client.list()))).toMatch(/not set up for this organisation/);
  });

  it("shows a 500's reference and never its detail", () => {
    const m = messageFor({ status: 500, code: "internal-error", retryable: false, detail: "secret stack", instance: "ref-1" });
    expect(m).toContain("ref-1");
    expect(m).not.toContain("secret");
  });

  it("never logs a whole token", async () => {
    const { client, calls } = setup();
    await client.list();
    expect(calls[0]?.sent.Authorization).toBe("Bearer a-very-long-m…");
  });
});
