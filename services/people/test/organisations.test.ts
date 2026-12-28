import { fileURLToPath } from "node:url";
import { migrate, type Db } from "@outer-pale/chassis-db";
import { assertOutbox, readOutbox, startTestPostgres, type TestPostgres } from "@outer-pale/chassis-testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DB } from "../src/db-types.ts";
import { openDb } from "../src/db.ts";
import { recordOrganisations } from "../src/organisations.ts";

const A = "44444444-4444-4444-8444-444444444444";
const B = "77777777-7777-4777-8777-777777777777";
const C = "88888888-8888-4888-8888-888888888888";
const serviceDir = fileURLToPath(new URL("..", import.meta.url));

// Plan 3.1: each organisation gets one row, whose id is the tenant's, and one event; a later run changes nothing.
describe("recordOrganisations", () => {
  let pg: TestPostgres;
  let db: Db<DB>;
  const rows = () => pg.admin("select tenant_id || ' ' || id || ' ' || version from organisations order by id", "people");
  const outbox = () => readOutbox(pg, "people");

  beforeAll(async () => {
    pg = await startTestPostgres({ services: ["people"] });
    const settings = { host: pg.host, port: pg.port, poolMax: 5, connectTimeoutMs: 5000, idleInTransactionTimeoutMs: 20000, defaultStatementTimeoutMs: 10000 };
    await migrate({ service: "people", settings, password: pg.password, serviceDir });
    db = openDb({ service: "people", settings, password: pg.password });
  }, 180_000);
  afterAll(async () => {
    await db?.destroy();
    await pg?.stop();
  }, 60_000);

  it("makes each organisation's row and its event, as the service, and a second run changes nothing", async () => {
    expect(await recordOrganisations(db, [A, B])).toBe(2);
    expect(await rows()).toBe(`${A} ${A} 1\n${B} ${B} 1`);
    const sent = await outbox();
    assertOutbox(
      sent,
      [A, B].map((id) => ({ type: "people.organisation.created.v1", aggregateid: id, version: 1, kind: "event" as const, topic: "ev.people.organisation" })),
    );
    for (const row of sent) {
      expect(row.payload).toEqual({ id: row.aggregateid, version: 1 });
      expect(row).toMatchObject({ ce_tenantid: row.aggregateid, ce_authid: "svc:people" });
    }

    expect(await recordOrganisations(db, [A, B])).toBe(0);
    expect(await rows()).toBe(`${A} ${A} 1\n${B} ${B} 1`);
    expect(await outbox()).toHaveLength(2);
  });

  it("several runs at once make one row and one event", async () => {
    const made = await Promise.all([1, 2, 3, 4].map(() => recordOrganisations(db, [C])));
    expect(made.reduce((a, b) => a + b)).toBe(1);
    expect((await outbox()).filter((r) => r.aggregateid === C)).toHaveLength(1);
  });

  it("the database refuses a row whose id is not its tenant's", async () => {
    await expect(pg.admin(`insert into organisations (tenant_id, id) values ('${A}', '${B}')`, "people")).rejects.toThrow(/organisations_id_is_tenant/);
  });
});
