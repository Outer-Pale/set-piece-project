import { beforeAll, describe, expect, it } from 'vitest';
import { createExample, person } from '../../src/edge.ts';
import { requireFaults } from '../../src/faults.ts';
import { count, q, SAMPLE_DB, sql } from '../../src/hostdb.ts';
import { deliveries, find, inbox, outboxRows, parkedByCeId, RUN, SAMPLE_SUB, waitFor, effects } from '../../src/host.ts';
import { exampleRow, insertSql } from '../../src/outbox-row.ts';
import { waitForLogCode } from '../../src/logs.ts';

// E7-W-6 and E7-C-5 (clauses 6 and 7), proven with sample and its connector running on Compose.
beforeAll(() => requireFaults());

describe('host: what the chassis refuses to publish or to take in', () => {
  it('undeclared-type-refused-on-compose', async () => {
    const name = `undeclared:${RUN}`;
    const before = outboxRows();

    const made = await createExample(name);

    // sample's `undeclared:` switch publishes a type it does not declare; the chassis refuses it and the request fails whole.
    expect(made.status).toBe(500);
    expect(outboxRows()).toBe(before);
    expect(count(SAMPLE_DB, `select count(*) from examples where name = ${q(name)}`)).toBe(0);

    // The service still works for the next request.
    const next = await createExample(`chain-${RUN}-after-undeclared`);
    expect(next.status).toBe(201);
  });

  it('foreign-type-dropped-on-compose', async () => {
    const since = Date.now();
    const { tenant_id: tenant } = await person();
    // The owner role writes a row whose type another service owns, on sample's own topic. The connector stamps ce_source=sample
    // (it cannot be forged from SQL), so the consumer's type check is what has to stop it.
    const foreign = exampleRow({
      type: 'permissions.grant.created.v1',
      ce_tenantid: tenant,
      payload: { note: `chain-${RUN}-foreign` },
    });
    sql(SAMPLE_DB, `${insertSql(foreign)};`);

    const arrived = await find('ev.sample.example', (r) => r.headers.ce_id === foreign.id);
    expect(arrived.headers.ce_source).toBe('sample');

    // The next record is handled, so the loop did not stall on the dropped one.
    const next = exampleRow({ ce_tenantid: tenant });
    sql(SAMPLE_DB, `${insertSql(next)};`);
    await waitFor('the record after the foreign one is handled', () => effects(next.id) === 1);

    expect(inbox(SAMPLE_DB, SAMPLE_SUB, foreign.id)).toBe(0);
    expect(parkedByCeId(SAMPLE_DB, SAMPLE_SUB, foreign.id)).toBe(0);
    expect(deliveries(SAMPLE_DB, SAMPLE_SUB)).toBe(0);
    expect(count(SAMPLE_DB, `select count(*) from testing_effects where ce_id = ${q(foreign.id)}`)).toBe(0);

    const lines = await waitForLogCode({ service: 'sample', code: 'chassis.events.type_mismatch', since });
    expect(lines.length).toBeGreaterThan(0);
  });
});
