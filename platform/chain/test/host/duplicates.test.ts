import { beforeAll, describe, expect, it } from 'vitest';
import { createExample, renameExample } from '../../src/edge.ts';
import { requireFaults } from '../../src/faults.ts';
import { count, dbNow, q, SAMPLE_DB } from '../../src/hostdb.ts';
import { effects, ensureSampleUp, find, inbox, produce, RUN, SAMPLE_SUB, waitFor } from '../../src/host.ts';
import { compose, sleep } from '../../src/target.ts';

// E7-C-1 (clause 3): a duplicate delivery has no second effect, including after the process is killed mid-burst.
beforeAll(() => requireFaults());

describe('host: duplicates', () => {
  it('duplicate-no-second-effect', async () => {
    // Part 1: the same record produced twice, identical headers and body.
    const made = await createExample(`chain-${RUN}-dup`);
    expect(made.status).toBe(201);
    const first = await find('ev.sample.example', (r) => r.key === made.id && r.headers.ce_type === 'sample.example.created.v1');
    const ceId = first.headers.ce_id!;
    await waitFor('first delivery handled', () => effects(ceId) === 1);

    produce({
      topic: 'ev.sample.example',
      key: first.key,
      source: first.headers.ce_source!,
      type: first.headers.ce_type!,
      tenant: first.headers.ce_tenantid!,
      ceId,
      payload: JSON.parse(first.value) as unknown,
      headers: first.headers,
    });

    // A later record on the same key sits behind the duplicate in the same partition, so once it is handled the duplicate has been seen.
    const renamed = await renameExample(made.id, made.etag, `chain-${RUN}-dup-2`);
    expect(renamed.status).toBe(200);
    const second = await find('ev.sample.example', (r) => r.key === made.id && r.headers.ce_type === 'sample.example.changed.v1');
    await waitFor('the later record handled', () => effects(second.headers.ce_id!) === 1);
    expect(effects(ceId)).toBe(1);
    expect(inbox(SAMPLE_DB, SAMPLE_SUB, ceId)).toBe(1);

    // Part 2: kill the process during a burst of creates; after the restart every effect has exactly one inbox row and no ce_id has two effects.
    const start = dbNow();
    const burst = Array.from({ length: 10 }, (_, i) => createExample(`chain-${RUN}-burst-${i}`).catch(() => ({ status: 0, id: '', etag: '' })));
    await sleep(300);
    compose(['kill', 'sample']);
    // Start sample before waiting for the burst: requests Kong had sent to the killed container wait for its timeouts
    // (about 50 s in run 48183927129), which with the restart and the wait below ran past the test's 180 s. 90 s, not the
    // default 180 s, so a sample that does not come back fails here with its state.
    await ensureSampleUp(90_000);
    const results = await Promise.all(burst);
    const created = results.filter((r) => r.status === 201).length;

    const since = `handled_at >= ${q(start)}`;
    await waitFor(
      'every acknowledged create handled, effects equal inbox rows',
      () =>
        count(SAMPLE_DB, `select count(*) from testing_effects where ${since} and ce_type = 'sample.example.created.v1'`) >= created &&
        count(SAMPLE_DB, `select count(*) from testing_effects where ${since}`) ===
          count(SAMPLE_DB, `select count(*) from chassis_inbox where subscriber = ${q(SAMPLE_SUB)} and received_at >= ${q(start)}`),
      150_000,
      3000,
    );
    const twice = count(SAMPLE_DB, `select count(*) from (select ce_id from testing_effects where ${since} group by ce_id having count(*) > 1) t`);
    expect(twice).toBe(0);
  });
});
