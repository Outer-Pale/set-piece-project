import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createExample } from '../../src/edge.ts';
import { requireFaults } from '../../src/faults.ts';
import { count, q, SINK_DB, sql } from '../../src/hostdb.ts';
import { inbox, parkedByCeId, RUN, SINK_SUB, waitFor } from '../../src/host.ts';
import { compose } from '../../src/target.ts';

// Phase 5 D-24 (plan 05-30): a parked outsideTransaction record is retried and redriven like any other, which Phase 4's host
// tests could not expect (04-33's OUTSIDE_NOT_RETRIABLE, closed by chassis 05-01). sample-sink's handler only calls commit();
// it is made to fail from outside, with no product code: sample-sink's app role loses INSERT on chassis_inbox, so commit()
// throws and the record parks. The grant is given back in `finally`, in afterAll, and by scripts/chain-check's EXIT trap.
// Needs the faults override (the `three-kinds:` name makes sample send the command).
const APP = `${SINK_DB}_app`;
const grantInbox = () => sql(SINK_DB, `grant insert on chassis_inbox to ${APP};`);
const parkedFor = (exampleId: string) =>
  `from chassis_parked where subscriber = ${q(SINK_SUB)} and body->>'exampleId' = ${q(exampleId)}`;

beforeAll(() => requireFaults());
afterAll(() => {
  try {
    grantInbox();
  } catch {
    // chain-check's trap gives it back too
  }
});

describe('host: a parked outsideTransaction record redrives (D-24)', () => {
  it('outside-record-redrives', { timeout: 480_000 }, async () => {
    let exampleId = '';
    sql(SINK_DB, `revoke insert on chassis_inbox from ${APP};`);
    try {
      expect(count(SINK_DB, `select count(*) where has_table_privilege(${q(APP)}, 'chassis_inbox', 'INSERT')`)).toBe(0);
      const made = await createExample(`three-kinds:${RUN}-outside`);
      expect(made.status).toBe(201);
      exampleId = made.id;
      // commit() cannot write the inbox row, so the handler fails and the record parks.
      await waitFor('the command parked in sample-sink', () => count(SINK_DB, `select count(*) ${parkedFor(exampleId)}`) === 1);
      // The retry timer runs the outside handler too (05-01): its schedule (1 s, 5 s, 30 s, 2 min, 20% jitter) runs out.
      await waitFor('five attempts on the parked command', () => count(SINK_DB, `select coalesce(max(attempts), 0) ${parkedFor(exampleId)}`) >= 5, 330_000, 5000);
    } finally {
      grantInbox();
    }

    const [key, ceId] = sql(SINK_DB, `select partition_key || ' ' || (headers->>'ce_id') ${parkedFor(exampleId)};`).split(' ');
    expect(key).toBeTruthy();
    expect(ceId).toBeTruthy();
    expect(inbox(SINK_DB, SINK_SUB, ceId!)).toBe(0);

    // The fault is gone; the operator's redrive runs the outside handler under the key's lock, and it commits.
    const r = compose([
      'exec', '-T', 'sample-sink', '/nodejs/bin/node', '/app/node_modules/@outer-pale/chassis-events/bin/redrive.js',
      '--service', '/app/src/main.ts', SINK_SUB, key!,
    ]);
    expect(r.status, r.stderr.slice(-300)).toBe(0);
    expect(r.stdout).toMatch(/PASS redrive.*1 handled/);
    expect(inbox(SINK_DB, SINK_SUB, ceId!)).toBe(1);
    expect(parkedByCeId(SINK_DB, SINK_SUB, ceId!)).toBe(0);
  });
});
