import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle, createOutbound, type Outbound } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { buildHeaders, redrive } from "@outer-pale/chassis-events";
import { http } from "@outer-pale/chassis-http";
import {
  mintInternalToken,
  readOutbox,
  startFakeOpenFga,
  startTestJwks,
  startTestPostgres,
  TEST_ISSUER,
  type FakeOpenFga,
  type TestJwks,
  type TestPostgres,
} from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { useApply } from "../src/apply.ts";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { usePlatformIndex } from "../src/ownership.ts";
import { routes } from "../src/routes/index.ts";
import { readStored } from "../src/store.ts";
import { SUBSCRIBER, subscriptionsFor } from "../src/subscriptions.ts";
import { grantEnvelope } from "./kafka-producer.ts";

const TENANT = "88888888-8888-4888-8888-888888888888";
const PERSON = "99999999-9999-4999-8999-999999999999";
const KEY = "test-openfga-key";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

// D-23 (design-checkpoint 4.6 "Step 8 compares the two"): the granted event permissions publishes carries the same actor
// whether sample's grant arrived directly (POST /v1/grants with onBehalfOf P, svc:sample's token) or through the outbox
// (a permissions.grant.v1 command from sample for P). The outbox record goes through the real outsideTransaction path
// (session lock, store, apply, commit) via redrive of a parked row, so this file needs Postgres only, not Kafka.
describe("envelope-parity", () => {
  let jwks: TestJwks;
  let pg: TestPostgres;
  let fake: FakeOpenFga;
  let outbound: Outbound;
  let db: Db<DB>;
  let app: Awaited<ReturnType<typeof http>>;
  let n = 0;

  const object = () => `sample_example:0d0d0d0d-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const q = (sql: string) => pg.admin(sql, "permissions");
  const events = async (obj: string) => (await readOutbox(pg, "permissions")).filter((r) => (r.payload as { object?: string }).object === obj);
  const claims = (v: unknown) => (typeof v === "string" ? (JSON.parse(v) as unknown) : v);
  const actorOf = (row: Record<string, unknown> | undefined) => ({
    type: row?.["ce_authtype"],
    id: row?.["ce_authid"],
    claims: claims(row?.["ce_authclaims"]),
  });
  /** Parks a grant command from `source` as the consumer would, then redrives its key through permissions' handler. */
  const throughOutbox = async (source: string, obj: string) => {
    const envelope = grantEnvelope({ source, tenant: TENANT, person: PERSON });
    const body = { object: obj, relation: "owner", user: `user:${PERSON}`, version: 1, actor: { type: "app_user", id: PERSON } };
    await q(
      `insert into chassis_parked (subscriber, partition_key, topic, kafka_partition, kafka_offset, headers, body, attempts, last_error) ` +
        `values ('${SUBSCRIBER}', '${obj}', 'cmd.permissions', 0, ${n}, '${JSON.stringify(buildHeaders(envelope))}', '${JSON.stringify(body)}', 1, 'test')`,
    );
    return redrive({ db, subscriber: SUBSCRIBER, key: obj, handlers: subscriptionsFor().flatMap((s) => s.handlers) });
  };

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["permissions"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "permissions", settings, password: pg.password, serviceDir });
    fake = await startFakeOpenFga({ storeId: "store-test", modelId: "model-test", presharedKey: KEY });
    outbound = createOutbound({ targets: { openfga: { url: fake.url } }, report: () => undefined });
    db = openDb({ service: "permissions", settings, password: pg.password });
    usePlatformIndex({ ownedTypes: { sample: ["sample_example"], "sample-sink": ["sample_sink_item"] } });
    useApply({
      readStored: (ctx, key) => readStored(db, ctx, key),
      openfga: { outbound, settings: { url: fake.url, storeId: "store-test", modelId: "model-test" }, key: KEY },
    });
    app = await http({
      routes,
      logger: createChassisLogger({ service: "permissions", write: () => undefined }),
      auth: { audience: "permissions", issuer: TEST_ISSUER, jwksUrl: jwks.url },
      lifecycle: createLifecycle(),
      db: createIdempotencyStore(db),
    });
  }, 180_000);
  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await outbound?.close();
    await fake?.stop();
    await jwks?.close();
    await pg?.stop();
  }, 60_000);

  it("envelope-parity: a direct grant for P by svc:sample and an outbox grant from sample for P publish the same actor", async () => {
    const direct = object();
    const token = await mintInternalToken({ aud: "permissions", tenant: TENANT, sub: "svc:sample", client_id: "svc:sample" }, { jwks });
    const res = await app.inject({
      method: "POST",
      url: "/v1/grants",
      headers: { "x-chassis-internal-token": token },
      payload: { object: direct, relation: "owner", user: `user:${PERSON}`, version: 1, onBehalfOf: PERSON },
    });
    expect(res.statusCode).toBe(204);

    const viaOutbox = object();
    expect(await throughOutbox("sample", viaOutbox)).toEqual({ handled: 1 });

    const [d] = await events(direct);
    const [o] = await events(viaOutbox);
    expect(o?.type).toBe("permissions.relationship.granted.v1");
    expect(actorOf(o)).toEqual({ type: "app_user", id: PERSON, claims: { via: "sample" } });
    expect(actorOf(o)).toEqual(actorOf(d));
    // The command's own client claims never reach the event (one-way D-23): only the stamped sender.
    expect(JSON.stringify(o?.["ce_authclaims"])).not.toContain("setpiece-web");
    expect(await q(`select count(*) from chassis_inbox where subscriber = '${SUBSCRIBER}'`)).toBe("1");
  });

  it("redrive-foreign-type-audited: a parked grant from sample-sink on sample_example is committed with a refusal audit, nothing stored", async () => {
    const obj = object();
    const writesBefore = fake.requests().filter((r) => r.path.endsWith("/write")).length;
    expect(await throughOutbox("sample-sink", obj)).toEqual({ handled: 1 });
    expect(await q(`select count(*) from relationship_version where object = '${obj}'`)).toBe("0");
    expect(await q(`select count(*) from chassis_parked where partition_key = '${obj}'`)).toBe("0");
    expect(fake.requests().filter((r) => r.path.endsWith("/write")).length).toBe(writesBefore);
    const rows = await events(obj);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "audit",
      topic: "audit.permissions",
      type: "permissions.audit.refusal.v1",
      payload: { action: "grant", object: obj, reason: "type not owned by sample-sink" },
    });
  });
});
