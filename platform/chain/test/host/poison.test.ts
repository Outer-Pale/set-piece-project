import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createExample, person, renameExample } from '../../src/edge.ts';
import { faultsOff, faultsOn, requireFaults } from '../../src/faults.ts';
import { consume } from '../../src/kafka-cli.ts';
import { count, q, SAMPLE_DB, sql } from '../../src/hostdb.ts';
import { effects, ensureSampleUp, inbox, parkedByKey, RUN, SAMPLE_SUB, sampleHealthy, sentinelEvent, waitFor } from '../../src/host.ts';
import { compose } from '../../src/target.ts';

// E7-C-2, E7-C-4, E7-C-6 (clauses 4, 5 and 9, 10): a poison key parks alone and redrives in order; a process killer is parked at its third delivery.
beforeAll(() => requireFaults());
// The faults come back on whatever happened, so a later file does not run with them off. The EXIT trap of chain-check removes the override.
afterAll(() => {
  try {
    faultsOn();
  } catch {
    // sample may be down; chain-check's trap recreates it without the override anyway
  }
});

describe('host: poison keys and process killers', () => {
  it('poison-key-parks-alone-and-redrives-in-order', { timeout: 420_000 }, async () => {
    const a = await createExample(`fail:${RUN}-a`);
    const a2 = await renameExample(a.id, a.etag, `fail:${RUN}-a2`);
    await renameExample(a.id, a2.etag, `fail:${RUN}-a3`);
    const b = await createExample(`chain-${RUN}-b`);
    await renameExample(b.id, b.etag, `chain-${RUN}-b2`);
    expect([a.status, a2.status, b.status]).toEqual([201, 200, 201]);

    const records = await consume({
      topic: 'ev.sample.example',
      principal: 'admin',
      windowMs: 90_000,
      until: (rs) => rs.filter((r) => r.key === a.id).length >= 3 && rs.filter((r) => r.key === b.id).length >= 2,
    });
    const aIds = records.filter((r) => r.key === a.id).map((r) => r.headers.ce_id!);
    const bIds = records.filter((r) => r.key === b.id).map((r) => r.headers.ce_id!);
    expect(aIds).toHaveLength(3);
    expect(bIds).toHaveLength(2);

    // A's three records are parked (the first failed, the other two wait behind it); B is handled, so unrelated keys keep flowing.
    await waitFor('A parked and B handled', () => parkedByKey(SAMPLE_DB, SAMPLE_SUB, a.id) === 3 && bIds.every((id) => effects(id) === 1));
    for (const id of bIds) expect(inbox(SAMPLE_DB, SAMPLE_SUB, id)).toBe(1);
    expect(parkedByKey(SAMPLE_DB, SAMPLE_SUB, b.id)).toBe(0);
    for (const id of aIds) expect(inbox(SAMPLE_DB, SAMPLE_SUB, id)).toBe(0);

    // The retry schedule (1 s, 5 s, 30 s, 2 min, 20% jitter) runs out: still parked, five attempts.
    await waitFor(
      'five attempts on the head of A',
      () => count(SAMPLE_DB, `select coalesce(max(attempts), 0) from chassis_parked where partition_key = ${q(a.id)}`) >= 5,
      330_000,
      5000,
    );
    expect(parkedByKey(SAMPLE_DB, SAMPLE_SUB, a.id)).toBe(3);

    // The fault stops applying, then the operator's redrive handles A in order. The redrive process builds its own wiring with
    // faults never configured (04-24), so no testing_effects rows come from it: the order shows in the inbox.
    faultsOff();
    const r = compose([
      'exec', '-T', 'sample', '/nodejs/bin/node', '/app/node_modules/@outer-pale/chassis-events/bin/redrive.js',
      '--service', '/app/src/main.ts', SAMPLE_SUB, a.id,
    ]);
    expect(r.status, r.stderr.slice(-300)).toBe(0);
    expect(r.stdout).toMatch(/PASS redrive.*3 handled/);

    expect(parkedByKey(SAMPLE_DB, SAMPLE_SUB, a.id)).toBe(0);
    const order = sql(SAMPLE_DB, `select id from chassis_inbox where subscriber = ${q(SAMPLE_SUB)} and id in (${aIds.map(q).join(', ')}) order by received_at, id;`).split('\n');
    expect(order).toEqual(aIds);
    // No inbox row twice (the primary key would refuse it) and B was not touched.
    for (const id of bIds) expect(effects(id)).toBe(1);
  });

  it('process-killer-parked-at-third-delivery', { timeout: 420_000 }, async () => {
    faultsOn();
    const killer = await createExample(`exit:${RUN}`);
    expect(killer.status).toBe(201);
    const [rec] = await consume({ topic: 'ev.sample.example', principal: 'admin', windowMs: 90_000, until: (rs) => rs.some((r) => r.key === killer.id) }).then((rs) => rs.filter((r) => r.key === killer.id));
    const ceId = rec!.headers.ce_id!;

    // The handler calls process.exit(1) inside the record's transaction: the container restarts, twice, and the third delivery parks without running the handler.
    await waitFor('the record parked at its third delivery', () => parkedByKey(SAMPLE_DB, SAMPLE_SUB, killer.id) === 1, 360_000, 3000);
    expect(effects(ceId)).toBe(0);
    expect(inbox(SAMPLE_DB, SAMPLE_SUB, ceId)).toBe(0);
    expect(count(SAMPLE_DB, `select count(*) from chassis_parked where partition_key = ${q(killer.id)} and last_error like 'delivered 3 times%'`)).toBe(1);

    // Test cleanup (the chassis has no discard CLI). The parked retry (04-34's schedule) would run the exit fault again, and
    // Debezium can deliver the same event again at a new offset after a connector restart (seen in stack-chain runs
    // 48131356562 and 48131421591): either one restarts sample about once a minute for the rest of the run, because every
    // restart wipes the faults-off flag. So mark the event handled, which makes any later delivery a duplicate (the inbox is
    // read before the park and delivery-count checks), and drop every parked record of the key.
    sql(SAMPLE_DB, `insert into chassis_inbox (subscriber, source, id) values (${q(SAMPLE_SUB)}, ${q(rec!.headers.ce_source!)}, ${q(ceId)}) on conflict do nothing;`);
    sql(SAMPLE_DB, `delete from chassis_parked where subscriber = ${q(SAMPLE_SUB)} and partition_key = ${q(killer.id)};`);
    expect(parkedByKey(SAMPLE_DB, SAMPLE_SUB, killer.id)).toBe(0);
    await ensureSampleUp();
    expect(sampleHealthy()).toBe(true);
    faultsOff();
    const { tenant_id: tenant } = await person();
    await sentinelEvent(tenant, 'after-killer');
  });
});
