import { expect, it } from "vitest";
import { person, psql, startStack, TENANT_A, within } from "../authz/harness.ts";
import { load, PHASE, save, sqlList } from "./lib.ts";

/** How long the events written while Kafka or Connect was down may take to arrive once it is back. */
const CATCH_UP_MS = 180_000;
const SUB = "sample.example";

/**
 * S5's Kafka and Debezium rows (RES-01, ROADMAP Phase 6 SC-1): with `step` stopped, creates through Kong still commit;
 * once it is back, every event of those creates reaches sample's own subscriber, each once, and none is parked.
 */
export function eventsDrill(step: "kafka" | "connect"): void {
  it.runIf(PHASE === "down")(`${step}-down-writes-commit: with ${step} stopped, three creates through Kong answer 201`, async () => {
    const s = await startStack();
    const anne = person(TENANT_A);
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const r = await s.create(anne, `drill-${step}-${i}`);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      ids.push((r.body as { id: string }).id);
    }
    save(`${step}-ids`, ids);
  });

  // Skeleton review M23: after the drill's hold (past Debezium's and the consumer's retries), creates still commit.
  it.runIf(PHASE === "held")(`${step}-held-writes-commit: with ${step} down for the hold, three more creates answer 201`, async () => {
    const s = await startStack();
    const anne = person(TENANT_A);
    const ids = load<string[]>(`${step}-ids`);
    for (let i = 0; i < 3; i += 1) {
      const r = await s.create(anne, `drill-${step}-held-${i}`);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      ids.push((r.body as { id: string }).id);
    }
    save(`${step}-ids`, ids);
  });

  // The inbox holds one row per event id, so this shows every event arrived; it cannot tell a resumed consumer from one that
  // re-read the topic (06-11 SUMMARY).
  it.runIf(PHASE === "up")(`${step}-up-every-event-arrives: every event written while ${step} was down is handled`, async () => {
    const ids = load<string[]>(`${step}-ids`);
    const events = psql("sample", `select id from chassis_outbox where kind = 'event' and aggregateid in (${sqlList(ids)})`)
      .split("\n")
      .filter(Boolean);
    expect(events.length).toBeGreaterThanOrEqual(ids.length);
    const handled = () =>
      Number(psql("sample", `select count(*) from chassis_inbox where subscriber = '${SUB}' and id in (${sqlList(events)})`));
    expect(await within(CATCH_UP_MS, async () => handled() === events.length), `${handled()} of ${events.length} handled`).toBe(true);
    const parked = psql("sample", `select count(*) from chassis_parked where subscriber = '${SUB}' and headers->>'ce_id' in (${sqlList(events)})`);
    expect(Number(parked)).toBe(0);
  });
}
