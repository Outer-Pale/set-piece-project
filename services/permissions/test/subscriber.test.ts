import { fileURLToPath } from "node:url";
import { GRANT_COMMAND } from "@outer-pale/chassis-authz";
import { createChassisLogger, createOutbound, type Outbound, type PlatformIndex } from "@outer-pale/chassis-core";
import { migrate, type Db } from "@outer-pale/chassis-db";
import { subscribe, type RetryClock, type Subscription } from "@outer-pale/chassis-events";
import {
  readOutbox,
  startFakeOpenFga,
  startTestKafka,
  startTestPostgres,
  type FakeOpenFga,
  type TestKafka,
  type TestPostgres,
} from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { useApply } from "../src/apply.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { usePlatformIndex } from "../src/ownership.ts";
import { readStored, storeRelationship } from "../src/store.ts";
import { SUBSCRIBER, subscriptionsFor } from "../src/subscriptions.ts";
import { grantEnvelope, produce } from "./kafka-producer.ts";

const TENANT = "66666666-6666-4666-8666-666666666666";
const PERSON = "77777777-7777-4777-8777-777777777777";
const KEY = "test-openfga-key";
const TOPIC = "cmd.permissions";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

/** sample owns sample_example; sample-sink is a declared sender here only so its foreign grant passes the sender check. */
const INDEX: PlatformIndex = {
  tenants: [TENANT],
  senders: { permissions: ["sample", "sample-sink"] },
  ownedTypes: { sample: ["sample_example"], "sample-sink": ["sample_sink_item"] },
};

/** The retry timer's clock, fired by hand, so a parked record is retried only when the test says so. */
function manualClock(): RetryClock & { fire(): number } {
  let timers: (() => void)[] = [];
  return {
    setTimer: (run) => {
      timers.push(run);
      return () => {
        timers = timers.filter((t) => t !== run);
      };
    },
    fire: () => {
      const due = timers;
      timers = [];
      for (const run of due) run();
      return due.length;
    },
  };
}

