import { describe, expect, it } from 'vitest';
import { consume } from '../src/kafka-cli.ts';
import { exampleRow, insertSql } from '../src/outbox-row.ts';
import { psql } from '../src/psql.ts';
import { WINDOW_MS } from '../src/target.ts';

describe('connector: a rollback publishes nothing', () => {
  it('rollback-publishes-nothing', async () => {
    const rolledBack = exampleRow();
    const committed = exampleRow();
    // The failure is injected on purpose: the row is inserted, then the transaction is rolled back.
    psql('sample_owner', 'sample', `begin;\n${insertSql(rolledBack)};\nrollback;\n`);
    psql('sample_owner', 'sample', `${insertSql(committed)};`);

    // The whole window, not an early exit: a late arrival of the rolled-back row would be a failure too.
    const records = await consume({ topic: 'ev.sample.example', principal: 'svc-sample', windowMs: WINDOW_MS });
    const ids = records.map((r) => r.headers.ce_id);
    expect(ids.filter((id) => id === committed.id)).toHaveLength(1);
    expect(ids).not.toContain(rolledBack.id);
    expect(records.map((r) => r.key)).not.toContain(rolledBack.aggregateid);
  });
});
