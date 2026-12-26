import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { compose, person, psql, ROOT, startStack, TENANT_A, within } from "../authz/harness.ts";

// ROADMAP Phase 6 SC-5 (OPS-02, plan 06-13): Grafana fires each of the three Phase 6 rules (grafana/alerting/setpiece.yaml)
// (and Connector stopped and Monitoring input missing, skeleton review M20 and L29)
// when its condition is caused on the running stack, within the rule's `for` + two 20 s evaluations + one 15 s export
// + 30 s, and each clears once the cause is gone. Run last in the resilience job: the slot test recreates Postgres.

const GRAFANA = `http://127.0.0.1:${process.env.GRAFANA_PORT ?? "3000"}`;
const SLOT_OVERRIDE = `${ROOT}platform/chain/overrides/slot-test.yaml`;
const CLEAR_MS = 300_000;

/** Each Phase 6 rule's state in Grafana: firing, pending, normal or inactive (rules API, as spike-check O-3 reads it). */
async function states(): Promise<Record<string, string>> {
  const password = readFileSync(`${ROOT}secrets/grafana_admin_password`, "utf8");
  const r = await fetch(`${GRAFANA}/api/prometheus/grafana/api/v1/rules`, {
    headers: { authorization: `Basic ${Buffer.from(`admin:${password}`).toString("base64")}` },
  });
  const body = (await r.json()) as { data: { groups: { name: string; rules: { name: string; state: string }[] }[] } };
  const rules = body.data.groups.filter((g) => g.name === "setpiece").flatMap((g) => g.rules);
  return Object.fromEntries(rules.map((x) => [x.name, x.state]));
}
const firing = async (rule: string) => (await states())[rule] === "firing";
const quiet = async (rule: string) => !["firing", "pending"].includes((await states())[rule] ?? "");

function mustCompose(args: string[]): void {
  const r = compose(args);
  if (r.status !== 0) throw new Error(`compose ${args.join(" ")} failed (${r.status}): ${r.stderr.slice(-300)}`);
}

describe("resilience: the Phase 6 alerts fire and clear", () => {
  afterAll(() => {
    // Whatever happened, the stack is left as scripts/up made it.
    compose(["up", "-d", "--no-deps", "--no-recreate", "--wait", "permissions", "connect"]);
    compose(["up", "-d", "--no-deps", "--wait", "postgres"]);
    try {
      psql("sample", "drop table if exists drill_wal;");
    } catch {
      // Postgres did not come back; the compose calls above have said why.
    }
  }, 180_000);

  it("alert-breaker-and-consumer-lag: with permissions stopped, Breaker open and Consumer lag fire, then clear", async () => {
    const s = await startStack();
    const anne = person(TENANT_A);
    // Quiet first, so a rule still firing from an earlier step cannot pass the test.
    expect(await within(CLEAR_MS, async () => (await quiet("Breaker open")) && (await quiet("Consumer lag"))), "both quiet before").toBe(true);
    mustCompose(["stop", "permissions"]);
    try {
      // Each create sends its two grants straight to permissions (the breaker's target) and as commands on cmd.permissions,
      // which permissions' consumer is not reading now: 120 creates open the breaker (S-1: 20 calls) and leave lag over 100.
      for (let i = 0; i < 120; i += 1) {
        const r = await s.create(anne, `alert-${i}`);
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      }
      expect(await within(30_000 + 40_000 + 15_000 + 30_000, () => firing("Breaker open")), "Breaker open firing").toBe(true);
      expect(await within(120_000 + 40_000 + 15_000 + 30_000, () => firing("Consumer lag")), "Consumer lag firing").toBe(true);
    } finally {
      mustCompose(["up", "-d", "--no-deps", "--no-recreate", "--wait", "permissions"]);
    }
    // A successful call after the 5 s open period closes the breaker.
    expect(await within(60_000, async () => (await s.create(anne, "alert-after")).status === 201)).toBe(true);
    expect(await within(CLEAR_MS, async () => (await quiet("Breaker open")) && (await quiet("Consumer lag"))), "both clear").toBe(true);
  }, 1_200_000);

  it("alert-slot-lag: with Connect stopped and 30 MB written, Replication slot lag fires, then clears", async () => {
    // The test-only override caps slot WAL at 64MB (plan 04-17), so 25% is 16 MB; 30 MB stays clear of losing the slot.
    expect(await within(CLEAR_MS, () => quiet("Replication slot lag")), "Replication slot lag quiet before").toBe(true);
    mustCompose(["-f", SLOT_OVERRIDE, "up", "-d", "--no-deps", "--wait", "postgres"]);
    mustCompose(["stop", "connect"]);
    psql("sample", "create table if not exists drill_wal (x text); insert into drill_wal select repeat(md5(g::text), 32) from generate_series(1, 30000) g;");
    expect(await within(60_000 + 40_000 + 15_000 + 30_000, () => firing("Replication slot lag")), "Replication slot lag firing").toBe(true);
    // No connector reads the slots now either (skeleton review M20).
    expect(await within(120_000 + 40_000 + 15_000 + 30_000, () => firing("Connector stopped")), "Connector stopped firing").toBe(true);

    psql("sample", "drop table drill_wal;");
    mustCompose(["up", "-d", "--no-deps", "--no-recreate", "--wait", "connect"]);
    // Clearing waits for Connect to start, Debezium to flush its offsets (60 s, after a 60 s heartbeat) and every slot's
    // restart_lsn to move past the 30 MB. It took more than 300 s once (#73, run 48187932029); the slots are printed on a miss.
    const cleared = await within(480_000, () => quiet("Replication slot lag"));
    const slots = cleared
      ? ""
      : psql("postgres", "select slot_name, active, restart_lsn, confirmed_flush_lsn, pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn) from pg_replication_slots");
    expect(cleared, `Replication slot lag clears; slots (name|active|restart|confirmed|lag bytes):\n${slots}`).toBe(true);
    expect(await within(CLEAR_MS, () => quiet("Connector stopped")), "Connector stopped clears").toBe(true);
  }, 1_200_000);

  it("alert-input-missing: with the Collector stopped, Monitoring input missing fires, then clears", async () => {
    // Skeleton review L29: an input that stops reporting fires its own alert instead of leaving the others reading OK.
    expect(await within(CLEAR_MS, () => quiet("Monitoring input missing")), "Monitoring input missing quiet before").toBe(true);
    mustCompose(["stop", "otel-collector"]);
    try {
      expect(await within(120_000 + 60_000 + 40_000 + 30_000, () => firing("Monitoring input missing")), "Monitoring input missing firing").toBe(true);
    } finally {
      mustCompose(["up", "-d", "--no-deps", "otel-collector"]);
      // The probe sidecar joins the Collector's new network namespace (scripts/up does the same).
      mustCompose(["up", "-d", "--no-deps", "--force-recreate", "--wait", "otel-collector-health"]);
    }
    expect(await within(CLEAR_MS, () => quiet("Monitoring input missing")), "Monitoring input missing clears").toBe(true);
  }, 1_200_000);
});
