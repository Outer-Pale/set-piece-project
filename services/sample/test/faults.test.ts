import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { createIdempotencyStore, migrate, type Db } from "@outer-pale/chassis-db";
import { http } from "@outer-pale/chassis-http";
import { mintInternalToken, readOutbox, startTestJwks, startTestPostgres, TEST_ISSUER, type TestJwks, type TestPostgres } from "@outer-pale/chassis-testing";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { startAuthzRig, type AuthzRig } from "./authz-rig.ts";
import { routes } from "../src/routes/index.ts";
import { subscriptions } from "../src/subscriptions.ts";
import { configureFaults, faultsActive, handlerFault, isThreeKinds, onHandled } from "../src/testing/faults.ts";
import { FIXTURE_AUDIT_TYPE, RECORD_COMMAND_TYPE } from "../src/events/fixture.ts";
import { InvalidCommandPayloadError } from "@outer-pale/chassis-events";
import type { EventsTrx } from "@outer-pale/chassis-events";

// D-29: every fault path is off by default and off again when /tmp/faults-off exists. The "decisions" cases need no container.
describe("faults decisions", () => {
  it("decisions: fail prefix", () => {
    expect(handlerFault("fail:x")).toBe("fail");
  });
  it("decisions: exit prefix", () => {
    expect(handlerFault("exit:x")).toBe("exit");
  });
  it("decisions: a plain name asks for nothing", () => {
    expect(handlerFault("plain")).toBeUndefined();
    expect(handlerFault("undeclared:x")).toBeUndefined();
  });
  it("decisions: off by default", () => {
    expect(faultsActive(false, "/nonexistent/faults-off")).toBe(false);
    // Without configureFaults the module is off too.
    expect(faultsActive()).toBe(false);
  });
  it("decisions: on when the setting is true and the flag file is absent", () => {
    expect(faultsActive(true, "/nonexistent/faults-off")).toBe(true);
  });
  it("decisions: off by flag file", () => {
    const dir = mkdtempSync(join(tmpdir(), "faults-"));
    try {
      const flag = join(dir, "faults-off");
      writeFileSync(flag, "");
      expect(faultsActive(true, flag)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
  it("decisions: three-kinds prefix", () => {
    expect(isThreeKinds("three-kinds:x", true)).toBe(true);
    expect(isThreeKinds("three-kinds:x", false)).toBe(false);
    expect(isThreeKinds("plain", true)).toBe(false);
    expect(isThreeKinds("fail:three-kinds:x", true)).toBe(false);
  });
  it("decisions: the subscription covers the three example types on its own topic", () => {
    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0]?.subscriber).toBe("sample.example");
    expect(subscriptions[0]?.handlers.map((h) => `${h.topic} ${h.type}`)).toEqual([
      "ev.sample.example sample.example.created.v1",
      "ev.sample.example sample.example.changed.v1",
      "ev.sample.example sample.example.deleted.v1",
    ]);
  });
});

const TENANT = "22222222-2222-4222-8222-222222222222";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

// Database cases (Postgres through Testcontainers: Setpiece CI only).
describe("faults against a database", () => {
  let jwks: TestJwks;
  let pg: TestPostgres;
  let db: Db<DB>;
  let rig: AuthzRig;
  let app: Awaited<ReturnType<typeof http>>;
  let keys = 0;
  // sample's outbox without the grants: every create also writes two permissions.grant.v1 commands, the owner and the organisation link.
  const outbox = async () => (await readOutbox(pg, "sample")).filter((r) => r.topic !== "cmd.permissions");

  const create = async (name: string) => {
    keys += 1;
    return app.inject({
      method: "POST",
      url: "/v1/examples",
      headers: {
        "x-chassis-internal-token": await mintInternalToken({ aud: "sample", tenant: TENANT }, { jwks }),
        "idempotency-key": `faults-key-${keys}-0123456789`,
      },
      payload: { name },
    });
  };
  const examples = () =>
    db.tx({ caller: { tenant: TENANT } }, async (trx) => (await sql<{ n: string }>`select count(*)::text as n from examples`.execute(trx)).rows);
  const effectRows = async () =>
    db.tx({ caller: { tenant: TENANT } }, async (trx) => (await sql<{ ce_id: string }>`select ce_id from testing_effects order by seq`.execute(trx)).rows.map((r) => r.ce_id));
  const handle = (ceId: string, name = "plain") =>
    db.tx({ caller: { tenant: TENANT } }, async (trx) => {
      const envelope = { id: ceId, type: "sample.example.created.v1" };
      await onHandled(trx as never, { envelope, data: { name } } as never);
    });

  beforeAll(async () => {
    jwks = await startTestJwks();
    pg = await startTestPostgres({ services: ["sample"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "sample", settings, password: pg.password, serviceDir });
    rig = await startAuthzRig();
    db = openDb({ service: "sample", settings, password: pg.password, authz: rig.authz });
    app = await http({
      routes,
      logger: createChassisLogger({ service: "sample", write: () => undefined }),
      auth: { audience: "sample", issuer: TEST_ISSUER, jwksUrl: jwks.url },
      lifecycle: createLifecycle(),
      db: createIdempotencyStore(db),
    });
  }, 180_000);
  afterEach(() => configureFaults({ faults: false }));
  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await rig?.stop();
    await jwks?.close();
    await pg?.stop();
  }, 60_000);

  it("effects written only when faults on", async () => {
    await handle("ce-off");
    expect(await effectRows()).toEqual([]);
    configureFaults({ faults: true });
    await handle("ce-on");
    expect(await effectRows()).toEqual(["ce-on"]);
  });

  it("a fail: name throws and leaves no effect row", async () => {
    configureFaults({ faults: true });
    await expect(handle("ce-fail", "fail:x")).rejects.toThrow("test-only fault");
    expect(await effectRows()).toEqual(["ce-on"]);
  });

  it("undeclared write refused", async () => {
    configureFaults({ faults: true });
    const before = { rows: await examples(), outbox: (await outbox()).length };
    const res = await create("undeclared:x");
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain("bogus");
    expect(await examples()).toEqual(before.rows);
    expect((await outbox()).length).toBe(before.outbox);
  });

  it("undeclared write off by default", async () => {
    const before = (await outbox()).length;
    const res = await create("undeclared:y");
    expect(res.statusCode).toBe(201);
    const rows = await outbox();
    expect(rows.length).toBe(before + 1);
    expect(rows.at(-1)?.type).toBe("sample.example.created.v1");
  });

  it("three kinds in one transaction", async () => {
    configureFaults({ faults: true });
    const before = (await outbox()).length;
    const res = await create("three-kinds:x");
    expect(res.statusCode).toBe(201);
    const id = (res.json() as { id: string }).id;
    const rows = (await outbox()).slice(before);
    expect(rows.map((r) => `${r.topic} ${r.type}`)).toEqual([
      "ev.sample.example sample.example.created.v1",
      `audit.sample ${FIXTURE_AUDIT_TYPE}`,
      `cmd.sample-sink ${RECORD_COMMAND_TYPE}`,
    ]);
    expect(rows[1]?.ce_aggregateversion ?? null).toBeNull();
    expect(rows[2]?.ce_subject).toBe(id);
  });

  it("command validated against the receiver", async () => {
    const caller = { sub: "u", client_id: "c", tenant: TENANT };
    const before = (await outbox()).length;
    await expect(
      db.tx({ caller }, async (plain) => {
        await (plain as EventsTrx<DB>).command("sample-sink", RECORD_COMMAND_TYPE, "k", { exampleId: "00000000-0000-4000-8000-000000000000" });
      }),
    ).rejects.toBeInstanceOf(InvalidCommandPayloadError);
    expect((await outbox()).length).toBe(before);
  });

  it("three-kinds is a plain create when faults are off", async () => {
    const before = (await outbox()).length;
    const res = await create("three-kinds:y");
    expect(res.statusCode).toBe(201);
    expect((await outbox()).length).toBe(before + 1);
  });
});