async function until<T>(read: () => Promise<T>, ok: (v: T) => boolean, what: string, timeoutMs = 30_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await read();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what} (last: ${JSON.stringify(v)})`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

// D-20, D-22, D-24: permissions consumes cmd.permissions as permissions.commands in outsideTransaction mode. The chassis
// checks run first; then the same store and apply as POST /v1/grants, and only then commit(conn). Real Postgres and Kafka
// (CI), and the chassis fake OpenFGA.
// until() waits up to 30 s for a record, longer than vitest's 5 s default: the first delivery after the
// consumer joins took over 5 s on a busy runner (PR #108), so each test gets until()'s budget.
describe("subscriber", { timeout: 40_000 }, () => {
  let pg: TestPostgres;
  let kafka: TestKafka;
  let fake: FakeOpenFga;
  let outbound: Outbound;
  let db: Db<DB>;
  let sub: Subscription;
  const clock = manualClock();
  const reports: string[] = [];
  let n = 0;

  const object = () => `sample_example:0c0c0c0c-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const q = (sql: string) => pg.admin(sql, "permissions");
  const inbox = (ceId: string) => q(`select count(*) from chassis_inbox where subscriber = '${SUBSCRIBER}' and id = '${ceId}'`);
  const parked = (key: string) => q(`select count(*) from chassis_parked where subscriber = '${SUBSCRIBER}' and partition_key = '${key}'`);
  const versions = (obj: string) => q(`select version || ':' || op from relationship_version where object = '${obj}'`);
  const writes = (obj: string) => fake.requests().filter((r) => r.path.endsWith("/write") && JSON.stringify(r.body).includes(obj));
  const events = async (obj: string) => (await readOutbox(pg, "permissions")).filter((r) => (r.payload as { object?: string }).object === obj);
  const hasTuple = async (user: string, relation: string, obj: string) => {
    const res = await fetch(`${fake.url}/stores/store-test/check`, {
      method: "POST",
      headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ tuple_key: { user, relation, object: obj } }),
    });
    return ((await res.json()) as { allowed: boolean }).allowed;
  };
  const send = async (source: string, obj: string, version: number, link: { relation: string; user: string } = { relation: "owner", user: `user:${PERSON}` }) => {
    const envelope = grantEnvelope({ source, tenant: TENANT, person: PERSON });
    await produce(kafka, TOPIC, obj, envelope, { object: obj, ...link, version, actor: { type: "app_user", id: PERSON } });
    return envelope.id;
  };

  beforeAll(async () => {
    [pg, kafka] = await Promise.all([startTestPostgres({ services: ["permissions"] }), startTestKafka()]);
    await kafka.createTopic(TOPIC, 1);
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "permissions", settings, password: pg.password, serviceDir });
    fake = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: KEY });
    outbound = createOutbound({ targets: { openfga: { url: fake.url } }, report: () => undefined });
    db = openDb({ service: "permissions", settings, password: pg.password });
    usePlatformIndex(INDEX);
    useApply({
      readStored: (ctx, key) => readStored(db, ctx, key),
      openfga: { outbound, settings: { url: fake.url, storeId: "store-test", modelId: "model-test" }, key: KEY },
    });
    const [subscription] = subscriptionsFor(INDEX);
    if (subscription === undefined) throw new Error("permissions has no subscription");
    sub = subscribe({
      db,
      subscriber: subscription.subscriber,
      topics: subscription.topics,
      handlers: subscription.handlers,
      platformIndex: INDEX,
      kafka: { brokers: [kafka.bootstrap] },
      logger: { warn: () => undefined, error: () => undefined },
      reportLogger: createChassisLogger({ service: "permissions", write: (line: string) => void reports.push(line) }),
      retries: { clock, random: () => 0.5 },
    });
    await sub.start();
  }, 240_000);
  afterAll(async () => {
    await sub?.stop();
    await db?.destroy();
    await outbound?.close();
    await fake?.stop();
    await kafka?.stop();
    await pg?.stop();
  }, 60_000);

  it("subscriber: a sample grant command is stored, applied and committed", async () => {
    const obj = object();
    const ceId = await send("sample", obj, 1);
    await until(() => inbox(ceId), (c) => c === "1", "the inbox row");
    expect(await versions(obj)).toBe("1:grant");
    expect(await events(obj)).toHaveLength(1);
    expect(writes(obj)).toHaveLength(1);
    expect(await hasTuple(`user:${PERSON}`, "owner", obj)).toBe(true);
    expect(await parked(obj)).toBe("0");
    expect(subscriptionsFor(INDEX)[0]?.handlers[0]).toMatchObject({ mode: "outsideTransaction", topic: TOPIC, type: GRANT_COMMAND });
  });

  it("subscriber-foreign-type-audited: a grant from sample-sink on sample_example is committed with an audit, not stored, applied, parked or reported", async () => {
    const obj = object();
    const reportsBefore = reports.length;
    const ceId = await send("sample-sink", obj, 1);
    await until(() => inbox(ceId), (c) => c === "1", "the inbox row");
    expect(await versions(obj)).toBe("");
    expect(writes(obj)).toHaveLength(0);
    expect(await parked(obj)).toBe("0");
    expect(reports.length).toBe(reportsBefore);
    const rows = await events(obj);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "audit",
      topic: "audit.permissions",
      type: "permissions.audit.refusal.v1",
      payload: { action: "grant", object: obj, reason: "type not owned by sample-sink" },
    });
  });

  it("subscriber-foreign-tenant-audited: a link to another organisation is committed with an audit, not stored or applied; one to the envelope's own lands", async () => {
    const obj = object();
    const ceId = await send("sample", obj, 1, { relation: "tenant", user: `tenant:${PERSON}` });
    await until(() => inbox(ceId), (c) => c === "1", "the inbox row");
    expect(await versions(obj)).toBe("");
    expect(writes(obj)).toHaveLength(0);
    expect(await parked(obj)).toBe("0");
    const rows = await events(obj);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: "permissions.audit.refusal.v1",
      payload: { action: "grant", object: obj, reason: `tenant:${PERSON} is not the caller's organisation` },
    });

    const own = object();
    const ownId = await send("sample", own, 1, { relation: "tenant", user: `tenant:${TENANT}` });
    await until(() => inbox(ownId), (c) => c === "1", "the inbox row of the own link");
    expect(await versions(own)).toBe("1:grant");
  });

  // The next two share one record: it is parked while OpenFGA fails, then the retry timer lands it.
  const outage = { obj: "", ceId: "" };

  it("subscriber-failed-apply-parks: with OpenFGA answering 503 the record is parked and has no inbox row", async () => {
    outage.obj = object();
    fake.failNext(1, "503");
    outage.ceId = await send("sample", outage.obj, 1);
    await until(() => parked(outage.obj), (c) => c === "1", "the parked row");
    expect(await inbox(outage.ceId)).toBe("0");
    // The 503 meets the check before the store (M14), so nothing is stored yet; the retry stores and applies.
    expect(await versions(outage.obj)).toBe("");
    expect(await hasTuple(`user:${PERSON}`, "owner", outage.obj)).toBe(false);
  });

  it("subscriber-retry-lands: once OpenFGA answers again the retry timer lands the grant: one inbox row, no parked row, the tuple present", async () => {
    expect(outage.ceId).not.toBe("");
    await until(
      async () => {
        clock.fire();
        return inbox(outage.ceId);
      },
      (c) => c === "1",
      "the inbox row after the retry",
    );
    expect(await parked(outage.obj)).toBe("0");
    expect(await hasTuple(`user:${PERSON}`, "owner", outage.obj)).toBe(true);
    // Stored once, published once.
    expect(await versions(outage.obj)).toBe("1:grant");
    expect(await events(outage.obj)).toHaveLength(1);
  });

  it("subscriber-invalid-refused: a grant OpenFGA refuses under the model is handled, not parked, and nothing is stored or published", async () => {
    const obj = object();
    fake.failNext(1, "invalid");
    const ceId = await send("sample", obj, 1);
    await until(() => inbox(ceId), (c) => c === "1", "the inbox row of the refused record");
    expect(await parked(obj)).toBe("0");
    expect(await versions(obj)).toBe("");
    expect(await events(obj)).toHaveLength(0);
    expect(await hasTuple(`user:${PERSON}`, "owner", obj)).toBe(false);
  });

  it("subscriber-older-version-noop: a command older than the stored version commits with no event and no change", async () => {
    const obj = object();
    const ctx = { caller: { tenant: TENANT, sub: "svc:sample", client_id: "svc:sample" } };
    await storeRelationship(db, ctx, { object: obj, relation: "owner", subject: `user:${PERSON}`, version: 3, op: "grant" });
    expect(await events(obj)).toHaveLength(1);
    const ceId = await send("sample", obj, 1);
    await until(() => inbox(ceId), (c) => c === "1", "the inbox row");
    expect(await versions(obj)).toBe("3:grant");
    expect(await events(obj)).toHaveLength(1);
    expect(await parked(obj)).toBe("0");
  });

  it("subscriber-settles-revoke: a late grant command that applies a stored revoke clears its pending mark", async () => {
    const obj = object();
    const ctx = { caller: { tenant: TENANT, sub: "svc:sample", client_id: "svc:sample" } };
    const key = { object: obj, relation: "owner", subject: `user:${PERSON}` };
    await storeRelationship(db, ctx, { ...key, version: 1, op: "grant" });
    await storeRelationship(db, ctx, { ...key, version: 3, op: "revoke" });
    const pending = () => q(`select revoke_pending from relationship_version where object = '${obj}'`);
    expect(await pending()).toBe("t");
    const id = await send("sample", obj, 2);
    await until(() => inbox(id), (v) => v === "1", "the late grant's inbox row");
    expect(await versions(obj)).toBe("3:revoke");
    expect(await pending()).toBe("f");
  });
});
