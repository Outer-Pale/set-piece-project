import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { exampleRow, insertSql } from '../src/outbox-row.ts';
import { psql } from '../src/psql.ts';
import { composeStream } from '../src/target.ts';

// One psql session as sample_owner, run in the background: resolves with its exit code and what it printed.
function session(sql: string): Promise<{ code: number | null; stderr: string }> {
  const child = composeStream([
    'exec', '-T', 'postgres', 'psql', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose',
    '-U', 'sample_owner', '-d', 'sample', '-c', sql,
  ]);
  let stderr = '';
  child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, stderr })));
}

describe('outbox: one event per aggregate version (E7-W-9, clause 11)', () => {
  it('second-writer-refused-by-unique-index', async () => {
    const aggregateid = randomUUID();
    const a = exampleRow({ aggregateid, ce_aggregateversion: 7 });
    const b = exampleRow({ aggregateid, ce_aggregateversion: 7 });
    expect(a.id).not.toBe(b.id);

    // A holds its insert open; B inserts the same tenant, aggregate and version meanwhile. B waits on A's index
    // entry, A commits, and B is refused.
    const first = session(`begin; ${insertSql(a)}; select pg_sleep(6); commit;`);
    await new Promise((r) => setTimeout(r, 2000));
    const second = await session(`${insertSql(b)};`);
    const firstResult = await first;

    expect(firstResult.code, firstResult.stderr).toBe(0);
    expect(second.code).not.toBe(0);
    expect(second.stderr).toContain('23505');
    expect(second.stderr).toContain('chassis_outbox_version');

    const rows = psql('sample_owner', 'sample', `select id from chassis_outbox where aggregateid = '${aggregateid}';`).trim().split('\n');
    expect(rows).toEqual([a.id]);
  });
});
